// path: src/lib/merge-tags/binding.ts

/**
 * Detecting result-page merge tags in stored data.
 *
 * - `isMergeTagVariable`: one inline variable (`source: "result"`).
 * - `textUsesMergeTags`: a layer's text variable holds at least one, so the
 *   canvas must resolve it with the sample values (only such layers
 *   subscribe to them).
 * - `containsResultBinding`: a layer or tree is tied to the funnel's result
 *   page: it uses merge tags or has section personalization. Components are
 *   shared across funnels, so such layers can't become one (the same rule as
 *   `containsGlobalBinding`).
 */

import { MERGE_TAG_SOURCE } from "./keys";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True for an inline variable that is a result-page merge tag. */
export function isMergeTagVariable(variable: unknown): boolean {
  if (!isRecord(variable) || variable.type !== "field") return false;
  const data = variable.data;
  return (
    isRecord(data) &&
    data.source === MERGE_TAG_SOURCE &&
    typeof data.field_id === "string" &&
    data.field_id.length > 0
  );
}

/** Serialized inline variables (legacy `dynamic_text`) mention the source. */
const SERIALIZED_MARKER = `"source":"${MERGE_TAG_SOURCE}"`;

const MAX_DEPTH = 64;

function docHasMergeTag(node: unknown, depth: number): boolean {
  if (depth > MAX_DEPTH || !isRecord(node)) return false;
  if (node.type === "dynamicVariable") {
    const attrs = node.attrs;
    return isRecord(attrs) && isMergeTagVariable(attrs.variable);
  }
  const content = node.content;
  if (!Array.isArray(content)) return false;
  return content.some((child) => docHasMergeTag(child, depth + 1));
}

function collectDocKeys(node: unknown, depth: number, out: Set<string>): void {
  if (depth > MAX_DEPTH || !isRecord(node)) return;
  if (node.type === "dynamicVariable") {
    const attrs = node.attrs;
    if (isRecord(attrs) && isMergeTagVariable(attrs.variable)) {
      out.add((attrs.variable as { data: { field_id: string } }).data.field_id);
    }
    return;
  }
  const content = node.content;
  if (Array.isArray(content)) {
    for (const child of content) collectDocKeys(child, depth + 1, out);
  }
}

const SERIALIZED_TAG = /<ycode-inline-variable>([\s\S]*?)<\/ycode-inline-variable>/g;

/** The merge-tag keys a layer's text variable uses, without duplicates. */
export function collectMergeTagKeys(textVariable: unknown): string[] {
  const keys = new Set<string>();
  if (!isRecord(textVariable) || !isRecord(textVariable.data)) return [];
  const content = textVariable.data.content;
  if (textVariable.type === "dynamic_rich_text") {
    collectDocKeys(content, 0, keys);
  } else if (
    textVariable.type === "dynamic_text" &&
    typeof content === "string" &&
    content.includes(SERIALIZED_MARKER)
  ) {
    for (const match of content.matchAll(SERIALIZED_TAG)) {
      try {
        const variable: unknown = JSON.parse(match[1]);
        if (isMergeTagVariable(variable)) {
          keys.add((variable as { data: { field_id: string } }).data.field_id);
        }
      } catch {
        // not a variable
      }
    }
  }
  return [...keys];
}

/** True when a layer's text variable contains a merge tag. */
export function textUsesMergeTags(textVariable: unknown): boolean {
  if (!isRecord(textVariable) || !isRecord(textVariable.data)) return false;
  const content = textVariable.data.content;
  if (textVariable.type === "dynamic_rich_text") {
    return docHasMergeTag(content, 0);
  }
  if (textVariable.type === "dynamic_text" && typeof content === "string") {
    return content.includes(SERIALIZED_MARKER);
  }
  return false;
}

const MAX_NODES = 250_000;

function walk(node: unknown, depth: number, budget: { nodes: number }): boolean {
  if (budget.nodes++ > MAX_NODES || depth > MAX_DEPTH) return false;
  if (typeof node === "string") return node.includes(SERIALIZED_MARKER);
  if (Array.isArray(node)) {
    return node.some((child) => walk(child, depth + 1, budget));
  }
  if (!isRecord(node)) return false;
  if (node.source === MERGE_TAG_SOURCE && typeof node.field_id === "string") {
    return true;
  }
  // Section personalization (visibility rules, tier versions).
  if (isRecord(node.personalization)) return true;
  for (const value of Object.values(node)) {
    if (walk(value, depth + 1, budget)) return true;
  }
  return false;
}

/**
 * True when `data` (a layer, a tree, …) uses merge tags or result-page
 * personalization. Never throws; absurd depth or size returns false.
 */
export function containsResultBinding(data: unknown): boolean {
  return walk(data, 0, { nodes: 0 });
}

export const RESULT_DATA_IN_COMPONENT_TITLE = "This layer uses result-page data";
export const RESULT_DATA_IN_COMPONENT_DESCRIPTION =
  "Components are shared across funnels, so they can't use merge tags or section personalization. Remove them from this layer first.";

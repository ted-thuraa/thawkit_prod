// path: src/lib/global-binding-utils.ts

/**
 * Pure detector for "does this layer data bind a funnel global variable?".
 *
 * WHY THIS EXISTS
 * Components are organisation-level and reusable across funnels, while global
 * variables are funnel-scoped. A component that bound a global would resolve
 * to a value in one funnel and to nothing in another, so the editor does not
 * offer globals inside components (see `bindableGlobals`) and refuses to turn
 * a layer that already binds one into a component. This module is the check
 * behind that refusal.
 *
 * WHAT COUNTS AS A BINDING
 *  1. Shape: a record with a non-empty string `global_id` / `globalId`, or a
 *     `source: "global"` marker next to a non-empty `field_id`. These are
 *     what text / image / link bindings write; no id list is needed.
 *  2. Known id: a value equal to a known global id under one of the generic
 *     field-id keys. Visibility conditions store a global as
 *     `{ source: "collection_field", fieldId: <globalId> }`, with no marker, so
 *     they are only detectable by id. Ids are random UUIDs, so an equality
 *     match cannot false-positive on unrelated data.
 *
 * Serialized JSON documents inside strings (rich text, some link values) are
 * parsed and walked with the same hard depth / node budgets as the usage
 * scanner, so hostile or malformed data cannot blow the stack. Anything
 * unparseable counts as "no binding".
 */

import { FIELD_ID_KEYS } from "@/lib/collection-usage-scan";

const SHAPE_KEYS: ReadonlySet<string> = new Set(["global_id", "globalId"]);

const MAX_DEPTH = 64;
const MAX_NODES = 250_000;
const MAX_SERIALIZED_DEPTH = 4;
const MAX_SERIALIZED_LENGTH = 5_000_000;

interface Budget {
  nodes: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/** Cheap pre-filter: a string is only worth parsing if it could hold a binding. */
function mayHoldBinding(value: string, ids: ReadonlySet<string>): boolean {
  if (value.length < 2 || value.length > MAX_SERIALIZED_LENGTH) return false;
  const first = value.charCodeAt(0);
  if (first !== 123 /* { */ && first !== 91 /* [ */) return false;
  if (value.includes("global")) return true; // global_id / globalId / "global"
  for (const id of ids) if (value.includes(id)) return true;
  return false;
}

function walk(
  node: unknown,
  ids: ReadonlySet<string>,
  depth: number,
  serializedDepth: number,
  budget: Budget,
): boolean {
  if (budget.nodes++ > MAX_NODES || depth > MAX_DEPTH) return false;

  if (typeof node === "string") {
    if (serializedDepth < MAX_SERIALIZED_DEPTH && mayHoldBinding(node, ids)) {
      try {
        return walk(JSON.parse(node), ids, depth + 1, serializedDepth + 1, budget);
      } catch {
        return false;
      }
    }
    return false;
  }

  if (Array.isArray(node)) {
    for (const child of node) {
      if (walk(child, ids, depth + 1, serializedDepth, budget)) return true;
    }
    return false;
  }

  if (!isRecord(node)) return false;

  if (node.source === "global" && isNonEmptyString(node.field_id)) return true;

  for (const [key, value] of Object.entries(node)) {
    if (SHAPE_KEYS.has(key) && isNonEmptyString(value)) return true;
    if (
      ids.size > 0 &&
      FIELD_ID_KEYS.has(key) &&
      typeof value === "string" &&
      ids.has(value)
    ) {
      return true;
    }
    if (walk(value, ids, depth + 1, serializedDepth, budget)) return true;
  }
  return false;
}

/**
 * True when `data` (a layer, a layer tree, a page fragment, …) binds a global
 * variable. Pass the funnel's global ids so id-only bindings (visibility
 * conditions) are caught as well; without them only shaped bindings are.
 * Never throws: null, primitives, cycles and absurd depth return false.
 */
export function containsGlobalBinding(
  data: unknown,
  knownGlobalIds: Iterable<string> = [],
): boolean {
  const ids = new Set<string>();
  for (const id of knownGlobalIds) if (isNonEmptyString(id)) ids.add(id);
  return walk(data, ids, 0, 0, { nodes: 0 });
}

/** User-facing copy shared by every guard so the wording stays identical. */
export const GLOBALS_IN_COMPONENT_TITLE = "This layer uses global variables";
export const GLOBALS_IN_COMPONENT_DESCRIPTION =
  "Components are shared across funnels, so they can't use global variables. Remove the global bindings from this layer first.";

// path: src/lib/personalization/model.ts

import type {
  BlockContentOverride,
  DynamicRichTextVariable,
  DynamicTextVariable,
  ImageSlotValue,
  Layer,
  LayerVariables,
  LinkSettings,
} from "@/types/funnel";

/**
 * Structural rules for result-page personalization, shared by every other
 * module here (resolve, versions, routing, integrity) so they can never
 * disagree about what a section, a block or a content slot is.
 *
 * Pure and isomorphic. Deliberately imports nothing from the layer-utility
 * modules: `layer-tree-utils.ts` / `layer-utils.ts` import the id remapping
 * from this folder, and a cycle would make load order fragile.
 *
 * VOCABULARY
 *  - Section: a `section` layer directly under `body` (or at the root). Only a
 *    section carries `personalization`.
 *  - Block: a descendant of a section whose content can differ per version.
 *    Component instances, CMS collection lists, quizzes, forms, filters and
 *    locale selectors are never blocks, and neither is anything inside them:
 *    their content comes from elsewhere (component, CMS, locked parts).
 *  - Content slot: the part of a block a version may replace. `text` on
 *    text-editable layers, `image` on image layers, `link` on any block.
 *    Styles, settings and structure are shared by every version.
 */

export const CONTENT_SLOTS = ["text", "link", "image"] as const;
export type ContentSlot = (typeof CONTENT_SLOTS)[number];

/** The non-null value of each slot. */
export interface SlotValues {
  text: DynamicTextVariable | DynamicRichTextVariable;
  link: LinkSettings;
  image: ImageSlotValue;
}

/** Element types whose whole subtree is excluded from versioning. */
const EXCLUDED_SUBTREE_NAMES: ReadonlySet<string> = new Set([
  "quiz",
  "form",
  "filter",
  "localeSelector",
]);

// Frozen, shared slot lists so `blockSlots` never allocates.
const SLOTS_TEXT_LINK_IMAGE: readonly ContentSlot[] = Object.freeze(["text", "link", "image"]);
const SLOTS_TEXT_LINK: readonly ContentSlot[] = Object.freeze(["text", "link"]);
const SLOTS_LINK_IMAGE: readonly ContentSlot[] = Object.freeze(["link", "image"]);
const SLOTS_LINK: readonly ContentSlot[] = Object.freeze(["link"]);

export function hasOwn(object: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/** A shallow copy of `object` without `key`. */
export function omitKey<T extends object, K extends PropertyKey>(
  object: T,
  key: K,
): Omit<T, K> {
  const copy = { ...object };
  delete (copy as Record<PropertyKey, unknown>)[key];
  return copy;
}

// ─── Sections and blocks ────────────────────────────────────────────────────

export function isSectionLayer(layer: Layer): boolean {
  return layer.name === "section";
}

/** True when `layer` and everything under it are never blocks. */
export function isExcludedSubtree(layer: Layer): boolean {
  return (
    Boolean(layer.componentId) ||
    layer.variables?.collection !== undefined ||
    EXCLUDED_SUBTREE_NAMES.has(layer.name)
  );
}

/** The content slots a block offers (assumes it is a block). */
export function blockSlots(layer: Layer): readonly ContentSlot[] {
  const text = layer.restrictions?.editText === true;
  const image = layer.name === "image";
  if (text && image) return SLOTS_TEXT_LINK_IMAGE;
  if (text) return SLOTS_TEXT_LINK;
  if (image) return SLOTS_LINK_IMAGE;
  return SLOTS_LINK;
}

/**
 * Calls `visit` for every block of `section`, in tree order. Excluded
 * subtrees are skipped entirely.
 */
export function forEachBlock(
  section: Layer,
  visit: (block: Layer) => void,
): void {
  const walk = (nodes: readonly Layer[] | undefined) => {
    // Also runs on untrusted trees (server-side pruning): skip malformed nodes.
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
      if (typeof node !== "object" || node === null || isExcludedSubtree(node)) {
        continue;
      }
      visit(node);
      walk(node.children);
    }
  };
  walk(section.children);
}

/** Block id → block, for every block of `section`. */
export function collectBlocks(section: Layer): Map<string, Layer> {
  const blocks = new Map<string, Layer>();
  forEachBlock(section, (block) => blocks.set(block.id, block));
  return blocks;
}

/**
 * Rebuilds `layers` with `fn` applied to every section (a `section` child of
 * a root `body`, or a root-level `section`). `fn` returns the section, a
 * replacement, or null to remove it. Unchanged input is returned as-is, so
 * callers can rely on reference equality to skip work.
 */
export function mapSections(
  layers: readonly Layer[],
  fn: (section: Layer) => Layer | null,
): Layer[] {
  let changed = false;
  const out: Layer[] = [];

  for (const root of layers) {
    if (isSectionLayer(root)) {
      const next = fn(root);
      if (next !== root) changed = true;
      if (next) out.push(next);
      continue;
    }
    if (root.name === "body" && root.children && root.children.length > 0) {
      let childrenChanged = false;
      const children: Layer[] = [];
      for (const child of root.children) {
        if (!isSectionLayer(child)) {
          children.push(child);
          continue;
        }
        const next = fn(child);
        if (next !== child) childrenChanged = true;
        if (next) children.push(next);
      }
      if (childrenChanged) {
        changed = true;
        out.push({ ...root, children });
        continue;
      }
    }
    out.push(root);
  }

  return changed ? out : (layers as Layer[]);
}

/** Every section, in order (the read-only counterpart of `mapSections`). */
export function listSections(layers: readonly Layer[]): Layer[] {
  const sections: Layer[] = [];
  for (const root of layers) {
    if (isSectionLayer(root)) {
      sections.push(root);
    } else if (root.name === "body" && root.children) {
      for (const child of root.children) {
        if (isSectionLayer(child)) sections.push(child);
      }
    }
  }
  return sections;
}

/**
 * The section with this id, or null. Cheap enough for store selectors: it
 * looks only at the roots and the body's direct children, and allocates
 * nothing.
 */
export function findSection(
  layers: readonly Layer[] | undefined,
  sectionId: string,
): Layer | null {
  if (!layers) return null;
  for (const root of layers) {
    if (isSectionLayer(root)) {
      if (root.id === sectionId) return root;
    } else if (root.name === "body" && root.children) {
      for (const child of root.children) {
        if (child.id === sectionId && isSectionLayer(child)) return child;
      }
    }
  }
  return null;
}

export interface SectionLocation {
  section: Layer;
  /** The located layer (the section itself when the id is the section's). */
  layer: Layer;
  /** True when `layer` is a block of `section` (never true for the section itself). */
  isBlock: boolean;
}

function findInSubtree(
  nodes: readonly Layer[] | undefined,
  layerId: string,
  excluded: boolean,
): { layer: Layer; excluded: boolean } | null {
  if (!nodes) return null;
  for (const node of nodes) {
    const nodeExcluded = excluded || isExcludedSubtree(node);
    if (node.id === layerId) return { layer: node, excluded: nodeExcluded };
    const hit = findInSubtree(node.children, layerId, nodeExcluded);
    if (hit) return hit;
  }
  return null;
}

/** Finds the section that contains (or is) `layerId`, or null. */
export function locateInSection(
  layers: readonly Layer[],
  layerId: string,
): SectionLocation | null {
  for (const section of listSections(layers)) {
    if (section.id === layerId) {
      return { section, layer: section, isBlock: false };
    }
    const hit = findInSubtree(section.children, layerId, false);
    if (hit) return { section, layer: hit.layer, isBlock: !hit.excluded };
  }
  return null;
}

// ─── Slots ──────────────────────────────────────────────────────────────────

export function readSlot<S extends ContentSlot>(
  layer: Layer,
  slot: S,
): SlotValues[S] | undefined {
  return layer.variables?.[slot] as SlotValues[S] | undefined;
}

function setSlot(
  variables: LayerVariables,
  slot: ContentSlot,
  value: SlotValues[ContentSlot] | null,
): void {
  if (value === null) {
    delete variables[slot];
    return;
  }
  switch (slot) {
    case "text":
      variables.text = value as SlotValues["text"];
      return;
    case "link":
      variables.link = value as SlotValues["link"];
      return;
    case "image":
      variables.image = value as SlotValues["image"];
      return;
  }
}

/**
 * `layer` with `override` applied to the slots it offers (`slots`, by default
 * the block's own). `null` removes the slot. Returns `layer` itself when
 * there is nothing to apply.
 */
export function applyBlockOverride(
  layer: Layer,
  override: BlockContentOverride | undefined,
  slots: readonly ContentSlot[] = blockSlots(layer),
): Layer {
  if (!override) return layer;
  let variables: LayerVariables | null = null;
  for (const slot of slots) {
    if (!hasOwn(override, slot)) continue;
    const value = override[slot];
    if (value === undefined) continue;
    variables ??= { ...layer.variables };
    setSlot(variables, slot, value);
  }
  return variables ? { ...layer, variables } : layer;
}

// ─── Equality ───────────────────────────────────────────────────────────────

/**
 * Structural equality for JSON data. Object keys whose value is `undefined`
 * count as absent (as `JSON.stringify` treats them), so `{ a: undefined }`
 * equals `{}`.
 */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null
  ) {
    return false;
  }

  const aIsArray = Array.isArray(a);
  if (aIsArray !== Array.isArray(b)) return false;
  if (aIsArray) {
    const x = a as unknown[];
    const y = b as unknown[];
    if (x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) {
      if (!jsonEqual(x[i], y[i])) return false;
    }
    return true;
  }

  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  let definedInX = 0;
  for (const key in x) {
    if (!hasOwn(x, key) || x[key] === undefined) continue;
    definedInX++;
    if (!hasOwn(y, key) || !jsonEqual(x[key], y[key])) return false;
  }
  let definedInY = 0;
  for (const key in y) {
    if (hasOwn(y, key) && y[key] !== undefined) definedInY++;
  }
  return definedInX === definedInY;
}

/** Slot equality, where `null` ("none") equals an absent slot. */
export function slotValuesEqual(a: unknown, b: unknown): boolean {
  return jsonEqual(a ?? undefined, b ?? undefined);
}

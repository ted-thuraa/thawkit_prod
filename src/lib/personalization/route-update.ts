// path: src/lib/personalization/route-update.ts

import type {
  BlockContentOverride,
  Layer,
  LayerVariables,
} from "@/types/funnel";
import {
  applyBlockOverride,
  blockSlots,
  hasOwn,
  locateInSection,
  mapSections,
  omitKey,
  readSlot,
  slotValuesEqual,
  type ContentSlot,
} from "./model";
import {
  DEFAULT_VERSION,
  getTierVersion,
  resolveShownVersion,
  type PersonalizationContext,
} from "./resolve";

/**
 * Routes an editor write (`updateLayer(pageId, layerId, updates)` semantics:
 * a shallow merge, where `updates.variables` REPLACES the whole variables
 * object) on a result page.
 *
 * WHAT YOU SEE IS WHAT YOU EDIT. A block shows the version its section
 * resolves to for the previewed scores, so content edits go to that version.
 * Only content slots (text, link, image) are versioned; styles, settings,
 * structure and every other variable always go to the shared base layer.
 *
 * NO LEAKAGE. Editors build `updates.variables` from the layer they render,
 * i.e. the version's content. Writing that object to the base would copy the
 * version's image or link into the default content. So each slot is compared
 * with what was on screen, and only slots that actually changed are written
 * (to the version); the base keeps its own slot values.
 */

export type EditTarget =
  /** Write to the layer tree as-is (default content, or not versionable). */
  | { kind: "base" }
  /** Content slots go to this tier's version of the section. */
  | { kind: "version"; sectionId: string; tierId: string }
  /** The section is being peeked at: it is read-only until the peek closes. */
  | { kind: "blocked"; sectionId: string; reason: "peek" };

const BASE_TARGET: EditTarget = Object.freeze({ kind: "base" });

/** Where an edit of `layerId` should go for the current preview. */
export function resolveEditTarget(
  layers: readonly Layer[],
  layerId: string,
  context: PersonalizationContext,
): EditTarget {
  const location = locateInSection(layers, layerId);
  if (!location) return BASE_TARGET;
  const { section } = location;

  if (context.peek && context.peek.sectionId === section.id) {
    return { kind: "blocked", sectionId: section.id, reason: "peek" };
  }
  if (!location.isBlock) return BASE_TARGET;

  const version = resolveShownVersion(section, { ...context, peek: null });
  return version === DEFAULT_VERSION
    ? BASE_TARGET
    : { kind: "version", sectionId: section.id, tierId: version };
}

/**
 * The next layer tree after applying `updates` to `layerId` for `target`.
 * Returns `layers` itself when the write changes nothing (so callers don't
 * mark the page dirty), or when the target is blocked.
 */
export function routeLayerUpdate(
  layers: Layer[],
  layerId: string,
  updates: Partial<Layer>,
  target: EditTarget,
): Layer[] {
  if (target.kind === "blocked") return layers;
  if (target.kind === "version") {
    const location = locateInSection(layers, layerId);
    if (
      location &&
      location.isBlock &&
      location.section.id === target.sectionId &&
      getTierVersion(location.section, target.tierId)
    ) {
      const next = writeToVersion(
        location.section,
        location.layer,
        target.tierId,
        updates,
      );
      return next === location.section
        ? layers
        : mapSections(layers, (s) => (s === location.section ? next : s));
    }
    // The version disappeared under us: a plain write is the safe fallback.
  }
  return replaceLayer(layers, layerId, (layer) => mergeUpdates(layer, updates));
}

// ─── Internals ──────────────────────────────────────────────────────────────

/** `{ ...layer, ...updates }`, or `layer` itself when no value changes. */
function mergeUpdates(layer: Layer, updates: Partial<Layer>): Layer {
  for (const key of Object.keys(updates) as (keyof Layer)[]) {
    if (updates[key] !== layer[key]) return { ...layer, ...updates };
  }
  return layer;
}

/** Replaces one layer by id, re-creating only its ancestors. */
function replaceLayer(
  nodes: Layer[],
  layerId: string,
  update: (layer: Layer) => Layer,
): Layer[] {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    let next: Layer = node;
    if (node.id === layerId) {
      next = update(node);
    } else if (node.children && node.children.length > 0) {
      const children = replaceLayer(node.children, layerId, update);
      if (children !== node.children) next = { ...node, children };
    }
    if (next !== node) {
      const out = nodes.slice();
      out[i] = next;
      return out;
    }
  }
  return nodes;
}

/**
 * The base's variables after an edit made through a version: every
 * non-slot key comes from the edit (absent = removed, as with a plain
 * write), while the block's slots keep the base's own values.
 */
function baseVariablesAfterEdit(
  base: LayerVariables | undefined,
  edited: LayerVariables,
  slots: readonly ContentSlot[],
): LayerVariables | undefined {
  // Spread (not key-by-key assignment) so no key can reach a prototype setter.
  const next: LayerVariables = { ...edited };
  for (const slot of slots) {
    const value = base?.[slot];
    if (value === undefined) delete next[slot];
    else Object.assign(next, { [slot]: value });
  }

  // Unchanged when the same keys hold the same references.
  const before = base ?? {};
  const keys = new Set([...Object.keys(before), ...Object.keys(next)]);
  for (const key of keys) {
    const k = key as keyof LayerVariables;
    if (before[k] !== next[k]) return next;
  }
  return base;
}

function writeToVersion(
  section: Layer,
  block: Layer,
  tierId: string,
  updates: Partial<Layer>,
): Layer {
  const slots = blockSlots(block);
  const textVersioned = slots.includes("text");
  const version = getTierVersion(section, tierId)!;
  const existing = hasOwn(version.blocks, block.id)
    ? version.blocks[block.id]
    : undefined;
  const onScreen = applyBlockOverride(block, existing, slots);

  // 1. Split: changed content slots → version; everything else → base.
  const changed: Partial<Record<ContentSlot, unknown>> = {};
  const baseUpdates: Partial<Layer> = omitKey(omitKey(updates, "variables"), "content");

  if (hasOwn(updates, "variables")) {
    const edited = updates.variables ?? {};
    for (const slot of slots) {
      const value = edited[slot];
      if (!slotValuesEqual(value, readSlot(onScreen, slot))) {
        changed[slot] = value ?? null;
      }
    }
    const baseVariables = baseVariablesAfterEdit(block.variables, edited, slots);
    if (baseVariables !== block.variables) baseUpdates.variables = baseVariables;
  }

  // Legacy plain-text `content`: part of the text slot when text is versioned.
  if (hasOwn(updates, "content")) {
    if (!textVersioned) {
      baseUpdates.content = updates.content;
    } else if (updates.content !== onScreen.content && !hasOwn(changed, "text")) {
      changed.text = {
        type: "dynamic_text",
        data: { content: updates.content ?? "" },
      };
    }
  }

  // 2. Base write (styles, settings, non-slot variables, structure).
  const nextBlock = mergeUpdates(block, baseUpdates);

  // 3. Version write. A value equal to the default stops being an override,
  //    so the block follows the default again ("nothing changed").
  let override: BlockContentOverride | undefined = existing;
  for (const slot of Object.keys(changed) as ContentSlot[]) {
    const value = changed[slot];
    const followsDefault = slotValuesEqual(value, readSlot(nextBlock, slot));
    if (followsDefault) {
      if (override && hasOwn(override, slot)) override = omitKey(override, slot);
    } else {
      override = { ...override, [slot]: value } as BlockContentOverride;
    }
  }

  const overrideChanged = override !== existing;
  if (nextBlock === block && !overrideChanged) return section;

  let next = section;
  if (nextBlock !== block && section.children) {
    next = {
      ...section,
      children: replaceLayer(section.children, block.id, () => nextBlock),
    };
  }
  if (overrideChanged) {
    const otherBlocks = omitKey(version.blocks, block.id);
    const blocks =
      override && Object.keys(override).length > 0
        ? { ...otherBlocks, [block.id]: override }
        : otherBlocks;
    const versions = next.personalization!.versions!;
    next = {
      ...next,
      personalization: {
        ...next.personalization,
        versions: {
          ...versions,
          byTier: { ...versions.byTier, [tierId]: { ...version, blocks } },
        },
      },
    };
  }
  return next;
}

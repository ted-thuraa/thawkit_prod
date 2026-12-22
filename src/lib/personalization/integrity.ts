// path: src/lib/personalization/integrity.ts

import type {
  BlockContentOverride,
  Layer,
  PageType,
  SectionPersonalization,
  SectionVersion,
} from "@/types/funnel";
import { blockSlots, collectBlocks, isSectionLayer, omitKey } from "./model";

/**
 * Keeps stored personalization consistent with the tree it lives in.
 *
 *  - `prunePersonalization` runs before a result page is saved (client and
 *    server). It removes personalization the page can't use: anything on a
 *    page that isn't a result page, on a layer that isn't a top-level
 *    section, overrides of blocks that were deleted or moved out of their
 *    section, and slots a block doesn't offer. Versions of deleted tiers are
 *    KEPT: the popover lists them so the user decides.
 *  - `remapPersonalizationIds` follows a duplicate / copy / paste, which gives
 *    every copied layer a new id: overrides are keyed by block id.
 *
 * Both return their input unchanged (same reference) when there is nothing
 * to do, so calling them on every save is cheap and never dirties a page.
 */

// ─── Pruning ────────────────────────────────────────────────────────────────

function pruneOverride(
  override: BlockContentOverride,
  block: Layer,
): BlockContentOverride | null {
  let next: BlockContentOverride | null = null;
  const allowed = blockSlots(block);
  for (const key of Object.keys(override) as (keyof BlockContentOverride)[]) {
    if (override[key] !== undefined && allowed.includes(key)) continue;
    next = omitKey(next ?? override, key);
  }
  const result = next ?? override;
  return Object.keys(result).length > 0 ? result : null;
}

function pruneVersion(
  version: SectionVersion,
  blocks: ReadonlyMap<string, Layer>,
): SectionVersion {
  let changed = false;
  const kept: [string, BlockContentOverride][] = [];
  for (const [id, override] of Object.entries(version.blocks)) {
    const block = blocks.get(id);
    const pruned = block ? pruneOverride(override, block) : null;
    if (pruned !== override) changed = true;
    if (pruned) kept.push([id, pruned]);
  }
  // `Object.fromEntries` defines own properties: no key reaches a prototype setter.
  return changed ? { ...version, blocks: Object.fromEntries(kept) } : version;
}

/** One section's personalization, cleaned; null when nothing is left. */
function pruneSection(section: Layer): SectionPersonalization | null {
  const current = section.personalization!;
  let { visibility, versions } = current;

  if (visibility?.mode === "tiers") {
    const unique = [...new Set(visibility.tierIds)];
    if (unique.length !== visibility.tierIds.length) {
      visibility = { ...visibility, tierIds: unique };
    }
  }

  if (versions) {
    const blocks = collectBlocks(section);
    let changed = false;
    const byTier = Object.entries(versions.byTier).map(([tierId, version]) => {
      const pruned = pruneVersion(version, blocks);
      if (pruned !== version) changed = true;
      return [tierId, pruned] as const;
    });
    if (changed) versions = { ...versions, byTier: Object.fromEntries(byTier) };
  }

  if (!visibility && !versions) return null;
  if (visibility === current.visibility && versions === current.versions) {
    return current;
  }
  return {
    ...(visibility ? { visibility } : {}),
    ...(versions ? { versions } : {}),
  };
}

function pruneNodes(
  nodes: Layer[],
  parent: Layer | null,
  isResultPage: boolean,
): Layer[] {
  let out: Layer[] | null = null;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    // The server prunes untrusted trees: never assume a node is well-formed.
    if (typeof node !== "object" || node === null) continue;
    let next = node;

    if (node.personalization) {
      const isTopLevelSection =
        isSectionLayer(node) && (parent === null || parent.name === "body");
      const kept = isResultPage && isTopLevelSection ? pruneSection(node) : null;
      if (kept === null) next = omitKey(node, "personalization");
      else if (kept !== node.personalization) next = { ...node, personalization: kept };
    }

    if (Array.isArray(node.children) && node.children.length > 0) {
      const children = pruneNodes(node.children, node, isResultPage);
      if (children !== node.children) next = { ...next, children };
    }

    if (next !== node) {
      out ??= nodes.slice();
      out[i] = next;
    }
  }
  return out ?? nodes;
}

/** `layers` with every unusable piece of personalization removed. */
export function prunePersonalization(
  layers: Layer[],
  pageType: PageType,
): Layer[] {
  return Array.isArray(layers)
    ? pruneNodes(layers, null, pageType === "result_page")
    : layers;
}

// ─── Id remapping ───────────────────────────────────────────────────────────

function remapVersions(
  personalization: SectionPersonalization,
  idMap: ReadonlyMap<string, string>,
): SectionPersonalization {
  const versions = personalization.versions;
  if (!versions) return personalization;

  // `Object.fromEntries` defines own properties, so no key can reach a
  // prototype setter.
  const byTier = Object.fromEntries(
    Object.entries(versions.byTier).map(([tierId, version]) => {
      const blocks: [string, BlockContentOverride][] = [];
      for (const [oldId, override] of Object.entries(version.blocks)) {
        const newId = idMap.get(oldId);
        // A block outside the copied subtree can't belong to the copy.
        if (newId !== undefined) blocks.push([newId, override]);
      }
      return [tierId, { ...version, blocks: Object.fromEntries(blocks) }];
    }),
  );
  return { ...personalization, versions: { ...versions, byTier } };
}

/**
 * After `layer`'s subtree got new ids (`idMap`: old id → new id), re-keys
 * every version override inside it. Call it with the regenerated subtree.
 */
export function remapPersonalizationIds(
  layer: Layer,
  idMap: ReadonlyMap<string, string>,
): Layer {
  let next = layer;
  if (layer.personalization?.versions) {
    next = { ...layer, personalization: remapVersions(layer.personalization, idMap) };
  }
  const children = layer.children;
  if (children && children.length > 0) {
    let out: Layer[] | null = null;
    for (let i = 0; i < children.length; i++) {
      const child = remapPersonalizationIds(children[i], idMap);
      if (child !== children[i]) {
        out ??= children.slice();
        out[i] = child;
      }
    }
    if (out) next = { ...next, children: out };
  }
  return next;
}

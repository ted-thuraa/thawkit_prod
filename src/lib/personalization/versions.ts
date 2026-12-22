// path: src/lib/personalization/versions.ts

import type { ScoreTier } from "@/lib/scoring/score-tier-defaults";
import type {
  BlockContentOverride,
  Layer,
  ScoreRef,
  SectionPersonalization,
  SectionVersion,
  SectionVersions,
  SectionVisibility,
} from "@/types/funnel";
import {
  applyBlockOverride,
  blockSlots,
  collectBlocks,
  hasOwn,
  isExcludedSubtree,
  omitKey,
  readSlot,
  slotValuesEqual,
} from "./model";
import { DEFAULT_VERSION, getTierVersion, type VersionKey } from "./resolve";

/**
 * Pure operations on one section's personalization: the data side of the
 * Personalize popover. Each takes a section layer and returns the updated
 * section (the caller writes it back through the pages store), or the same
 * reference when nothing changes.
 *
 * Every operation keeps `personalization` compact: an empty rule set is
 * removed, so "no personalization" is always represented the same way.
 */

export const OVERALL_SCORE: ScoreRef = Object.freeze({ kind: "overall" });

function withPersonalization(
  section: Layer,
  next: SectionPersonalization,
): Layer {
  const compact: SectionPersonalization = {};
  if (next.visibility) compact.visibility = next.visibility;
  if (next.versions) compact.versions = next.versions;

  if (!compact.visibility && !compact.versions) {
    return section.personalization ? omitKey(section, "personalization") : section;
  }
  return { ...section, personalization: compact };
}

function withVersions(section: Layer, versions: SectionVersions | undefined): Layer {
  return withPersonalization(section, { ...section.personalization, versions });
}

// ─── Visibility ─────────────────────────────────────────────────────────────

/** Sets "Who sees this?". `undefined` = everyone. Tier ids are de-duplicated. */
export function setSectionVisibility(
  section: Layer,
  visibility: SectionVisibility | undefined,
): Layer {
  const next =
    visibility?.mode === "tiers"
      ? { ...visibility, tierIds: [...new Set(visibility.tierIds)] }
      : visibility;
  return withPersonalization(section, { ...section.personalization, visibility: next });
}

// ─── Versions on / off ──────────────────────────────────────────────────────

/** Turns "Different versions by score" on (no-op when already on). */
export function enableVersions(
  section: Layer,
  basedOn: ScoreRef = OVERALL_SCORE,
): Layer {
  if (section.personalization?.versions) return section;
  return withVersions(section, { basedOn, byTier: {} });
}

/** Changes the score that picks the version. Existing versions are kept. */
export function setVersionsBasedOn(section: Layer, basedOn: ScoreRef): Layer {
  const versions = section.personalization?.versions;
  if (!versions) return section;
  return withVersions(section, { ...versions, basedOn });
}

/**
 * Turns versions off, keeping one version as the content everyone gets:
 * `DEFAULT_VERSION` keeps the default content; a tier id first writes that
 * version's overrides into the section's blocks. Every other version is
 * discarded.
 */
export function disableVersions(section: Layer, keep: VersionKey): Layer {
  if (!section.personalization?.versions) return section;
  const base =
    keep === DEFAULT_VERSION ? section : collapseVersionIntoBase(section, keep);
  return withVersions(base, undefined);
}

function collapseVersionIntoBase(section: Layer, tierId: string): Layer {
  const blocks = getTierVersion(section, tierId)?.blocks;
  if (!blocks || Object.keys(blocks).length === 0 || !section.children) {
    return section;
  }

  const write = (nodes: Layer[]): Layer[] => {
    let out: Layer[] | null = null;
    nodes.forEach((node, i) => {
      if (isExcludedSubtree(node)) return;
      let next = hasOwn(blocks, node.id)
        ? applyBlockOverride(node, blocks[node.id])
        : node;
      if (node.children && node.children.length > 0) {
        const children = write(node.children);
        if (children !== node.children) next = { ...next, children };
      }
      if (next !== node) {
        out ??= nodes.slice();
        out[i] = next;
      }
    });
    return out ?? nodes;
  };

  const children = write(section.children);
  return children === section.children ? section : { ...section, children };
}

// ─── Tier versions ──────────────────────────────────────────────────────────

/**
 * "Add version": gives `tierId` its own version, starting as an exact copy of
 * the default content (no overrides). No-op when versions are off or the
 * tier already has one.
 */
export function addTierVersion(section: Layer, tierId: string): Layer {
  const versions = section.personalization?.versions;
  if (!versions || hasOwn(versions.byTier, tierId)) return section;
  const added: SectionVersion = { blocks: {} };
  return withVersions(section, {
    ...versions,
    byTier: { ...versions.byTier, [tierId]: added },
  });
}

/**
 * "Reset": deletes `tierId`'s version, so that tier follows the default
 * content again. Also how a deleted tier's leftover version is removed.
 */
export function removeTierVersion(section: Layer, tierId: string): Layer {
  const versions = section.personalization?.versions;
  if (!versions || !hasOwn(versions.byTier, tierId)) return section;
  return withVersions(section, {
    ...versions,
    byTier: omitKey(versions.byTier, tierId),
  });
}

// ─── Summary (popover rows, version pill) ───────────────────────────────────

function overrideDiffers(
  block: Layer,
  override: BlockContentOverride,
): boolean {
  for (const slot of blockSlots(block)) {
    if (!hasOwn(override, slot) || override[slot] === undefined) continue;
    if (!slotValuesEqual(override[slot], readSlot(block, slot))) return true;
  }
  return false;
}

function differingCount(
  overrides: Readonly<Record<string, BlockContentOverride>>,
  blocks: ReadonlyMap<string, Layer>,
): number {
  let count = 0;
  for (const id of Object.keys(overrides)) {
    const block = blocks.get(id);
    if (block && overrideDiffers(block, overrides[id])) count++;
  }
  return count;
}

/**
 * How many blocks `tierId`'s version actually changes: overrides of blocks
 * that still exist and whose content differs from the default.
 */
export function countDifferingBlocks(section: Layer, tierId: string): number {
  const overrides = getTierVersion(section, tierId)?.blocks;
  return overrides ? differingCount(overrides, collectBlocks(section)) : 0;
}

export interface TierVersionRow {
  tierId: string;
  hasOwnVersion: boolean;
  /** Blocks this tier's version changes (0 without an own version). */
  differingBlocks: number;
}

export interface SectionVersionsSummary {
  enabled: boolean;
  basedOn: ScoreRef | null;
  /** One row per current tier, in tier order. */
  rows: TierVersionRow[];
  /** Versions kept for tiers that no longer exist. */
  orphanTierIds: string[];
  /** Current tiers with their own version ("2 of 3 tiers differ"). */
  ownVersionCount: number;
  /** Some current tier still shows the default content ("Everyone else"). */
  defaultReachable: boolean;
  /** Distinct contents respondents can get (the version pill's count). */
  versionCount: number;
}

export interface ReachableVersion {
  /** `DEFAULT_VERSION` ("Everyone else") or a tier id. */
  key: VersionKey;
  /** The current tiers that get this content, in tier order. */
  tierIds: string[];
}

/**
 * The contents respondents can actually get, in display order: "Everyone
 * else" first (while some tier still follows it), then each current tier's
 * own version, in tier order. Versions of deleted tiers are never reachable.
 * Empty when versions are off. Takes the versions alone (not the section), so
 * the version pill can subscribe to them without re-rendering on every block
 * edit; its length is the pill's count.
 */
export function listReachableVersions(
  versions: SectionVersions | undefined,
  tiers: readonly ScoreTier[],
): ReachableVersion[] {
  if (!versions) return [];
  const followers: string[] = [];
  const own: ReachableVersion[] = [];
  for (const tier of tiers) {
    if (hasOwn(versions.byTier, tier.id)) own.push({ key: tier.id, tierIds: [tier.id] });
    else followers.push(tier.id);
  }
  return followers.length > 0
    ? [{ key: DEFAULT_VERSION, tierIds: followers }, ...own]
    : own;
}

export function summarizeSectionVersions(
  section: Layer,
  tiers: readonly ScoreTier[],
): SectionVersionsSummary {
  const versions = section.personalization?.versions;
  if (!versions) {
    return {
      enabled: false,
      basedOn: null,
      rows: tiers.map((tier) => ({
        tierId: tier.id,
        hasOwnVersion: false,
        differingBlocks: 0,
      })),
      orphanTierIds: [],
      ownVersionCount: 0,
      defaultReachable: true,
      versionCount: 1,
    };
  }

  const blocks = collectBlocks(section);
  const currentIds = new Set(tiers.map((t) => t.id));
  const rows = tiers.map((tier) => {
    const own = hasOwn(versions.byTier, tier.id);
    return {
      tierId: tier.id,
      hasOwnVersion: own,
      differingBlocks: own
        ? differingCount(versions.byTier[tier.id].blocks, blocks)
        : 0,
    };
  });
  const ownVersionCount = rows.filter((r) => r.hasOwnVersion).length;
  const defaultReachable = ownVersionCount < tiers.length;

  return {
    enabled: true,
    basedOn: versions.basedOn,
    rows,
    orphanTierIds: Object.keys(versions.byTier).filter((id) => !currentIds.has(id)),
    ownVersionCount,
    defaultReachable,
    versionCount: ownVersionCount + (defaultReachable ? 1 : 0),
  };
}

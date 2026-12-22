// path: src/lib/personalization/resolve.ts

import { resolveScoreTier } from "@/lib/scoring/score-tiers";
import type { ScoreTier } from "@/lib/scoring/score-tier-defaults";
import type {
  BlockContentOverride,
  Layer,
  ScoreRef,
  SectionPersonalization,
  SectionVersion,
} from "@/types/funnel";
import {
  applyBlockOverride,
  hasOwn,
  isExcludedSubtree,
  listSections,
  mapSections,
  omitKey,
} from "./model";

/**
 * What a respondent (or the editor's preview) sees on a result page: which
 * sections are visible and which content version each one shows.
 *
 * ONE implementation for both runtimes. The editor canvas calls
 * `applyResultPersonalization` in "editor" mode with simulated scores; the
 * public renderer will call it in "respondent" mode with the computed
 * `ScoreResult` (see `scoresFromResult`), so what the creator previews is
 * exactly what a respondent gets.
 *
 * RULES
 *  - A score is a 0–100 percentage, or null when it can't be computed (no
 *    scored questions, a deleted or excluded category). Tiers are looked up
 *    with `resolveScoreTier`: lower bounds, shared by every score.
 *  - Visibility (decided 2026-12-21: fail closed). No rule → visible.
 *    "nobody" → hidden. "tiers" → visible only when the score is known and
 *    its tier is selected. An uncomputable score hides the section: tier-
 *    targeted advice must never reach someone who has no such score.
 *  - Versions: the `basedOn` score's tier shows its own version when it has
 *    one; otherwise (no version, uncomputable score, versions off) the
 *    section shows its default content. Versions of deleted tiers are never
 *    chosen.
 *  - Editor peek: temporarily shows one section's chosen version.
 */

/** The default content's version key. Tier ids (`tier_…`) can never equal it. */
export const DEFAULT_VERSION = "default";

/** `DEFAULT_VERSION` or a score tier id. */
export type VersionKey = string;

export interface PersonalizationScores {
  /** Overall percentage, or null when it can't be computed. */
  overall: number | null;
  /** Category id → percentage. Missing or null: can't be computed. */
  categories: Readonly<Record<string, number | null | undefined>>;
}

export interface VersionPeek {
  sectionId: string;
  version: VersionKey;
}

export interface PersonalizationContext {
  scores: PersonalizationScores;
  tiers: readonly ScoreTier[];
  /** Editor only: show this section's chosen version instead of the resolved one. */
  peek?: VersionPeek | null;
}

// ─── Scores and tiers ───────────────────────────────────────────────────────

export function scoreFor(
  ref: ScoreRef,
  scores: PersonalizationScores,
): number | null {
  const value =
    ref.kind === "overall"
      ? scores.overall
      : hasOwn(scores.categories, ref.categoryId)
        ? scores.categories[ref.categoryId]
        : null;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The tier the referenced score falls into, or null when it can't be computed. */
export function tierIdFor(
  ref: ScoreRef,
  scores: PersonalizationScores,
  tiers: readonly ScoreTier[],
): string | null {
  const percent = scoreFor(ref, scores);
  return percent === null ? null : (resolveScoreTier(percent, tiers)?.id ?? null);
}

// ─── Visibility ─────────────────────────────────────────────────────────────

export type VisibilityReason =
  /** No rule. */
  | "everyone"
  | "nobody"
  /** The score's tier is one of the selected tiers. */
  | "in_tiers"
  /** The score's tier is not selected. */
  | "not_in_tiers"
  /** The rule's score can't be computed, so the section is hidden. */
  | "score_unavailable";

export interface VisibilityResult {
  visible: boolean;
  reason: VisibilityReason;
}

export function evaluateSectionVisibility(
  personalization: SectionPersonalization | undefined,
  scores: PersonalizationScores,
  tiers: readonly ScoreTier[],
): VisibilityResult {
  const rule = personalization?.visibility;
  if (!rule) return { visible: true, reason: "everyone" };
  if (rule.mode === "nobody") return { visible: false, reason: "nobody" };

  const tierId = tierIdFor(rule.score, scores, tiers);
  if (tierId === null) return { visible: false, reason: "score_unavailable" };
  return rule.tierIds.includes(tierId)
    ? { visible: true, reason: "in_tiers" }
    : { visible: false, reason: "not_in_tiers" };
}

// ─── Versions ───────────────────────────────────────────────────────────────

/** The section's own version for `tierId`, or null. */
export function getTierVersion(
  section: Layer,
  tierId: string,
): SectionVersion | null {
  const byTier = section.personalization?.versions?.byTier;
  return byTier && hasOwn(byTier, tierId) ? byTier[tierId] : null;
}

/** Which version the section shows for these scores (or the peek). */
export function resolveShownVersion(
  section: Layer,
  context: PersonalizationContext,
): VersionKey {
  const { peek } = context;
  if (peek && peek.sectionId === section.id) {
    return peek.version !== DEFAULT_VERSION && getTierVersion(section, peek.version)
      ? peek.version
      : DEFAULT_VERSION;
  }

  const versions = section.personalization?.versions;
  if (!versions) return DEFAULT_VERSION;
  const tierId = tierIdFor(versions.basedOn, context.scores, context.tiers);
  return tierId !== null && getTierVersion(section, tierId) ? tierId : DEFAULT_VERSION;
}

interface ApplyState {
  /** Overrides not applied yet; the walk stops once this reaches 0. */
  remaining: number;
}

function applyInLayer(
  layer: Layer,
  blocks: Readonly<Record<string, BlockContentOverride>>,
  state: ApplyState,
): Layer {
  if (isExcludedSubtree(layer)) return layer;

  let next = layer;
  if (hasOwn(blocks, layer.id)) {
    state.remaining--;
    next = applyBlockOverride(layer, blocks[layer.id]);
  }
  const children = layer.children;
  if (children && children.length > 0 && state.remaining > 0) {
    const nextChildren = applyInChildren(children, blocks, state);
    if (nextChildren !== children) next = { ...next, children: nextChildren };
  }
  return next;
}

function applyInChildren(
  children: Layer[],
  blocks: Readonly<Record<string, BlockContentOverride>>,
  state: ApplyState,
): Layer[] {
  let out: Layer[] | null = null;
  for (let i = 0; i < children.length && state.remaining > 0; i++) {
    const child = children[i];
    const next = applyInLayer(child, blocks, state);
    if (next !== child) {
      out ??= children.slice();
      out[i] = next;
    }
  }
  return out ?? children;
}

/**
 * The section with `version`'s overrides applied to its blocks. Untouched
 * branches keep their identity (memoized renderers skip them). The default
 * version, or a version with no overrides, returns `section` itself.
 */
export function applySectionVersion(section: Layer, version: VersionKey): Layer {
  if (version === DEFAULT_VERSION) return section;
  const blocks = getTierVersion(section, version)?.blocks;
  if (!blocks) return section;
  const remaining = Object.keys(blocks).length;
  if (remaining === 0 || !section.children) return section;

  const children = applyInChildren(section.children, blocks, { remaining });
  return children === section.children ? section : { ...section, children };
}

// ─── Whole page ─────────────────────────────────────────────────────────────
//
// Two steps, so a caller can skip the expensive one:
//  1. `planResultPersonalization`: per personalized section, the version it
//     shows and whether it is visible. Cheap (tier lookups only) and
//     summarized by a `key`: equal keys ⇒ equal plans.
//  2. `applyPersonalizationPlan`: builds the resolved tree. Applied sections
//     are cached by (section object, version), so the same section in the
//     same version keeps its identity across calls and memoized renderers
//     skip it. Layer trees are treated as immutable, as the pages store
//     already guarantees.

export type PersonalizationMode =
  /** Canvas: hidden sections stay in the tree (reported) so they remain selectable. */
  | "editor"
  /** Public page: hidden sections are removed and every rule is stripped. */
  | "respondent";

export interface PersonalizationPlan {
  /** Personalized section id → the version it shows. */
  versions: ReadonlyMap<string, VersionKey>;
  /** Sections hidden for these scores. */
  hiddenSectionIds: ReadonlySet<string>;
  /** Equal plans have equal keys: a cheap identity for memoization. */
  key: string;
}

export function planResultPersonalization(
  layers: readonly Layer[],
  context: PersonalizationContext,
): PersonalizationPlan {
  const versions = new Map<string, VersionKey>();
  const hiddenSectionIds = new Set<string>();
  const entries: [string, VersionKey, boolean][] = [];

  for (const section of listSections(layers)) {
    const personalization = section.personalization;
    if (!personalization) continue;
    const { visible } = evaluateSectionVisibility(
      personalization,
      context.scores,
      context.tiers,
    );
    const version = resolveShownVersion(section, context);
    versions.set(section.id, version);
    if (!visible) hiddenSectionIds.add(section.id);
    entries.push([section.id, version, visible]);
  }

  return { versions, hiddenSectionIds, key: JSON.stringify(entries) };
}

const appliedVersionCache = new WeakMap<Layer, Map<VersionKey, Layer>>();

/** `applySectionVersion`, memoized by section identity and version. */
function applySectionVersionCached(section: Layer, version: VersionKey): Layer {
  if (version === DEFAULT_VERSION) return section;
  let byVersion = appliedVersionCache.get(section);
  const cached = byVersion?.get(version);
  if (cached) return cached;

  const applied = applySectionVersion(section, version);
  if (!byVersion) {
    byVersion = new Map();
    appliedVersionCache.set(section, byVersion);
  }
  byVersion.set(version, applied);
  return applied;
}

/** The resolved tree for a plan made from the same `layers`. */
export function applyPersonalizationPlan(
  layers: readonly Layer[],
  plan: PersonalizationPlan,
  mode: PersonalizationMode = "editor",
): Layer[] {
  return mapSections(layers, (section) => {
    if (!section.personalization) return section;
    if (mode === "respondent" && plan.hiddenSectionIds.has(section.id)) {
      return null;
    }
    const applied = applySectionVersionCached(
      section,
      plan.versions.get(section.id) ?? DEFAULT_VERSION,
    );
    // Respondents get the resolved content only, never the other versions.
    return mode === "respondent" ? omitKey(applied, "personalization") : applied;
  });
}

export interface ResolvedPersonalization {
  layers: Layer[];
  /** Sections hidden for these scores (editor mode; empty in respondent mode). */
  hiddenSectionIds: ReadonlySet<string>;
  /** Personalized section id → the version it shows. */
  shownVersions: ReadonlyMap<string, VersionKey>;
}

const NO_SECTIONS: ReadonlySet<string> = new Set();

/**
 * Resolves a result page's layer tree for one set of scores (plan + apply).
 * Sections without personalization keep their identity, and so does the
 * whole tree when nothing applies.
 */
export function applyResultPersonalization(
  layers: readonly Layer[],
  context: PersonalizationContext,
  mode: PersonalizationMode = "editor",
): ResolvedPersonalization {
  const plan = planResultPersonalization(layers, context);
  return {
    layers: applyPersonalizationPlan(layers, plan, mode),
    hiddenSectionIds: mode === "editor" ? plan.hiddenSectionIds : NO_SECTIONS,
    shownVersions: plan.versions,
  };
}

// path: src/stores/editor/useResultPreviewStore.ts

import { create } from "zustand";
import {
  linkedCategoryScores,
  meanPercent,
  tierPresetPercent,
  toWholePercent,
  type PersonalizationContext,
  type VersionPeek,
} from "@/lib/personalization";
import { resolveScoreTier } from "@/lib/scoring/score-tiers";
import type { ScoreTier } from "@/lib/scoring/score-tier-defaults";
import type { ScoreRef } from "@/types/funnel";
import { useCanvasTextEditorStore } from "./useCanvasTextEditorStore";

/**
 * Result-page preview: the scores the editor pretends a respondent has.
 * Drives the "viewing as" bar, the score simulator and what the canvas shows
 * (visibility rules, tier versions, later the score merge tags).
 *
 * BEHAVIOUR (matches the reference simulator; math in
 * `lib/personalization/simulation.ts`):
 *  - LINKED: the categories follow the overall score with a fixed spread,
 *    their mean always equal to it. Dragging the overall score, picking a
 *    tier chip and "Relink to overall" all (re)link.
 *  - UNLINKED: dragging a category moves only that category, and the overall
 *    score becomes the categories' mean.
 * Either way the overall score is the categories' mean, and the selected
 * tier chip is the tier the overall score falls into (`selectPreviewTier`).
 *
 * EDITOR-ONLY and never saved. It belongs to the funnel, not to one page:
 * moving between result pages keeps the same simulated respondent. It resets
 * when another campaign is hydrated; each session starts on the first tier.
 */

interface ResultPreviewState {
  /** Whole percentage, 0–100. */
  overall: number;
  /** The funnel's scored categories, in order (the order shapes the spread). */
  categoryIds: string[];
  /** Category id → whole percentage. */
  categories: Record<string, number>;
  /** The categories follow the overall score. */
  linked: boolean;
  /** A tier preset has been applied (the session's starting point is set). */
  initialized: boolean;
  simulatorOpen: boolean;
  /** Editor peek at one section's version (the version pill). */
  peek: VersionPeek | null;
  /** The section whose Personalize popover is open, or null. */
  personalizeSectionId: string | null;
}

interface ResultPreviewActions {
  /** "Viewing as" chip: the overall score jumps to the tier's preset; categories relink. */
  applyTierPreset: (tier: ScoreTier) => void;
  /** Overall slider: the categories (re)link and follow it. */
  setOverallScore: (percent: number) => void;
  /** Category slider: only that category moves; the overall becomes the mean. Unlinks. */
  setCategoryScore: (categoryId: string, percent: number) => void;
  /** "Relink to overall": the categories follow the overall score again. */
  relinkCategories: () => void;
  /**
   * A Personalize row's "Edit": previews `tier` for the score a section's
   * versions are based on. Overall → the tier's preset (as a chip does);
   * a category → only that category moves to the preset. Ends any peek.
   */
  previewScoreTier: (score: ScoreRef, tier: ScoreTier) => void;
  /**
   * Follows the funnel's category list. Linked: the spread is recomputed for
   * the new list. Unlinked: values are kept, a new category starts at the
   * overall score, and the overall score is the new mean.
   */
  syncCategories: (categoryIds: readonly string[]) => void;
  setSimulatorOpen: (open: boolean) => void;
  setPeek: (peek: VersionPeek | null) => void;
  /** Opens the Personalize popover for a section; null closes it. */
  setPersonalizeSectionId: (sectionId: string | null) => void;
  reset: () => void;
}

export type ResultPreviewStore = ResultPreviewState & ResultPreviewActions;

const INITIAL_STATE: ResultPreviewState = {
  overall: 0,
  categoryIds: [],
  categories: {},
  linked: true,
  initialized: false,
  simulatorOpen: false,
  peek: null,
  personalizeSectionId: null,
};

function linkedCategories(
  overall: number,
  categoryIds: readonly string[],
): Record<string, number> {
  const scores = linkedCategoryScores(overall, categoryIds.length);
  return Object.fromEntries(categoryIds.map((id, i) => [id, scores[i]]));
}

function categoryMean(
  categories: Readonly<Record<string, number>>,
  categoryIds: readonly string[],
): number | null {
  return meanPercent(categoryIds.map((id) => categories[id] ?? 0));
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/**
 * A preview change (or a change to a section's versions) can swap the
 * version a block shows. Close an open inline text edit first, so its pending
 * content lands in the version it was typed into rather than the one shown
 * next.
 */
export function finishCanvasTextEditing(): void {
  const textEditor = useCanvasTextEditorStore.getState();
  if (textEditor.isEditing) textEditor.requestFinish();
}

export const useResultPreviewStore = create<ResultPreviewStore>((set, get) => ({
  ...INITIAL_STATE,

  applyTierPreset: (tier) => {
    finishCanvasTextEditing();
    const overall = tierPresetPercent(tier);
    set({
      overall,
      categories: linkedCategories(overall, get().categoryIds),
      linked: true,
      initialized: true,
    });
  },

  setOverallScore: (percent) => {
    const overall = toWholePercent(percent);
    const { overall: current, linked, categoryIds } = get();
    if (overall === current && linked) return;
    finishCanvasTextEditing();
    set({
      overall,
      categories: linkedCategories(overall, categoryIds),
      linked: true,
    });
  },

  setCategoryScore: (categoryId, percent) => {
    const value = toWholePercent(percent);
    const { categories, categoryIds, overall } = get();
    if (!categoryIds.includes(categoryId) || categories[categoryId] === value) return;
    finishCanvasTextEditing();
    const next = { ...categories, [categoryId]: value };
    set({
      categories: next,
      overall: categoryMean(next, categoryIds) ?? overall,
      linked: false,
    });
  },

  relinkCategories: () => {
    const { overall, categoryIds, linked } = get();
    if (linked) return;
    finishCanvasTextEditing();
    set({ categories: linkedCategories(overall, categoryIds), linked: true });
  },

  previewScoreTier: (score, tier) => {
    const { setPeek, applyTierPreset, setCategoryScore } = get();
    setPeek(null);
    if (score.kind === "overall") applyTierPreset(tier);
    else setCategoryScore(score.categoryId, tierPresetPercent(tier));
  },

  syncCategories: (categoryIds) => {
    const state = get();
    if (sameIds(state.categoryIds, categoryIds)) return;
    const ids = [...categoryIds];
    if (state.linked) {
      set({ categoryIds: ids, categories: linkedCategories(state.overall, ids) });
      return;
    }
    const categories = Object.fromEntries(
      ids.map((id) => [id, state.categories[id] ?? state.overall]),
    );
    set({
      categoryIds: ids,
      categories,
      overall: categoryMean(categories, ids) ?? state.overall,
    });
  },

  setSimulatorOpen: (open) => {
    if (get().simulatorOpen !== open) set({ simulatorOpen: open });
  },

  setPeek: (peek) => {
    const current = get().peek;
    if (
      current === peek ||
      (current &&
        peek &&
        current.sectionId === peek.sectionId &&
        current.version === peek.version)
    ) {
      return;
    }
    set({ peek });
  },

  setPersonalizeSectionId: (sectionId) => {
    if (get().personalizeSectionId !== sectionId) {
      set({ personalizeSectionId: sectionId });
    }
  },

  reset: () => set(INITIAL_STATE),
}));

// ─── Selectors ──────────────────────────────────────────────────────────────

/** The tier the simulated overall score falls into (the selected chip). */
export function selectPreviewTier(
  state: Pick<ResultPreviewState, "overall">,
  tiers: readonly ScoreTier[],
): ScoreTier | null {
  return resolveScoreTier(state.overall, tiers);
}

/** The resolver's input for the current preview. */
export function selectPersonalizationContext(
  state: Pick<ResultPreviewState, "overall" | "categories" | "peek">,
  tiers: readonly ScoreTier[],
): PersonalizationContext {
  return {
    scores: { overall: state.overall, categories: state.categories },
    tiers,
    peek: state.peek,
  };
}

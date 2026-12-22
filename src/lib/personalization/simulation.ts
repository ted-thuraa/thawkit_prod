// path: src/lib/personalization/simulation.ts

import type { ScoreResult } from "@/lib/scoring/compute-scores";
import type { ScoreTier } from "@/lib/scoring/score-tier-defaults";
import type { PersonalizationScores } from "./resolve";

/**
 * Score math for the editor's "viewing as" bar and score simulator, plus the
 * adapter that feeds real results into the same resolver. Reverse-engineered
 * from the reference simulator (2026-12-22) and checked against every frame
 * Ted captured. All scores are whole percentages.
 *
 * LINKED (dragging the overall score, picking a tier, "Relink to overall").
 * The categories follow the overall score with a fixed spread, so a preview
 * shows mixed category outcomes rather than identical ones. For four
 * categories the spread is +30, −10, +10, −30 (in category order). Each
 * category is clamped to 0–100, and whatever clamping removes or adds is
 * spread evenly over the categories that can still move, so the categories'
 * mean always equals the overall score exactly. Units that don't divide
 * evenly go to the lowest categories first.
 *   overall 20 → 47, 6, 27, 0       overall 80 → 100, 73, 93, 54
 *
 * UNLINKED (dragging one category). Only that category moves; the overall
 * score becomes the categories' plain mean, rounded half up.
 *   10, 0, 0, 0 → 3       25, 50, 75, 100 → 63
 *
 * PRESETS. A tier's preset is the rounded midpoint of its range
 * (Low 0–39 → 20, Medium 40–79 → 60, High 80–100 → 90).
 */

const MIN = 0;
const MAX = 100;
/** The largest offset in a linked spread: the outermost categories sit ±30 from the overall. */
export const LINKED_SPREAD = 30;

const clampPercent = (value: number) => Math.min(MAX, Math.max(MIN, value));

/** A whole percentage within 0–100 (non-finite → 0). */
export function toWholePercent(value: number): number {
  return Number.isFinite(value) ? clampPercent(Math.round(value)) : MIN;
}

/** The preset percentage for a tier: the rounded midpoint of its range. */
export function tierPresetPercent(tier: Pick<ScoreTier, "from" | "to">): number {
  return toWholePercent((tier.from + tier.to) / 2);
}

/**
 * Each category's offset from the overall score when linked, in category
 * order. Symmetric pairs from the outside in (first ↔ last, second ↔
 * second-to-last …) get opposite signs, alternating which side is high, with
 * sizes stepping evenly from ±LINKED_SPREAD to the centre; an odd middle
 * category sits on the overall score. The offsets always sum to 0.
 *   1 → [0]   2 → [+30, −30]   3 → [+30, 0, −30]   4 → [+30, −10, +10, −30]
 */
export function linkedCategoryOffsets(count: number): number[] {
  const offsets = new Array<number>(Math.max(0, count)).fill(0);
  if (count < 2) return offsets;
  for (let i = 0, j = count - 1; i < j; i++, j--) {
    const size = Math.round((LINKED_SPREAD * (j - i)) / (count - 1));
    const offset = i % 2 === 0 ? size : -size;
    offsets[i] = offset;
    offsets[j] = -offset;
  }
  return offsets;
}

/**
 * Linked category scores for `overall`: the spread, clamped, then rebalanced
 * so the categories' sum is exactly `overall × count`.
 */
export function linkedCategoryScores(overall: number, count: number): number[] {
  const target = toWholePercent(overall);
  const scores = linkedCategoryOffsets(count).map((offset) =>
    clampPercent(target + offset),
  );
  const goal = target * scores.length;

  // Each pass moves every category that can still move by the same amount;
  // clamping can leave a remainder for the next pass. Every pass gets closer,
  // so this ends within `count + 1` passes; the cap is only a safeguard.
  for (let pass = 0; pass <= scores.length + 1; pass++) {
    let diff = goal - scores.reduce((sum, s) => sum + s, 0);
    if (diff === 0) break;

    const step = Math.sign(diff);
    const movable: number[] = [];
    scores.forEach((s, i) => {
      if (step > 0 ? s < MAX : s > MIN) movable.push(i);
    });
    if (movable.length === 0) break;

    const share = Math.trunc(diff / movable.length);
    for (const i of movable) scores[i] = clampPercent(scores[i] + share);
    diff = goal - scores.reduce((sum, s) => sum + s, 0);

    // Whatever didn't divide evenly, one unit at a time, lowest first.
    const lowestFirst = [...movable].sort((a, b) => scores[a] - scores[b] || a - b);
    for (const i of lowestFirst) {
      if (diff === 0 || Math.sign(diff) !== step) break;
      const next = scores[i] + step;
      if (next < MIN || next > MAX) continue;
      scores[i] = next;
      diff -= step;
    }
  }
  return scores;
}

/** The plain mean of category scores, as a whole percentage (half up); null without any. */
export function meanPercent(scores: readonly number[]): number | null {
  if (scores.length === 0) return null;
  return toWholePercent(scores.reduce((sum, s) => sum + s, 0) / scores.length);
}

/** Real results → the resolver's input (the public renderer's path). */
export function scoresFromResult(result: ScoreResult): PersonalizationScores {
  return {
    overall: result.overall.percent,
    categories: Object.fromEntries(
      result.categories.map((c) => [c.categoryId, c.percent]),
    ),
  };
}

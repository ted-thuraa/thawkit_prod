import { describe, expect, it } from "vitest";
import {
  linkedCategoryOffsets,
  linkedCategoryScores,
  meanPercent,
  scoresFromResult,
  tierPresetPercent,
  toWholePercent,
} from "@/lib/personalization";
import { computeScores, type ScoringCategory } from "@/lib/scoring";
import type { QuizQuestion } from "@/lib/quiz";
import { CAT_A, CAT_B, TIERS } from "./fixtures";

/**
 * Every expectation below is a frame from Ted's capture of the reference
 * simulator (2026-12-22, `scoresimulator flow.png`), four categories in
 * order: About you, Your current challenges, Your goals, Personalisation.
 */

describe("linked: dragging the overall score 0 → 100%", () => {
  it.each([
    [0, [0, 0, 0, 0]],
    [10, [30, 0, 10, 0]],
    [20, [47, 6, 27, 0]],
    [30, [60, 20, 40, 0]],
    [40, [70, 30, 50, 10]],
    [50, [80, 40, 60, 20]],
    [60, [90, 50, 70, 30]],
    [70, [100, 60, 80, 40]],
    [80, [100, 73, 93, 54]],
    [90, [100, 90, 100, 70]],
    [100, [100, 100, 100, 100]],
  ])("overall %i%% → %j", (overall, categories) => {
    expect(linkedCategoryScores(overall, 4)).toEqual(categories);
  });

  it("keeps the categories' mean exactly on the overall score, for any count", () => {
    for (let count = 1; count <= 10; count++) {
      for (let overall = 0; overall <= 100; overall++) {
        const scores = linkedCategoryScores(overall, count);
        expect(scores).toHaveLength(count);
        expect(scores.every((s) => Number.isInteger(s) && s >= 0 && s <= 100)).toBe(true);
        expect(scores.reduce((a, b) => a + b, 0)).toBe(overall * count);
      }
    }
  });

  it("spreads categories symmetrically around the overall score", () => {
    expect(linkedCategoryOffsets(0)).toEqual([]);
    expect(linkedCategoryOffsets(1)).toEqual([0]);
    expect(linkedCategoryOffsets(2)).toEqual([30, -30]);
    expect(linkedCategoryOffsets(3)).toEqual([30, 0, -30]);
    expect(linkedCategoryOffsets(4)).toEqual([30, -10, 10, -30]);
    expect(linkedCategoryOffsets(5)).toEqual([30, -15, 0, 15, -30]);
    for (let count = 1; count <= 12; count++) {
      expect(linkedCategoryOffsets(count).reduce((a, b) => a + b, 0)).toBe(0);
    }
  });
});

describe("unlinked: the overall score is the categories' mean, half up", () => {
  it.each([
    [[10, 0, 0, 0], 3],
    [[20, 0, 0, 0], 5],
    [[30, 0, 0, 0], 8],
    [[40, 0, 0, 0], 10],
    [[50, 0, 0, 0], 13],
    [[60, 0, 0, 0], 15],
    [[70, 0, 0, 0], 18],
    [[80, 0, 0, 0], 20],
    [[90, 0, 0, 0], 23],
    [[100, 0, 0, 0], 25],
    [[25, 50, 75, 100], 63],
  ])("%j → %i%%", (categories, overall) => {
    expect(meanPercent(categories)).toBe(overall);
  });

  it("is null without categories", () => {
    expect(meanPercent([])).toBeNull();
  });
});

describe("tier presets", () => {
  it("uses the rounded midpoint of each tier's range", () => {
    expect(TIERS.map(tierPresetPercent)).toEqual([20, 60, 90]);
    expect(tierPresetPercent({ from: 0, to: 24 })).toBe(12);
  });

  it("the Low preset gives the spec's example (20%: 47, 6, 27, 0)", () => {
    expect(linkedCategoryScores(tierPresetPercent(TIERS[0]), 4)).toEqual([47, 6, 27, 0]);
  });

  it("whole percentages are clamped and rounded half up", () => {
    expect(toWholePercent(62.5)).toBe(63);
    expect(toWholePercent(-4)).toBe(0);
    expect(toWholePercent(140)).toBe(100);
    expect(toWholePercent(Number.NaN)).toBe(0);
  });
});

describe("scoresFromResult", () => {
  it("maps engine results onto resolver scores", () => {
    const question: QuizQuestion = {
      id: "q1",
      collectionId: "c",
      order: 0,
      title: "q1",
      description: null,
      showDescription: false,
      required: true,
      media: null,
      scored: true,
      categoryIds: [CAT_A],
      type: "single_choice",
      allowMultiple: false,
      options: [
        { id: "opt_lo", title: "lo", description: null, score: 1, categoryPoints: {}, icon: null, image: null },
        { id: "opt_hi", title: "hi", description: null, score: 4, categoryPoints: {}, icon: null, image: null },
      ],
    };
    const categories: ScoringCategory[] = [
      { id: CAT_A, name: "A", excluded: false },
      { id: CAT_B, name: "B", excluded: false },
    ];
    const result = computeScores({
      questions: [question],
      answers: { q1: { type: "single_choice", optionId: "opt_lo" } },
      tiers: TIERS,
      categories,
    });
    expect(scoresFromResult(result)).toEqual({
      overall: 25,
      categories: { [CAT_A]: 25, [CAT_B]: null },
    });
  });
});

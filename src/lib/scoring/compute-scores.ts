// path: src/lib/scoring/compute-scores.ts

import type { QuizAnswer, QuizAnswers } from "@/lib/quiz/answers";
import type { QuizOption, QuizQuestion } from "@/lib/quiz/types";
import type { ScoreTier } from "./score-tier-defaults";
import { resolveScoreTier } from "./score-tiers";

/**
 * The scoring engine (product overview Part 2): selected answers → points →
 * overall and category totals → percentages → tiers → highest / lowest
 * category. Pure and isomorphic: the editor's scoring check, the future
 * public renderer and the submission write path all call this one function,
 * so a respondent always gets the score the creator previewed.
 *
 * RULES (confirmed 2026-12-16)
 *  - Only "scored" questions count: choice and sliding-scale questions with
 *    "Scoring enabled". Text and numeric questions never count.
 *  - Points per type (§9): single choice = the picked option's points;
 *    multiple choice = the sum over picked options; sliding scale = the value.
 *  - Max per question = the most points it can add, never below 0: single
 *    choice = the best option; multiple choice = the sum of positive options;
 *    sliding scale = the top of the scale.
 *  - Overall: each option's `score`, counted ONCE however many categories the
 *    question is tagged with.
 *  - Categories: in each tagged category an option gives its per-category
 *    override, else its `score`. Sliding scales give their value in each.
 *  - Denominator = shown questions. A question skipped by logic (absent from
 *    `shownQuestionIds`) adds nothing to earned or max. A shown question left
 *    unanswered keeps its max and earns 0.
 *  - Excluded categories produce no result and are never highest / lowest. A
 *    question whose known categories are ALL excluded is left out of the
 *    overall score too. Category ids that are no longer known (deleted
 *    categories) are ignored.
 *  - Percent = earned ÷ max × 100, clamped to 0–100; null when max is 0
 *    (nothing to score). Tiers use lower bounds (`resolveScoreTier`).
 *  - Highest / lowest category: by percent, then by earned points, then by
 *    category order. Categories without a percent are skipped.
 */

/** A category the respondent can score in (one item of the quiz's categories collection). */
export interface ScoringCategory {
  /** Category item id. */
  id: string;
  name: string;
  /** "Exclude from scoring": no result, no influence on the overall score. */
  excluded: boolean;
}

export interface ComputeScoresInput {
  questions: readonly QuizQuestion[];
  answers: Readonly<QuizAnswers>;
  tiers: readonly ScoreTier[];
  /** In display order (the order breaks ties). */
  categories: readonly ScoringCategory[];
  /**
   * Questions the respondent was shown. Omit (or null) when every question
   * was shown, which is the case until Logic Jumps exist.
   */
  shownQuestionIds?: Iterable<string> | null;
}

export interface ScoreSummary {
  earned: number;
  max: number;
  /** 0–100, or null when `max` is 0. */
  percent: number | null;
  /** The tier `percent` falls into, or null when `percent` is null. */
  tierId: string | null;
}

export interface CategoryScore extends ScoreSummary {
  categoryId: string;
  name: string;
}

export interface QuestionCategoryPoints {
  categoryId: string;
  earned: number;
  max: number;
}

export interface QuestionScore {
  questionId: string;
  /** A usable answer was given (an unknown option or a wrong shape is not). */
  answered: boolean;
  /** Overall points. */
  earned: number;
  max: number;
  /** False when every category the question is tagged with is excluded. */
  countsInOverall: boolean;
  /** Per non-excluded tagged category, in category order. */
  categories: QuestionCategoryPoints[];
}

export interface ScoreResult {
  overall: ScoreSummary;
  /** Every non-excluded category, in category order (also ones without questions). */
  categories: CategoryScore[];
  highestCategoryId: string | null;
  lowestCategoryId: string | null;
  /** Scored questions the respondent was shown, in question order. */
  questions: QuestionScore[];
}

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Removes binary floating-point noise (0.1 + 0.2) without changing real values. */
function tidy(n: number): number {
  return Math.round(n * 1e9) / 1e9;
}

function percentOf(earned: number, max: number): number | null {
  if (!(max > 0)) return null;
  // `earned * 100 / max` (not `earned / max * 100`): 57 * 100 / 100 is exactly
  // 57, whereas 0.57 * 100 is 56.99999999999999 and would miss a 57% tier.
  return Math.min(100, Math.max(0, tidy((earned * 100) / max)));
}

function summarize(
  earned: number,
  max: number,
  tiers: readonly ScoreTier[],
): ScoreSummary {
  const e = tidy(earned);
  const m = tidy(max);
  const percent = percentOf(e, m);
  return {
    earned: e,
    max: m,
    percent,
    tierId: percent === null ? null : (resolveScoreTier(percent, tiers)?.id ?? null),
  };
}

type ChoiceQuestion = Extract<QuizQuestion, { options: QuizOption[] }>;
type ScaleQuestion = Extract<QuizQuestion, { type: "sliding_scale" }>;

/**
 * The options the answer picked, or null when there is no usable answer.
 * Unknown option ids and duplicates are ignored; the answers should already
 * have passed `validateQuizAnswers`, but scoring never trusts that.
 */
function pickedOptions(
  question: ChoiceQuestion,
  answer: QuizAnswer | undefined,
): QuizOption[] | null {
  if (!answer || answer.type !== question.type) return null;
  const byId = new Map(question.options.map((o) => [o.id, o]));
  if (answer.type === "single_choice") {
    const option = byId.get(answer.optionId);
    return option ? [option] : null;
  }
  if (answer.type === "multiple_choice" && Array.isArray(answer.optionIds)) {
    const picked = [...new Set(answer.optionIds)]
      .map((id) => byId.get(id))
      .filter((o): o is QuizOption => o !== undefined);
    return picked.length > 0 ? picked : null;
  }
  return null;
}

function scaleValue(
  question: ScaleQuestion,
  answer: QuizAnswer | undefined,
): number | null {
  if (!answer || answer.type !== "sliding_scale") return null;
  if (typeof answer.value !== "number" || !Number.isFinite(answer.value)) return null;
  return Math.min(question.max, Math.max(question.min, answer.value));
}

/** Earned / max for one question, with `points` giving an option's points. */
function choicePoints(
  question: ChoiceQuestion,
  picked: QuizOption[] | null,
  points: (option: QuizOption) => number,
): { earned: number; max: number } {
  const values = question.options.map(points);
  const max =
    question.type === "single_choice"
      ? Math.max(0, ...values)
      : values.reduce((sum, v) => (v > 0 ? sum + v : sum), 0);
  const earned = picked ? picked.reduce((sum, o) => sum + points(o), 0) : 0;
  return { earned, max };
}

function categoryPointsOf(option: QuizOption, categoryId: string): number {
  const override = option.categoryPoints[categoryId];
  return typeof override === "number" && Number.isFinite(override)
    ? override
    : option.score;
}

function pickExtreme(
  scores: readonly CategoryScore[],
  direction: "highest" | "lowest",
): string | null {
  const sign = direction === "highest" ? 1 : -1;
  let best: CategoryScore | null = null;
  for (const s of scores) {
    if (s.percent === null) continue;
    if (
      !best ||
      sign * (s.percent - (best.percent as number)) > 0 ||
      (s.percent === best.percent && sign * (s.earned - best.earned) > 0)
    ) {
      best = s;
    }
  }
  return best?.categoryId ?? null;
}

// ─── Engine ─────────────────────────────────────────────────────────────────

export function computeScores(input: ComputeScoresInput): ScoreResult {
  const { answers, tiers, categories } = input;
  const shown = input.shownQuestionIds ? new Set(input.shownQuestionIds) : null;

  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const categoryOrder = new Map(categories.map((c, i) => [c.id, i]));
  const totals = new Map<string, { earned: number; max: number }>();
  for (const c of categories) {
    if (!c.excluded && !totals.has(c.id)) totals.set(c.id, { earned: 0, max: 0 });
  }

  let overallEarned = 0;
  let overallMax = 0;
  const questionScores: QuestionScore[] = [];
  const seen = new Set<string>();

  for (const question of input.questions) {
    // The same question can sit on several quiz layers; it scores once.
    if (seen.has(question.id)) continue;
    seen.add(question.id);
    if (!question.scored) continue;
    if (question.type === "text" || question.type === "numeric") continue;
    if (shown && !shown.has(question.id)) continue;

    const answer = answers[question.id];
    const knownCategoryIds = [...new Set(question.categoryIds)]
      .filter((id) => categoryById.has(id))
      .sort((a, b) => (categoryOrder.get(a) ?? 0) - (categoryOrder.get(b) ?? 0));
    const activeCategoryIds = knownCategoryIds.filter(
      (id) => !categoryById.get(id)?.excluded,
    );
    const countsInOverall =
      knownCategoryIds.length === 0 || activeCategoryIds.length > 0;

    let answered: boolean;
    let overall: { earned: number; max: number };
    let perCategory: QuestionCategoryPoints[];

    if (question.type === "sliding_scale") {
      const value = scaleValue(question, answer);
      answered = value !== null;
      overall = { earned: value ?? 0, max: Math.max(0, question.max) };
      perCategory = activeCategoryIds.map((categoryId) => ({
        categoryId,
        ...overall,
      }));
    } else {
      const picked = pickedOptions(question, answer);
      answered = picked !== null;
      overall = choicePoints(question, picked, (o) => o.score);
      perCategory = activeCategoryIds.map((categoryId) => ({
        categoryId,
        ...choicePoints(question, picked, (o) => categoryPointsOf(o, categoryId)),
      }));
    }

    if (countsInOverall) {
      overallEarned += overall.earned;
      overallMax += overall.max;
    }
    for (const p of perCategory) {
      const total = totals.get(p.categoryId);
      if (total) {
        total.earned += p.earned;
        total.max += p.max;
      }
    }

    questionScores.push({
      questionId: question.id,
      answered,
      earned: tidy(overall.earned),
      max: tidy(overall.max),
      countsInOverall,
      categories: perCategory.map((p) => ({
        categoryId: p.categoryId,
        earned: tidy(p.earned),
        max: tidy(p.max),
      })),
    });
  }

  const categoryScores: CategoryScore[] = [];
  for (const c of categories) {
    const total = totals.get(c.id);
    if (!total) continue;
    totals.delete(c.id); // a duplicated category id is reported once
    categoryScores.push({
      categoryId: c.id,
      name: c.name,
      ...summarize(total.earned, total.max, tiers),
    });
  }

  return {
    overall: summarize(overallEarned, overallMax, tiers),
    categories: categoryScores,
    highestCategoryId: pickExtreme(categoryScores, "highest"),
    lowestCategoryId: pickExtreme(categoryScores, "lowest"),
    questions: questionScores,
  };
}

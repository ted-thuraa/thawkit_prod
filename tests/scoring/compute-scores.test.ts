import { describe, expect, it } from "vitest";
import {
  computeScores,
  createDefaultScoreTiers,
  resolveScoringCategories,
  type ScoringCategory,
} from "@/lib/scoring";
import type { QuizAnswers, QuizOption, QuizQuestion } from "@/lib/quiz";

// ─── Builders ────────────────────────────────────────────────────────────────

const TIERS = createDefaultScoreTiers(); // Low 0–39, Medium 40–79, High 80–100

const cat = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const base = (id: string, categoryIds: string[] = []) => ({
  id,
  collectionId: "c",
  order: 0,
  title: id,
  description: null,
  showDescription: false,
  required: true,
  media: null,
  scored: true,
  categoryIds,
});

const opt = (
  id: string,
  score: number,
  categoryPoints: Record<string, number> = {},
): QuizOption => ({
  id,
  title: id,
  description: null,
  score,
  categoryPoints,
  icon: null,
  image: null,
});

function single(
  id: string,
  scores: number[],
  categoryIds: string[] = [],
): QuizQuestion {
  return {
    ...base(id, categoryIds),
    type: "single_choice",
    allowMultiple: false,
    options: scores.map((s, i) => opt(`opt_${id}_${i}`, s)),
  };
}

function multi(id: string, options: QuizOption[], categoryIds: string[] = []): QuizQuestion {
  return { ...base(id, categoryIds), type: "multiple_choice", allowMultiple: true, options };
}

function scale(id: string, min: number, max: number, categoryIds: string[] = []): QuizQuestion {
  return {
    ...base(id, categoryIds),
    type: "sliding_scale",
    min,
    max,
    start: min,
    labels: { left: null, center: null, right: null },
    tooltip: { show: false, format: "actual" },
  };
}

/** Answer single-choice question `id` with its option at `index`. */
const pick = (id: string, index: number) => ({
  [id]: { type: "single_choice" as const, optionId: `opt_${id}_${index}` },
});

const category = (n: number, name: string, excluded = false): ScoringCategory => ({
  id: cat(n),
  name,
  excluded,
});

const tierLabel = (tierId: string | null) =>
  TIERS.find((t) => t.id === tierId)?.label ?? null;

// ─── Product overview examples ──────────────────────────────────────────────

describe("computeScores — product overview examples", () => {
  it("§11: five questions, 12 of 20 = 60%, Medium", () => {
    const questions = [
      single("q1", [0, 1, 2, 3]),
      single("q2", [0, 1, 2, 3]),
      single("q3", [0, 1, 2, 3, 4]),
      single("q4", [0, 1, 2, 3, 4, 5]),
      single("q5", [0, 1, 2, 3, 4, 5]),
    ];
    const answers: QuizAnswers = {
      ...pick("q1", 2),
      ...pick("q2", 3),
      ...pick("q3", 2),
      ...pick("q4", 4),
      ...pick("q5", 1),
    };
    const r = computeScores({ questions, answers, tiers: TIERS, categories: [] });
    expect(r.overall).toEqual({ earned: 12, max: 20, percent: 60, tierId: "tier_medium" });
    expect(r.categories).toEqual([]);
    expect(r.highestCategoryId).toBeNull();
  });

  it("§15: Marketing Readiness — 55.6% Medium; Strategy Medium, Execution Low, Measurement Medium", () => {
    const strategy = category(1, "Strategy");
    const execution = category(2, "Execution");
    const measurement = category(3, "Measurement");
    // Answers No / Partly / Yes = 0 / 1 / 3 ; Never / Sometimes / Usually / Always = 0 / 1 / 2 / 3
    const questions = [
      single("plan", [0, 1, 3], [strategy.id]),
      single("offer", [0, 1, 3], [strategy.id]),
      single("consistent", [0, 1, 2, 3], [execution.id]),
      single("followup", [0, 1, 3], [execution.id]),
      single("conversion", [0, 1, 3], [measurement.id]),
      single("review", [0, 1, 2, 3], [measurement.id]),
    ];
    const answers: QuizAnswers = {
      ...pick("plan", 1), // Partly = 1
      ...pick("offer", 2), // Yes = 3
      ...pick("consistent", 2), // Usually = 2
      ...pick("followup", 0), // No = 0
      ...pick("conversion", 2), // Yes = 3
      ...pick("review", 1), // Sometimes = 1
    };
    const r = computeScores({
      questions,
      answers,
      tiers: TIERS,
      categories: [strategy, execution, measurement],
    });

    expect(r.overall.earned).toBe(10);
    expect(r.overall.max).toBe(18);
    expect(r.overall.percent).toBeCloseTo(55.556, 2);
    expect(tierLabel(r.overall.tierId)).toBe("Medium");

    const byName = Object.fromEntries(r.categories.map((c) => [c.name, c]));
    expect(byName.Strategy).toMatchObject({ earned: 4, max: 6 });
    expect(byName.Strategy.percent).toBeCloseTo(66.667, 2);
    expect(tierLabel(byName.Strategy.tierId)).toBe("Medium");
    expect(byName.Execution).toMatchObject({ earned: 2, max: 6 });
    expect(tierLabel(byName.Execution.tierId)).toBe("Low");
    expect(tierLabel(byName.Measurement.tierId)).toBe("Medium");

    expect(r.lowestCategoryId).toBe(execution.id);
    // Strategy and Measurement tie on 66.7% and 4 points: category order wins.
    expect(r.highestCategoryId).toBe(strategy.id);
  });

  it("§13: personality quiz via per-category overrides — Builder wins", () => {
    const strategist = category(1, "Strategist");
    const builder = category(2, "Builder");
    const connector = category(3, "Connector");
    const operator = category(4, "Operator");
    const all = [strategist.id, builder.id, connector.id, operator.id];
    // Each option gives 3 points to one type and 0 to the rest; overall score 0.
    const typeOption = (id: string, typeId: string) =>
      opt(id, 0, Object.fromEntries(all.map((c) => [c, c === typeId ? 3 : 0])));
    const question = (id: string): QuizQuestion => ({
      ...base(id, all),
      type: "single_choice",
      allowMultiple: false,
      options: all.map((typeId, i) => typeOption(`opt_${id}_${i}`, typeId)),
    });
    const questions = ["a", "b", "c", "d", "e"].map(question);
    // Picks: Builder ×3, Strategist ×1, Operator ×1
    const answers: QuizAnswers = {
      ...pick("a", 1),
      ...pick("b", 1),
      ...pick("c", 0),
      ...pick("d", 1),
      ...pick("e", 3),
    };
    const r = computeScores({
      questions,
      answers,
      tiers: TIERS,
      categories: [strategist, builder, connector, operator],
    });
    const earned = Object.fromEntries(r.categories.map((c) => [c.name, c.earned]));
    expect(earned).toEqual({ Strategist: 3, Builder: 9, Connector: 0, Operator: 3 });
    expect(r.highestCategoryId).toBe(builder.id);
    expect(r.lowestCategoryId).toBe(connector.id);
    // Overall score is 0 / 0: nothing to score overall.
    expect(r.overall).toEqual({ earned: 0, max: 0, percent: null, tierId: null });
  });
});

// ─── Tiers ──────────────────────────────────────────────────────────────────

describe("computeScores — tier boundaries", () => {
  // One 0–100 slider makes the value the percentage.
  const slider = scale("s", 0, 100);
  const at = (value: number) =>
    computeScores({
      questions: [slider],
      answers: { s: { type: "sliding_scale", value } },
      tiers: TIERS,
      categories: [],
    }).overall;

  it.each([
    [0, "Low"],
    [39, "Low"],
    [40, "Medium"],
    [79, "Medium"],
    [80, "High"],
    [100, "High"],
  ])("%i%% → %s", (value, label) => {
    expect(at(value).percent).toBe(value);
    expect(tierLabel(at(value).tierId)).toBe(label);
  });

  it("39.5% stays in the 0–39 tier (lower bounds)", () => {
    const r = computeScores({
      questions: [single("q", [0, 79]), single("r", [0, 121])],
      answers: { ...pick("q", 1) }, // 79 / 200 = 39.5%
      tiers: TIERS,
      categories: [],
    });
    expect(r.overall.percent).toBe(39.5);
    expect(tierLabel(r.overall.tierId)).toBe("Low");
  });

  it("57 of 100 is exactly 57% (no floating-point miss)", () => {
    const r = computeScores({
      questions: [single("q", [0, 57, 100])],
      answers: pick("q", 1),
      tiers: [
        { id: "tier_a", label: "A", color: "#000000", from: 0, to: 56 },
        { id: "tier_b", label: "B", color: "#000000", from: 57, to: 100 },
      ],
      categories: [],
    });
    expect(r.overall.percent).toBe(57);
    expect(r.overall.tierId).toBe("tier_b");
  });
});

// ─── Question types and edge cases ──────────────────────────────────────────

describe("computeScores — question types", () => {
  it("§9.2 multiple choice adds every picked option; max = sum of positive options", () => {
    const q = multi("tools", [opt("opt_crm", 2), opt("opt_email", 2), opt("opt_analytics", 1), opt("opt_scoring", 3)]);
    const r = computeScores({
      questions: [q],
      answers: { tools: { type: "multiple_choice", optionIds: ["opt_crm", "opt_analytics", "opt_scoring"] } },
      tiers: TIERS,
      categories: [],
    });
    expect(r.overall).toMatchObject({ earned: 6, max: 8, percent: 75 });
  });

  it("multiple-choice inflation: a wide checkbox question outweighs a single choice", () => {
    const wide = multi("wide", [1, 2, 3, 4, 5, 6].map((n) => opt(`opt_w${n}`, 3)));
    const narrow = single("narrow", [0, 3]);
    const r = computeScores({
      questions: [wide, narrow],
      answers: {
        wide: { type: "multiple_choice", optionIds: [1, 2, 3, 4, 5, 6].map((n) => `opt_w${n}`) },
        ...pick("narrow", 0),
      },
      tiers: TIERS,
      categories: [],
    });
    expect(r.overall).toMatchObject({ earned: 18, max: 21 });
    expect(r.questions.find((q) => q.questionId === "wide")?.max).toBe(18);
  });

  it("§9.3 sliding scale: the value is the score, the top of the scale the max", () => {
    const r = computeScores({
      questions: [scale("conf", 1, 10)],
      answers: { conf: { type: "sliding_scale", value: 7 } },
      tiers: TIERS,
      categories: [],
    });
    expect(r.overall).toMatchObject({ earned: 7, max: 10, percent: 70 });
  });

  it("text, numeric and unscored questions never count", () => {
    const text: QuizQuestion = { ...base("t"), scored: false, type: "text", inputType: "single_line", characterLimit: 100 };
    const numeric: QuizQuestion = { ...base("n"), scored: false, type: "numeric", min: null, max: null, allowDecimals: false };
    const unscored = { ...single("u", [0, 10]), scored: false };
    const r = computeScores({
      questions: [text, numeric, unscored, single("q", [0, 2])],
      answers: {
        t: { type: "text", value: "hi" },
        n: { type: "numeric", value: 9 },
        ...pick("u", 1),
        ...pick("q", 1),
      },
      tiers: TIERS,
      categories: [],
    });
    expect(r.overall).toMatchObject({ earned: 2, max: 2, percent: 100 });
    expect(r.questions.map((q) => q.questionId)).toEqual(["q"]);
  });

  it("§10 negative points reduce the total; the percentage is clamped at 0", () => {
    const q = single("lose", [2, 1, 0, -1]);
    const low = computeScores({ questions: [q], answers: pick("lose", 3), tiers: TIERS, categories: [] });
    expect(low.overall).toMatchObject({ earned: -1, max: 2, percent: 0, tierId: "tier_low" });
    const high = computeScores({ questions: [q], answers: pick("lose", 0), tiers: TIERS, categories: [] });
    expect(high.overall).toMatchObject({ earned: 2, max: 2, percent: 100 });
  });

  it("a question whose best answer is negative adds no headroom (max 0)", () => {
    const r = computeScores({
      questions: [single("bad", [-2, -1]), single("ok", [0, 4])],
      answers: { ...pick("bad", 1), ...pick("ok", 1) },
      tiers: TIERS,
      categories: [],
    });
    expect(r.overall).toMatchObject({ earned: 3, max: 4, percent: 75 });
  });

  it("unusable answers (unknown option, wrong type) score 0 but keep the max", () => {
    const r = computeScores({
      questions: [single("a", [0, 3]), single("b", [0, 3])],
      answers: {
        a: { type: "single_choice", optionId: "opt_nope" },
        b: { type: "sliding_scale", value: 3 },
      },
      tiers: TIERS,
      categories: [],
    });
    expect(r.overall).toMatchObject({ earned: 0, max: 6 });
    expect(r.questions.every((q) => !q.answered)).toBe(true);
  });

  it("a question listed twice (two quiz layers) scores once", () => {
    const q = single("q", [0, 3]);
    const r = computeScores({ questions: [q, q], answers: pick("q", 1), tiers: TIERS, categories: [] });
    expect(r.overall).toMatchObject({ earned: 3, max: 3 });
  });
});

// ─── Denominator ────────────────────────────────────────────────────────────

describe("computeScores — denominator = shown questions", () => {
  const questions = [single("a", [0, 4]), single("b", [0, 4]), single("c", [0, 4])];

  it("an optional question that was shown but left unanswered stays in and earns 0", () => {
    const r = computeScores({ questions, answers: pick("a", 1), tiers: TIERS, categories: [] });
    expect(r.overall).toMatchObject({ earned: 4, max: 12 });
  });

  it("a question skipped by logic adds nothing to earned or max", () => {
    const r = computeScores({
      questions,
      answers: { ...pick("a", 1), ...pick("c", 1) },
      tiers: TIERS,
      categories: [],
      shownQuestionIds: ["a", "c"],
    });
    expect(r.overall).toMatchObject({ earned: 8, max: 8, percent: 100 });
    expect(r.questions.map((q) => q.questionId)).toEqual(["a", "c"]);
  });

  it("an answer to a question that wasn't shown is ignored", () => {
    const r = computeScores({
      questions,
      answers: { ...pick("a", 1), ...pick("b", 1) },
      tiers: TIERS,
      categories: [],
      shownQuestionIds: ["a"],
    });
    expect(r.overall).toMatchObject({ earned: 4, max: 4 });
  });

  it("no scored questions at all: percent and tier are null", () => {
    const r = computeScores({ questions: [], answers: {}, tiers: TIERS, categories: [] });
    expect(r.overall).toEqual({ earned: 0, max: 0, percent: null, tierId: null });
  });
});

// ─── Categories ─────────────────────────────────────────────────────────────

describe("computeScores — categories", () => {
  const sales = category(1, "Sales");
  const ops = category(2, "Operations");
  const tech = category(3, "Technology");

  it("§12.2 a question tagged with several categories counts once overall and in each category", () => {
    const r = computeScores({
      questions: [single("crm", [0, 3], [sales.id, ops.id, tech.id])],
      answers: pick("crm", 1),
      tiers: TIERS,
      categories: [sales, ops, tech],
    });
    expect(r.overall).toMatchObject({ earned: 3, max: 3 });
    expect(r.categories.map((c) => [c.name, c.earned, c.max])).toEqual([
      ["Sales", 3, 3],
      ["Operations", 3, 3],
      ["Technology", 3, 3],
    ]);
  });

  it("per-category overrides change category points only, never the overall score", () => {
    const q: QuizQuestion = {
      ...base("q", [sales.id, ops.id]),
      type: "single_choice",
      allowMultiple: false,
      options: [opt("opt_a", 1, { [sales.id]: 5 }), opt("opt_b", 2, { [ops.id]: 0 })],
    };
    const r = computeScores({ questions: [q], answers: { q: { type: "single_choice", optionId: "opt_a" } }, tiers: TIERS, categories: [sales, ops] });
    expect(r.overall).toMatchObject({ earned: 1, max: 2 });
    // Sales: a=5, b=2 (score) → max 5; Operations: a=1 (score), b=0 → max 1.
    expect(r.categories.map((c) => [c.name, c.earned, c.max])).toEqual([
      ["Sales", 5, 5],
      ["Operations", 1, 1],
    ]);
  });

  it("overrides for categories the question isn't tagged with are ignored", () => {
    const q: QuizQuestion = {
      ...base("q", [sales.id]),
      type: "single_choice",
      allowMultiple: false,
      options: [opt("opt_a", 1, { [ops.id]: 9 }), opt("opt_b", 0)],
    };
    const r = computeScores({ questions: [q], answers: { q: { type: "single_choice", optionId: "opt_a" } }, tiers: TIERS, categories: [sales, ops] });
    expect(r.categories.find((c) => c.name === "Operations")).toMatchObject({ earned: 0, max: 0, percent: null });
  });

  it("§14 excluded categories: no result, and a question only in excluded categories leaves the overall score", () => {
    const segment = category(9, "Company size", true);
    const r = computeScores({
      questions: [single("size", [0, 5], [segment.id]), single("q", [0, 2], [sales.id]), single("mixed", [0, 4], [segment.id, sales.id])],
      answers: { ...pick("size", 1), ...pick("q", 1), ...pick("mixed", 1) },
      tiers: TIERS,
      categories: [sales, segment],
    });
    expect(r.categories.map((c) => c.name)).toEqual(["Sales"]);
    // `size` is out; `mixed` still counts (it has a non-excluded category).
    expect(r.overall).toMatchObject({ earned: 6, max: 6 });
    expect(r.questions.find((q) => q.questionId === "size")?.countsInOverall).toBe(false);
    expect(r.questions.find((q) => q.questionId === "mixed")?.categories.map((c) => c.categoryId)).toEqual([sales.id]);
  });

  it("an untagged question counts only in the overall score", () => {
    const r = computeScores({
      questions: [single("q", [0, 2])],
      answers: pick("q", 1),
      tiers: TIERS,
      categories: [sales],
    });
    expect(r.overall).toMatchObject({ earned: 2, max: 2 });
    expect(r.categories).toEqual([
      { categoryId: sales.id, name: "Sales", earned: 0, max: 0, percent: null, tierId: null },
    ]);
    expect(r.highestCategoryId).toBeNull();
    expect(r.lowestCategoryId).toBeNull();
  });

  it("ids of deleted categories are ignored", () => {
    const r = computeScores({
      questions: [single("q", [0, 2], [cat(77)])],
      answers: pick("q", 1),
      tiers: TIERS,
      categories: [sales],
    });
    expect(r.overall).toMatchObject({ earned: 2, max: 2 });
    expect(r.questions[0].categories).toEqual([]);
    expect(r.questions[0].countsInOverall).toBe(true);
  });

  it("§25 highest / lowest by percent, ties by points, then by category order", () => {
    const r = computeScores({
      questions: [
        single("s1", [0, 1, 2], [sales.id]), // Sales 2/2 = 100%
        single("o1", [0, 2, 4], [ops.id]), // Ops 4/4 = 100% with more points
        single("t1", [0, 4], [tech.id]), // Tech 0/4 = 0%
      ],
      answers: { ...pick("s1", 2), ...pick("o1", 2), ...pick("t1", 0) },
      tiers: TIERS,
      categories: [sales, ops, tech],
    });
    expect(r.highestCategoryId).toBe(ops.id);
    expect(r.lowestCategoryId).toBe(tech.id);
  });
});

// ─── Categories collection → ScoringCategory ────────────────────────────────

describe("resolveScoringCategories", () => {
  const fields = [
    { id: "f-name", key: "name", type: "text" },
    { id: "f-ex", key: "exclude_from_scoring", type: "boolean" },
  ];

  it("reads name and the exclude flag, in manual order", () => {
    expect(
      resolveScoringCategories(fields, [
        { id: cat(2), manual_order: 2, values: { "f-name": " Sales ", "f-ex": "false" } },
        { id: cat(1), manual_order: 1, values: { "f-name": "Size", "f-ex": "true" } },
        { id: cat(3), manual_order: 3, values: {} },
      ]),
    ).toEqual([
      { id: cat(1), name: "Size", excluded: true },
      { id: cat(2), name: "Sales", excluded: false },
      { id: cat(3), name: "Untitled category", excluded: false },
    ]);
  });

  it("a collection without the exclude field has no excluded categories", () => {
    const r = resolveScoringCategories([{ id: "f-name", key: "name", type: "text" }], [
      { id: cat(1), manual_order: 0, values: { "f-name": "A", "f-ex": "true" } },
    ]);
    expect(r[0].excluded).toBe(false);
  });
});

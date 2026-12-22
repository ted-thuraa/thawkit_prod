import { describe, expect, it } from "vitest";
import {
  buildFunnelScoringModel,
  collectFunnelScoringModel,
  collectQuizPlacements,
  type FunnelModelPage,
  type FunnelModelSources,
} from "@/lib/scoring";
import type { QuizItemInput } from "@/lib/quiz";
import type { Layer } from "@/types/funnel";
import { sampleFields, sampleSchema } from "../quiz/helpers";

const QUIZ_A = "quiz-a";
const QUIZ_B = "quiz-b";
const CATS = "cats";
const STRATEGY = "00000000-0000-4000-8000-000000000101";
const SALES = "00000000-0000-4000-8000-000000000102";
const INDUSTRY = "00000000-0000-4000-8000-000000000103";

const role = sampleSchema().fieldIdByRole;
const quizFields = sampleFields().map((f) =>
  f.key === "categories" ? { ...f, reference_collection_id: CATS } : f,
);

function question(
  collectionId: string,
  id: string,
  order: number,
  scores: [number, number],
  categoryIds: string[],
): QuizItemInput {
  return {
    id,
    collection_id: collectionId,
    manual_order: order,
    values: {
      [role.title!]: id,
      [role.questionType!]: "Single choice",
      [role.options!]: JSON.stringify([
        { id: "opt_aaa", title: "A", score: scores[0] },
        { id: "opt_bbb", title: "B", score: scores[1] },
      ]),
      [role.categories!]: JSON.stringify(categoryIds),
    },
  };
}

const categoryFields = [
  { id: "cat-name", key: "name", type: "text" },
  { id: "cat-ex", key: "exclude_from_scoring", type: "boolean" },
];
const category = (id: string, order: number, name: string, excluded = false): QuizItemInput => ({
  id,
  collection_id: CATS,
  manual_order: order,
  values: { "cat-name": name, ...(excluded ? { "cat-ex": "true" } : {}) },
});

const sources: FunnelModelSources = {
  fields: { [QUIZ_A]: quizFields, [QUIZ_B]: quizFields, [CATS]: categoryFields },
  items: {
    [QUIZ_A]: [
      question(QUIZ_A, "a2", 2, [1, 3], [SALES]),
      question(QUIZ_A, "a1", 1, [1, 3], [STRATEGY]),
    ],
    [QUIZ_B]: [
      question(QUIZ_B, "b1", 1, [0, 2], [INDUSTRY]),
      question(QUIZ_B, "b2", 2, [0, 5], [STRATEGY]),
    ],
    [CATS]: [
      category(INDUSTRY, 3, "Industry", true),
      category(SALES, 2, "Sales"),
      category(STRATEGY, 1, "Strategy"),
    ],
  },
};

const quiz = (id: string, collectionId: string, extra: Partial<NonNullable<Layer["settings"]>["quiz"]> = {}): Layer => ({
  id,
  name: "quiz",
  settings: { quiz: { collectionId, ...extra } },
});

const body = (...children: Layer[]): Layer[] => [
  { id: "body", name: "body", children: [{ id: "sec", name: "section", children }] },
];

const pages: FunnelModelPage[] = [
  // Deliberately out of order: the flow is sorted by `order`.
  {
    id: "result",
    pageType: "result_page",
    order: 2,
    layers: body(quiz("r-quiz", "quiz-on-result-page")),
  },
  {
    id: "questions",
    pageType: "normal_page",
    order: 1,
    layers: body(
      quiz("b-single", QUIZ_B, { mode: "single", itemId: "b2" }),
      quiz("a-again", QUIZ_A),
      { id: "hidden", name: "div", settings: { hidden: true }, children: [quiz("b-hidden", QUIZ_B)] },
    ),
  },
  { id: "landing", pageType: "landing_page", order: 0, layers: body(quiz("a-steps", QUIZ_A)) },
];

describe("collectFunnelScoringModel", () => {
  it("collects the questions respondents can see, in flow order", () => {
    const model = collectFunnelScoringModel(pages, sources);
    // a1, a2 from the landing page; b2 only (single mode); A again is
    // de-duplicated; the hidden quiz and the result page's quiz don't count.
    expect(model.questions.map((q) => q.id)).toEqual(["a1", "a2", "b2"]);
    expect(model.missingCollectionIds).toEqual([]);
  });

  it("merges the categories, keeping excluded ones flagged", () => {
    const model = collectFunnelScoringModel(pages, sources);
    expect(model.categories).toEqual([
      { id: STRATEGY, name: "Strategy", excluded: false },
      { id: SALES, name: "Sales", excluded: false },
      { id: INDUSTRY, name: "Industry", excluded: true },
    ]);
  });

  it("reports maximum points exactly as the engine scores them", () => {
    const model = collectFunnelScoringModel(pages, sources);
    // a1 3 + a2 3 + b2 5; b1 isn't on any visible layer.
    expect(model.maxPoints).toEqual({
      overall: 11,
      categories: { [STRATEGY]: 8, [SALES]: 3 },
    });
  });

  it("lists every collection it reads, and the ones that still need loading", () => {
    expect(collectFunnelScoringModel(pages, sources).collectionIds).toEqual([QUIZ_A, QUIZ_B, CATS]);

    const partial: FunnelModelSources = {
      fields: { [QUIZ_A]: quizFields, [QUIZ_B]: quizFields },
      items: { [QUIZ_A]: sources.items[QUIZ_A] },
    };
    const model = collectFunnelScoringModel(pages, partial);
    expect(model.missingCollectionIds).toEqual([QUIZ_B, CATS]);
    expect(model.collectionIds).toEqual([QUIZ_A, QUIZ_B, CATS]);
    expect(model.questions.map((q) => q.id)).toEqual(["a1", "a2"]);
    expect(model.categories).toEqual([]);
  });

  it("is empty for a funnel without quizzes", () => {
    const model = collectFunnelScoringModel(
      [{ id: "p", pageType: "landing_page", order: 0, layers: body() }],
      sources,
    );
    expect(model).toEqual({
      questions: [],
      categories: [],
      maxPoints: { overall: 0, categories: {} },
      collectionIds: [],
      missingCollectionIds: [],
    });
  });
});

describe("collectQuizPlacements", () => {
  it("lists visible quiz layers in flow order, as plain serializable data", () => {
    const placements = collectQuizPlacements(pages);
    expect(placements).toEqual([
      { collectionId: QUIZ_A, mode: "steps" },
      { collectionId: QUIZ_B, mode: "single", itemId: "b2" },
      { collectionId: QUIZ_A, mode: "steps" },
    ]);
    expect(JSON.parse(JSON.stringify(placements))).toEqual(placements);
  });

  it("builds the same model from placements as from pages", () => {
    expect(buildFunnelScoringModel(collectQuizPlacements(pages), sources)).toEqual(
      collectFunnelScoringModel(pages, sources),
    );
  });
});

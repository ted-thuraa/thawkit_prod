// The merge-tag catalog: the picker's tree and the sample value of every tag
// (scores follow the simulator; answers use the first option or slider start).

import { describe, expect, it } from "vitest";
import {
  buildMergeTagCatalog,
  buildSampleFunnelUrl,
  createMergeTagVariable,
  findMergeTagFolder,
  searchMergeTags,
  type MergeTagCatalogInput,
  type MergeTagEntry,
} from "@/lib/merge-tags/catalog";
import type { QuizQuestion } from "@/lib/quiz/types";
import type { ScoreTier } from "@/lib/scoring/score-tier-defaults";

const TIERS: ScoreTier[] = [
  { id: "tier_low", label: "Low", color: "#ef4444", from: 0, to: 39 },
  { id: "tier_mid", label: "Medium", color: "#f97316", from: 40, to: 79 },
  { id: "tier_high", label: "High", color: "#22c55e", from: 80, to: 100 },
];

const base = {
  collectionId: "quiz",
  description: null,
  showDescription: false,
  required: true,
  media: null,
  categoryIds: [],
};

const option = (id: string, title: string, score: number) => ({
  id,
  title,
  description: null,
  score,
  categoryPoints: {},
  icon: null,
  image: null,
});

const QUESTIONS: QuizQuestion[] = [
  {
    ...base,
    id: "q-choice",
    order: 0,
    title: "How mature is your sales process?",
    scored: true,
    type: "single_choice",
    allowMultiple: false,
    options: [option("o1", "Basic", 1), option("o2", "Advanced", 4)],
  },
  {
    ...base,
    id: "q-unscored",
    order: 1,
    title: "Which tools do you use?",
    scored: false,
    type: "multiple_choice",
    allowMultiple: true,
    options: [option("o3", "CRM", 2)],
  },
  {
    ...base,
    id: "q-slider",
    order: 2,
    title: "Rate your pipeline",
    scored: true,
    type: "sliding_scale",
    min: 1,
    max: 10,
    start: 5,
    labels: { left: null, center: null, right: null },
    tooltip: { show: false, format: "actual" },
  },
  {
    ...base,
    id: "q-text",
    order: 3,
    title: "   ",
    scored: false,
    type: "text",
    inputType: "single_line",
    characterLimit: 100,
  },
] as QuizQuestion[];

function input(overrides: Partial<MergeTagCatalogInput> = {}): MergeTagCatalogInput {
  return {
    questions: QUESTIONS,
    categories: [
      { id: "cat-a", name: "Marketing", excluded: false },
      { id: "cat-b", name: "Sales", excluded: false },
      { id: "cat-x", name: "Industry", excluded: true },
    ],
    maxPoints: { overall: 20, categories: { "cat-a": 6, "cat-b": 8 } },
    tiers: TIERS,
    scores: { overall: 63, categories: { "cat-a": 83, "cat-b": 44 } },
    funnelName: "Growth Scorecard",
    pages: [
      { id: "landing", name: "Home", slug: "home", pageType: "landing_page", order: 0 },
      { id: "r2", name: "Agency results", slug: "agency", pageType: "result_page", order: 3 },
      { id: "r1", name: "Results", slug: "results", pageType: "result_page", order: 2 },
    ],
    baseUrl: "https://growth-scorecard.thawkit.com",
    completedAt: new Date("2026-03-26T09:38:00Z"),
    timezone: "UTC",
    ...overrides,
  };
}

const names = (entries: readonly MergeTagEntry[]) => entries.map((e) => e.name);

describe("buildMergeTagCatalog: the tree", () => {
  const catalog = buildMergeTagCatalog(input());

  it("has the six groups in spec order", () => {
    expect(names(catalog.groups)).toEqual([
      "Quiz answers",
      "Scores",
      "Lead",
      "Scorecard",
      "Links",
      "Other",
    ]);
  });

  it("Quiz answers: one folder per question with Question / Answer / Score / Value", () => {
    const answers = catalog.groups[0];
    expect(names(answers.children)).toEqual([
      "How mature is your sales process?",
      "Which tools do you use?",
      "Rate your pipeline",
      "Question 4", // blank title
    ]);
    const first = findMergeTagFolder(catalog, "answers:q-choice")!;
    expect(names(first.children)).toEqual(["Question", "Answer", "Score", "Value"]);
  });

  it("Scores: highest, lowest, Overall, then each scored category (excluded skipped)", () => {
    const scores = catalog.groups[1];
    expect(names(scores.children)).toEqual([
      "Highest category name",
      "Lowest category name",
      "Overall",
      "Marketing",
      "Sales",
    ]);
    expect(names(findMergeTagFolder(catalog, "scores:overall")!.children)).toEqual([
      "Tier",
      "Percent",
      "Actual",
      "Out of 10",
      "Out of 10 rounded",
    ]);
  });

  it("Links: result pages (dynamic, default, each page in flow order), PDF report, landing page", () => {
    const links = catalog.groups[4];
    expect(names(links.children)).toEqual([
      "Result page URL",
      "PDF report URL",
      "Landing page URL",
    ]);
    expect(names(findMergeTagFolder(catalog, "links:result_page")!.children)).toEqual([
      "Dynamic result page",
      "Default result page",
      "Results",
      "Agency results",
    ]);
  });

  it("lists every tag once, in picker order, with a value for each", () => {
    const keys = catalog.tags.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys[0]).toBe("answer.q-choice.question");
    expect(keys[keys.length - 1]).toBe("other.utm_term");
    expect(Object.keys(catalog.values)).toHaveLength(keys.length);
  });

  it("badge labels say which question, score or page a tag is for", () => {
    const label = (key: string) => catalog.tags.find((t) => t.key === key)?.label;
    expect(label("score.overall.tier")).toBe("Overall · Tier");
    expect(label("score.category.cat-b.percent")).toBe("Sales · Percent");
    // Long titles are shortened.
    expect(label("answer.q-choice.answer")).toBe("How mature is your sales pr… · Answer");
    expect(label("link.result_page.r2")).toBe("Agency results URL");
    expect(label("scorecard.name")).toBe("Scorecard name");
  });
});

describe("buildMergeTagCatalog: sample values", () => {
  const values = buildMergeTagCatalog(input()).values;

  it("overall score follows the simulated percent", () => {
    expect(values["score.overall.tier"]).toBe("Medium");
    expect(values["score.overall.percent"]).toBe("63%");
    expect(values["score.overall.actual"]).toBe("13"); // 63% of 20, rounded
    expect(values["score.overall.out_of_10"]).toBe("6.3");
    expect(values["score.overall.out_of_10_rounded"]).toBe("6");
  });

  it("category scores use their own percent and maximum", () => {
    expect(values["score.category.cat-a.tier"]).toBe("High");
    expect(values["score.category.cat-a.actual"]).toBe("5"); // 83% of 6
    expect(values["score.category.cat-b.percent"]).toBe("44%");
    expect(values["score.category.cat-x.tier"]).toBeUndefined();
  });

  it("highest / lowest category by simulated percent", () => {
    expect(values["score.highest.name"]).toBe("Marketing");
    expect(values["score.lowest.name"]).toBe("Sales");
  });

  it("ties go to earned points, then category order", () => {
    const tie = buildMergeTagCatalog(
      input({ scores: { overall: 50, categories: { "cat-a": 50, "cat-b": 50 } } }),
    ).values;
    // Equal percents; Sales has more points (8 max vs 6).
    expect(tie["score.highest.name"]).toBe("Sales");
    expect(tie["score.lowest.name"]).toBe("Marketing");
  });

  it("a category without a simulated value follows the overall score", () => {
    const v = buildMergeTagCatalog(input({ scores: { overall: 20, categories: {} } })).values;
    expect(v["score.category.cat-b.tier"]).toBe("Low");
  });

  it("no scored categories: highest / lowest are empty", () => {
    const v = buildMergeTagCatalog(input({ categories: [] })).values;
    expect(v["score.highest.name"]).toBe("");
  });

  it("whole percents, clamped to 0–100", () => {
    const v = buildMergeTagCatalog(input({ scores: { overall: 104.6, categories: {} } })).values;
    expect(v["score.overall.percent"]).toBe("100%");
    expect(v["score.overall.out_of_10"]).toBe("10.0");
  });

  it("answers: first option, slider start, sample text", () => {
    expect(values["answer.q-choice.question"]).toBe("How mature is your sales process?");
    expect(values["answer.q-choice.answer"]).toBe("Basic");
    expect(values["answer.q-choice.score"]).toBe("1");
    expect(values["answer.q-choice.value"]).toBe("Basic");
    // Not scored: 0 points.
    expect(values["answer.q-unscored.score"]).toBe("0");
    expect(values["answer.q-slider.answer"]).toBe("5");
    expect(values["answer.q-slider.score"]).toBe("5");
    expect(values["answer.q-text.answer"]).toBe("Sample answer");
    // A blank title reads as its position.
    expect(values["answer.q-text.question"]).toBe("Question 4");
  });

  it("lead, scorecard, links and other", () => {
    expect(values["lead.first_name"]).toBe("John");
    expect(values["lead.last_name"]).toBe("Smith");
    expect(values["lead.email"]).toBe("john@example.com");
    expect(values["lead.completed_date"]).toBe("2026-03-26T09:38:00.000Z");
    expect(values["scorecard.name"]).toBe("Growth Scorecard");
    expect(values["scorecard.url"]).toBe("https://growth-scorecard.thawkit.com/");
    expect(values["link.result_page.default"]).toBe(
      "https://growth-scorecard.thawkit.com/result/results",
    );
    expect(values["link.result_page.r2"]).toBe(
      "https://growth-scorecard.thawkit.com/result/agency",
    );
    expect(values["link.landing_page"]).toBe("https://growth-scorecard.thawkit.com/");
    expect(values["other.question_count"]).toBe("4");
  });

  it("date tags carry a format and show formatted in the picker", () => {
    const catalog = buildMergeTagCatalog(input());
    const date = catalog.tags.find((t) => t.key === "lead.completed_date")!;
    expect(date.fieldType).toBe("date");
    expect(date.format).toBe("date-long");
    expect(date.sample).toBe("March 26, 2026");
  });
});

describe("helpers", () => {
  it("createMergeTagVariable stores the key with source result", () => {
    const tag = buildMergeTagCatalog(input()).tags.find(
      (t) => t.key === "lead.completed_timestamp",
    )!;
    expect(createMergeTagVariable(tag)).toEqual({
      type: "field",
      data: {
        field_id: "lead.completed_timestamp",
        field_type: "date",
        relationships: [],
        source: "result",
        format: "datetime-long",
      },
    });
  });

  it("buildSampleFunnelUrl", () => {
    expect(buildSampleFunnelUrl("Growth Scorecard", "thawkit.com")).toBe(
      "https://growth-scorecard.thawkit.com",
    );
    expect(buildSampleFunnelUrl("", "https://example.com/")).toBe(
      "https://your-scorecard.example.com",
    );
  });

  it("searchMergeTags: best match first, across every group", () => {
    const catalog = buildMergeTagCatalog(input());
    const keys = (q: string) => searchMergeTags(catalog, q).map((t) => t.key);
    expect(keys("first")[0]).toBe("lead.first_name");
    expect(keys("tier")).toEqual([
      "score.overall.tier",
      "score.category.cat-a.tier",
      "score.category.cat-b.tier",
    ]);
    expect(keys("sales")).toContain("score.category.cat-b.percent");
    expect(keys("")).toEqual([]);
    expect(keys("zzzz")).toEqual([]);
  });
});

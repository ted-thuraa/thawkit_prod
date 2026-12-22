// Phase F: where tiers, categories and questions are used on result pages,
// what's broken in a section after they change, and the copy that says so.

import { describe, expect, it } from "vitest";
import {
  findResultPageUsage,
  listPersonalizationIssues,
  summarizeResultPageUsage,
  type UsagePage,
} from "@/lib/personalization";
import { describeItemDeletionImpact } from "@/app/(main)/campaign/[campaignId]/edit/_components/result/usage-copy";
import { describePersonalizationIssue } from "@/app/(main)/campaign/[campaignId]/edit/_components/result/visibility-copy";
import type { DynamicRichTextVariable, Layer } from "@/types/funnel";
import { CAT_A, CAT_B, HIGH, LOW, MEDIUM, TIERS, heading, page, section } from "./fixtures";

const QUESTION = "00000000-0000-4000-8000-0000000000q1";

const tag = (key: string): DynamicRichTextVariable => ({
  type: "dynamic_rich_text",
  data: {
    content: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "dynamicVariable",
              attrs: {
                label: key,
                variable: {
                  type: "field",
                  data: { field_id: key, field_type: "text", relationships: [], source: "result" },
                },
              },
            },
          ],
        },
      ],
    },
  },
});

const textWith = (id: string, key: string): Layer => ({
  id,
  name: "text",
  restrictions: { editText: true },
  variables: { text: tag(key) },
});

const RESULT_LAYERS = page(
  section("rule-medium", [heading("h1", "A")], {
    visibility: { mode: "tiers", score: { kind: "overall" }, tierIds: [LOW, MEDIUM] },
  }),
  section("rule-cat-a", [heading("h2", "B")], {
    visibility: { mode: "tiers", score: { kind: "category", categoryId: CAT_A }, tierIds: [HIGH] },
  }),
  section(
    "versions",
    [heading("h3", "C"), textWith("t1", `score.category.${CAT_A}.tier`)],
    {
      versions: {
        basedOn: { kind: "category", categoryId: CAT_B },
        byTier: {
          [MEDIUM]: { blocks: { h3: { text: tag(`answer.${QUESTION}.answer`) } } },
        },
      },
    },
  ),
  section("plain", [textWith("t2", `answer.${QUESTION}.value`)]),
);

const PAGES: UsagePage[] = [
  { id: "p-result", name: "Results", pageType: "result_page", layers: RESULT_LAYERS },
  // Not a result page: its tags and rules do nothing, so they don't count.
  { id: "p-landing", name: "Home", pageType: "landing_page", layers: RESULT_LAYERS },
];

const kinds = (target: Parameters<typeof findResultPageUsage>[1]) =>
  findResultPageUsage(PAGES, target).map((u) => `${u.kind}:${u.layerId}`);

describe("findResultPageUsage", () => {
  it("tiers: rules that pick them and their versions", () => {
    expect(kinds({ kind: "tier", id: MEDIUM })).toEqual([
      "visibility:rule-medium",
      "versions:versions",
    ]);
    expect(kinds({ kind: "tier", id: HIGH })).toEqual(["visibility:rule-cat-a"]);
  });

  it("categories: rules and versions on their score, and their score merge tags", () => {
    expect(kinds({ kind: "category", id: CAT_A })).toEqual([
      "visibility:rule-cat-a",
      "mergeTag:t1",
    ]);
    expect(kinds({ kind: "category", id: CAT_B })).toEqual(["versions:versions"]);
  });

  it("questions: answer tags, including text inside a tier version", () => {
    const uses = findResultPageUsage(PAGES, { kind: "question", id: QUESTION });
    expect(uses.map((u) => `${u.sectionId}/${u.layerId}`)).toEqual([
      "versions/h3", // in the Medium version only
      "plain/t2",
    ]);
  });

  it("only result pages count, and the summary groups by section and block", () => {
    expect(summarizeResultPageUsage(findResultPageUsage(PAGES, { kind: "category", id: CAT_A }))).toEqual({
      ruleSections: 1,
      mergeTagBlocks: 1,
      pageNames: ["Results"],
    });
    expect(findResultPageUsage(PAGES, { kind: "tier", id: "" })).toEqual([]);
  });
});

describe("listPersonalizationIssues", () => {
  const tierIds = new Set(TIERS.map((t) => t.id));
  const categories = [
    { id: CAT_A, name: "Marketing", excluded: false },
    { id: CAT_B, name: "Sales", excluded: true },
  ];

  it("healthy rules have no issues", () => {
    expect(
      listPersonalizationIssues(
        { visibility: { mode: "tiers", score: { kind: "category", categoryId: CAT_A }, tierIds: [LOW] } },
        tierIds,
        categories,
      ),
    ).toEqual([]);
  });

  it("flags removed or excluded categories and removed tiers", () => {
    const issues = listPersonalizationIssues(
      {
        visibility: {
          mode: "tiers",
          score: { kind: "category", categoryId: "gone" },
          tierIds: [LOW, "tier_removed"],
        },
        versions: {
          basedOn: { kind: "category", categoryId: CAT_B },
          byTier: { tier_removed: { blocks: {} }, tier_removed2: { blocks: {} }, [LOW]: { blocks: {} } },
        },
      },
      tierIds,
      categories,
    );
    expect(issues).toEqual([
      { code: "visibility_score_unavailable" },
      { code: "visibility_removed_tiers", count: 1 },
      { code: "versions_score_unavailable" },
      { code: "removed_tier_versions", count: 2 },
    ]);
    expect(issues.map(describePersonalizationIssue)).toEqual([
      "Its rule's score can't be calculated (category removed or excluded), so nobody sees it",
      "Its rule includes 1 removed tier",
      "Its versions' score can't be calculated, so everyone gets Everyone else",
      "2 versions of removed tiers (never shown)",
    ]);
  });

  it("doesn't flag category rules while categories are still loading", () => {
    expect(
      listPersonalizationIssues(
        { visibility: { mode: "tiers", score: { kind: "category", categoryId: "not-loaded" }, tierIds: [LOW] } },
        tierIds,
        [],
        false,
      ),
    ).toEqual([]);
  });
});

describe("describeItemDeletionImpact", () => {
  it("a category with rules and merge tags", () => {
    expect(describeItemDeletionImpact(PAGES, [CAT_A])).toBe(
      "Result pages use this item: 1 section rule and merge tags in 1 text block on Results. " +
        "After deleting, sections whose rule reads its score are hidden, and versions based on it " +
        "show Everyone else; those merge tags show nothing.",
    );
  });

  it("a question with merge tags only", () => {
    expect(describeItemDeletionImpact(PAGES, [QUESTION])).toBe(
      "Result pages use this item: merge tags in 2 text blocks on Results. After deleting, those merge tags show nothing.",
    );
  });

  it("nothing to say for unused items", () => {
    expect(describeItemDeletionImpact(PAGES, ["unused-item"])).toBeNull();
  });
});

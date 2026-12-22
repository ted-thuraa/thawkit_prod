// The merge-tag key grammar: building, reading back, and context-free labels.

import { describe, expect, it } from "vitest";
import {
  describeMergeTagKey,
  mergeTagKey,
  parseMergeTagKey,
} from "@/lib/merge-tags/keys";

describe("mergeTagKey / parseMergeTagKey", () => {
  it.each([
    [mergeTagKey.score({ kind: "overall" }, "tier"), "score.overall.tier"],
    [
      mergeTagKey.score({ kind: "category", categoryId: "cat-1" }, "out_of_10"),
      "score.category.cat-1.out_of_10",
    ],
    [mergeTagKey.extreme("highest"), "score.highest.name"],
    [mergeTagKey.answer("q-9", "value"), "answer.q-9.value"],
    [mergeTagKey.lead("first_name"), "lead.first_name"],
    [mergeTagKey.scorecard("url"), "scorecard.url"],
    [mergeTagKey.resultPage("dynamic"), "link.result_page.dynamic"],
    [mergeTagKey.resultPage({ pageId: "page-2" }), "link.result_page.page-2"],
    [mergeTagKey.pdfReport(), "link.pdf_report"],
    [mergeTagKey.landingPage(), "link.landing_page"],
    [mergeTagKey.other("utm_term"), "other.utm_term"],
  ])("%s", (key, expected) => {
    expect(key).toBe(expected);
    expect(parseMergeTagKey(key)).not.toBeNull();
  });

  it("reads the parts back", () => {
    expect(parseMergeTagKey("score.category.cat-1.percent")).toEqual({
      group: "score",
      scope: { kind: "category", categoryId: "cat-1" },
      metric: "percent",
    });
    expect(parseMergeTagKey("answer.q-1.score")).toEqual({
      group: "answer",
      questionId: "q-1",
      part: "score",
    });
    expect(parseMergeTagKey("link.result_page.page-2")).toEqual({
      group: "link",
      link: "result_page",
      target: { pageId: "page-2" },
    });
  });

  it.each([
    "",
    "score",
    "score.overall",
    "score.overall.relative_percent", // held back until defined
    "score.overall.tier.extra",
    "score.middle.name",
    "answer.q-1",
    "answer.q-1.colour",
    "lead.phone",
    "link.result_page",
    "other.utm_id",
    "3b1c2f0e-0000-4000-8000-000000000000", // a CMS field id
  ])("rejects %j", (key) => {
    expect(parseMergeTagKey(key)).toBeNull();
  });
});

describe("describeMergeTagKey", () => {
  it.each([
    ["score.overall.tier", "Overall · Tier"],
    ["score.category.cat-1.out_of_10_rounded", "Category · Out of 10 rounded"],
    ["score.lowest.name", "Lowest category name"],
    ["answer.q-1.answer", "Question · Answer"],
    ["lead.email", "Email"],
    ["scorecard.name", "Scorecard name"],
    ["scorecard.url", "Scorecard URL"],
    ["link.result_page.default", "Default result page URL"],
    ["link.result_page.page-2", "Result page URL"],
    ["link.pdf_report", "PDF report URL"],
    ["other.utm_source", "UTM source"],
    ["nonsense", "Merge tag"],
  ])("%s → %s", (key, label) => {
    expect(describeMergeTagKey(key)).toBe(label);
  });
});

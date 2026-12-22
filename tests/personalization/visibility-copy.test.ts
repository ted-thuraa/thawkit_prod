import { describe, expect, it } from "vitest";

import {
  describePreview,
  describeVisibility,
  isHiddenReason,
  isScoreRefAvailable,
  joinLabels,
  scoreRefLabel,
  visibilityChoiceOf,
} from "@/app/(main)/campaign/[campaignId]/edit/_components/result/visibility-copy";
import type { ScoringCategory } from "@/lib/scoring/compute-scores";
import { CAT_A, CAT_B, HIGH, LOW, MEDIUM, TIERS } from "./fixtures";

const CATEGORIES: ScoringCategory[] = [
  { id: CAT_A, name: "About you", excluded: false },
  { id: CAT_B, name: "Industry", excluded: true },
];

const overall = { kind: "overall" } as const;
const category = (categoryId: string) => ({ kind: "category", categoryId }) as const;

describe("visibilityChoiceOf", () => {
  it("maps a rule to the segmented control", () => {
    expect(visibilityChoiceOf(undefined)).toBe("everyone");
    expect(visibilityChoiceOf({ mode: "nobody" })).toBe("nobody");
    expect(visibilityChoiceOf({ mode: "tiers", score: overall, tierIds: [] })).toBe("some");
  });
});

describe("joinLabels", () => {
  it("joins like a sentence", () => {
    expect(joinLabels([])).toBe("");
    expect(joinLabels(["Low"])).toBe("Low");
    expect(joinLabels(["Low", "Medium"])).toBe("Low and Medium");
    expect(joinLabels(["Low", "Medium", "High"])).toBe("Low, Medium and High");
  });
});

describe("describeVisibility", () => {
  it("describes each mode (spec §6 wording)", () => {
    expect(describeVisibility(undefined, TIERS, CATEGORIES)).toBe("Shown to everyone");
    expect(describeVisibility({ mode: "nobody" }, TIERS, CATEGORIES)).toBe("Hidden from everyone");
    expect(
      describeVisibility({ mode: "tiers", score: overall, tierIds: [] }, TIERS, CATEGORIES),
    ).toBe("No tiers picked, so nobody sees it");
  });

  it("lists the selected tiers in tier order, whatever the stored order", () => {
    expect(
      describeVisibility(
        { mode: "tiers", score: overall, tierIds: [MEDIUM, LOW] },
        TIERS,
        CATEGORIES,
      ),
    ).toBe("Shown only to Low and Medium scorers");
  });

  it("names a category rule's category", () => {
    expect(
      describeVisibility(
        { mode: "tiers", score: category(CAT_A), tierIds: [HIGH] },
        TIERS,
        CATEGORIES,
      ),
    ).toBe("Shown only to High scorers in About you");
  });

  it("ignores ids of tiers deleted since", () => {
    expect(
      describeVisibility(
        { mode: "tiers", score: overall, tierIds: ["tier_gone", LOW] },
        TIERS,
        CATEGORIES,
      ),
    ).toBe("Shown only to Low scorers");
    expect(
      describeVisibility({ mode: "tiers", score: overall, tierIds: ["tier_gone"] }, TIERS, CATEGORIES),
    ).toBe("No tiers picked, so nobody sees it");
  });
});

describe("score availability and labels", () => {
  it("the overall score and scored categories are available; excluded and removed ones aren't", () => {
    expect(isScoreRefAvailable(overall, CATEGORIES)).toBe(true);
    expect(isScoreRefAvailable(category(CAT_A), CATEGORIES)).toBe(true);
    expect(isScoreRefAvailable(category(CAT_B), CATEGORIES)).toBe(false);
    expect(isScoreRefAvailable(category("removed"), CATEGORIES)).toBe(false);
  });

  it("labels each score", () => {
    expect(scoreRefLabel(overall, CATEGORIES)).toBe("Overall score");
    expect(scoreRefLabel(category(CAT_A), CATEGORIES)).toBe("About you score");
    expect(scoreRefLabel(category(CAT_B), CATEGORIES)).toBe("Industry score (excluded)");
    expect(scoreRefLabel(category("removed"), CATEGORIES)).toBe("Removed category");
  });
});

describe("describePreview", () => {
  it("says whether the previewed respondent sees the section", () => {
    expect(describePreview("everyone", null)).toBeNull();
    expect(describePreview("in_tiers", "Medium")).toBe("Visible in this preview (Medium).");
    expect(describePreview("not_in_tiers", "Medium")).toBe(
      "Hidden in this preview (Medium). It stays on the canvas while selected.",
    );
    expect(describePreview("nobody", null)).toBe(
      "Hidden in this preview. It stays on the canvas while selected.",
    );
    expect(describePreview("score_unavailable", null)).toBe(
      "Hidden in this preview. It stays on the canvas while selected.",
    );
  });

  it("knows which reasons hide the section", () => {
    expect(isHiddenReason("everyone")).toBe(false);
    expect(isHiddenReason("in_tiers")).toBe(false);
    expect(isHiddenReason("not_in_tiers")).toBe(true);
    expect(isHiddenReason("nobody")).toBe(true);
    expect(isHiddenReason("score_unavailable")).toBe(true);
  });
});

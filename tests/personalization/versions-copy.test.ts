import { describe, expect, it } from "vitest";

import {
  addedVersionNotice,
  describeDefaultAudience,
  describeTierRow,
  describeVersionsSummary,
  tierLabelList,
  versionCountLabel,
  versionName,
} from "@/app/(main)/campaign/[campaignId]/edit/_components/result/versions-copy";
import { DEFAULT_VERSION } from "@/lib/personalization";
import { HIGH, LOW, MEDIUM, TIERS } from "./fixtures";

describe("versions copy (spec §7–8 wording)", () => {
  it("names versions", () => {
    expect(versionName(DEFAULT_VERSION, TIERS)).toBe("Everyone else");
    expect(versionName(LOW, TIERS)).toBe("Low");
    expect(versionName("tier_gone", TIERS)).toBe("Removed tier");
  });

  it("counts versions for the pill", () => {
    expect(versionCountLabel(1)).toBe("1 version");
    expect(versionCountLabel(2)).toBe("2 versions");
  });

  it("summarizes the toggle", () => {
    expect(describeVersionsSummary({ enabled: false, ownVersionCount: 0 }, 3)).toBe("Off");
    expect(describeVersionsSummary({ enabled: true, ownVersionCount: 0 }, 3)).toBe(
      "On · 0 of 3 tiers differ",
    );
    expect(describeVersionsSummary({ enabled: true, ownVersionCount: 3 }, 3)).toBe(
      "On · 3 of 3 tiers differ",
    );
    expect(describeVersionsSummary({ enabled: true, ownVersionCount: 1 }, 1)).toBe(
      "On · 1 of 1 tier differs",
    );
  });

  it("describes tier rows", () => {
    expect(describeTierRow({ hasOwnVersion: false, differingBlocks: 0 })).toBe(
      "Follows Everyone else",
    );
    expect(describeTierRow({ hasOwnVersion: true, differingBlocks: 0 })).toBe(
      "Own version, nothing changed yet",
    );
    expect(describeTierRow({ hasOwnVersion: true, differingBlocks: 1 })).toBe("1 block differs");
    expect(describeTierRow({ hasOwnVersion: true, differingBlocks: 4 })).toBe("4 blocks differ");
  });

  it("lists who else sees the default content, in tier order", () => {
    expect(describeDefaultAudience([HIGH, LOW, MEDIUM], TIERS)).toBe(
      "Also seen by Low, Medium, High",
    );
    expect(describeDefaultAudience([MEDIUM, HIGH], TIERS)).toBe("Also seen by Medium, High");
    expect(tierLabelList(["tier_gone", HIGH], TIERS)).toBe("High");
  });

  it("confirms an added version", () => {
    expect(addedVersionNotice("Low")).toBe(
      "Added a Low version of this section. Its blocks start as copies of Everyone else.",
    );
    expect(addedVersionNotice("Advanced")).toMatch(/^Added an Advanced version/);
  });
});

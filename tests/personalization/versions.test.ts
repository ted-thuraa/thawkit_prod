import { describe, expect, it } from "vitest";
import {
  DEFAULT_VERSION,
  addTierVersion,
  countDifferingBlocks,
  disableVersions,
  enableVersions,
  listReachableVersions,
  removeTierVersion,
  setSectionVisibility,
  setVersionsBasedOn,
  summarizeSectionVersions,
} from "@/lib/personalization";
import type { Layer } from "@/types/funnel";
import {
  CAT_A,
  HIGH,
  LOW,
  MEDIUM,
  TIERS,
  button,
  find,
  heading,
  section,
  text,
} from "./fixtures";

const base = () =>
  section("s", [heading("h", "Default"), heading("h2", "Second"), button("btn", "Book", "https://x")]);

describe("visibility", () => {
  it("sets, de-duplicates and clears the rule, removing empty personalization", () => {
    const s = setSectionVisibility(base(), {
      mode: "tiers",
      score: { kind: "overall" },
      tierIds: [LOW, LOW, MEDIUM],
    });
    expect(s.personalization).toEqual({
      visibility: { mode: "tiers", score: { kind: "overall" }, tierIds: [LOW, MEDIUM] },
    });
    const cleared = setSectionVisibility(s, undefined);
    expect("personalization" in cleared).toBe(false);
  });
});

describe("turning versions on and off", () => {
  it("enables with the overall score by default, and is idempotent", () => {
    const on = enableVersions(base());
    expect(on.personalization).toEqual({
      versions: { basedOn: { kind: "overall" }, byTier: {} },
    });
    expect(enableVersions(on)).toBe(on);
  });

  it("changes basedOn without touching the versions", () => {
    const s = addTierVersion(enableVersions(base()), LOW);
    const next = setVersionsBasedOn(s, { kind: "category", categoryId: CAT_A });
    expect(next.personalization!.versions).toEqual({
      basedOn: { kind: "category", categoryId: CAT_A },
      byTier: { [LOW]: { blocks: {} } },
    });
    expect(setVersionsBasedOn(base(), { kind: "overall" })).toEqual(base());
  });

  it("keeping the default content discards every version", () => {
    const s: Layer = {
      ...base(),
      personalization: {
        visibility: { mode: "nobody" },
        versions: {
          basedOn: { kind: "overall" },
          byTier: { [LOW]: { blocks: { h: { text: text("Low") } } } },
        },
      },
    };
    const off = disableVersions(s, DEFAULT_VERSION);
    expect(off.personalization).toEqual({ visibility: { mode: "nobody" } });
    expect(find([off], "h")!.variables!.text).toEqual(text("Default"));
  });

  it("keeping a tier version writes it into the default content", () => {
    const s: Layer = {
      ...base(),
      personalization: {
        versions: {
          basedOn: { kind: "overall" },
          byTier: {
            [LOW]: { blocks: { h: { text: text("Low") }, btn: { link: null } } },
            [HIGH]: { blocks: { h2: { text: text("High") } } },
          },
        },
      },
    };
    const off = disableVersions(s, LOW);
    expect("personalization" in off).toBe(false);
    expect(find([off], "h")!.variables!.text).toEqual(text("Low"));
    expect(find([off], "h2")!.variables!.text).toEqual(text("Second"));
    expect(find([off], "btn")!.variables!.link).toBeUndefined();
  });
});

describe("tier versions", () => {
  it("adds an empty version (a copy of the default) and resets it", () => {
    const on = enableVersions(base());
    const added = addTierVersion(on, LOW);
    expect(added.personalization!.versions!.byTier).toEqual({ [LOW]: { blocks: {} } });
    expect(addTierVersion(added, LOW)).toBe(added);
    expect(addTierVersion(base(), LOW)).toEqual(base()); // versions off

    const reset = removeTierVersion(added, LOW);
    expect(reset.personalization!.versions!.byTier).toEqual({});
    expect(removeTierVersion(reset, LOW)).toBe(reset);
  });
});

describe("summary", () => {
  const withVersions = (): Layer => ({
    ...base(),
    personalization: {
      versions: {
        basedOn: { kind: "overall" },
        byTier: {
          [LOW]: {
            blocks: {
              h: { text: text("Low") }, // differs
              h2: { text: text("Second") }, // equal to the default: not counted
              deleted: { text: text("gone") }, // block no longer exists
            },
          },
          tier_removed: { blocks: {} },
        },
      },
    },
  });

  it("counts only overrides that really differ", () => {
    expect(countDifferingBlocks(withVersions(), LOW)).toBe(1);
    expect(countDifferingBlocks(withVersions(), MEDIUM)).toBe(0);
  });

  it("describes rows, orphans and the version count", () => {
    expect(summarizeSectionVersions(withVersions(), TIERS)).toEqual({
      enabled: true,
      basedOn: { kind: "overall" },
      rows: [
        { tierId: LOW, hasOwnVersion: true, differingBlocks: 1 },
        { tierId: MEDIUM, hasOwnVersion: false, differingBlocks: 0 },
        { tierId: HIGH, hasOwnVersion: false, differingBlocks: 0 },
      ],
      orphanTierIds: ["tier_removed"],
      ownVersionCount: 1,
      defaultReachable: true,
      versionCount: 2,
    });
  });

  it("no longer counts the default once every tier has a version", () => {
    let s = enableVersions(base());
    for (const tier of TIERS) s = addTierVersion(s, tier.id);
    const summary = summarizeSectionVersions(s, TIERS);
    expect(summary.defaultReachable).toBe(false);
    expect(summary.versionCount).toBe(3);
    expect(summary.ownVersionCount).toBe(3);
  });

  it("reports versions off as a single version", () => {
    const summary = summarizeSectionVersions(base(), TIERS);
    expect(summary.enabled).toBe(false);
    expect(summary.versionCount).toBe(1);
    expect(summary.rows.every((r) => !r.hasOwnVersion)).toBe(true);
  });
});

describe("listReachableVersions (version pill)", () => {
  const versionsOf = (s: Layer) => s.personalization?.versions;

  it("is empty with versions off", () => {
    expect(listReachableVersions(undefined, TIERS)).toEqual([]);
  });

  it("lists Everyone else (with its tiers) first, then own versions in tier order", () => {
    let s = enableVersions(base());
    expect(listReachableVersions(versionsOf(s), TIERS)).toEqual([
      { key: DEFAULT_VERSION, tierIds: [LOW, MEDIUM, HIGH] },
    ]);

    s = addTierVersion(addTierVersion(s, HIGH), LOW);
    s = addTierVersion(s, "tier_gone"); // a deleted tier's version: never reachable
    expect(listReachableVersions(versionsOf(s), TIERS)).toEqual([
      { key: DEFAULT_VERSION, tierIds: [MEDIUM] },
      { key: LOW, tierIds: [LOW] },
      { key: HIGH, tierIds: [HIGH] },
    ]);
    // Same count as the summary's.
    expect(summarizeSectionVersions(s, TIERS).versionCount).toBe(3);
  });

  it("drops Everyone else once every tier has its own version", () => {
    let s = enableVersions(base());
    for (const tier of TIERS) s = addTierVersion(s, tier.id);
    expect(listReachableVersions(versionsOf(s), TIERS).map((v) => v.key)).toEqual([
      LOW,
      MEDIUM,
      HIGH,
    ]);
  });
});

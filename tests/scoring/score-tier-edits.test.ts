// Editor operations on a tier list (lib/scoring/score-tier-edits.ts). Every
// operation must keep 0–100 covered and never mutate its input.
import { describe, expect, it } from "vitest";
import {
  SCORE_TIER_LIMITS,
  SCORE_TIER_PALETTE,
  addScoreTier,
  canAddScoreTier,
  canRemoveScoreTier,
  createDefaultScoreTiers,
  generateScoreTierId,
  removeScoreTier,
  setScoreTierFrom,
  setScoreTierTo,
  updateScoreTier,
  validateScoreTiers,
  type ScoreTier,
} from "@/lib/scoring";

const ranges = (tiers: ScoreTier[]) => tiers.map((t) => [t.from, t.to]);
let n = 0;
const fixedId = () => `tier_new${++n}`;

describe("generateScoreTierId", () => {
  it("produces valid, distinct ids", () => {
    const ids = new Set(Array.from({ length: 50 }, generateScoreTierId));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(/^tier_[a-z0-9]{8}$/);
  });
});

describe("addScoreTier", () => {
  it("splits the last tier in half and appends the new one", () => {
    const before = createDefaultScoreTiers();
    const after = addScoreTier(before, () => "tier_added");
    expect(ranges(after)).toEqual([[0, 39], [40, 79], [80, 90], [91, 100]]);
    expect(after[3]).toMatchObject({ id: "tier_added", label: "Tier 4" });
    expect(validateScoreTiers(after)).toEqual([]);
    expect(ranges(before)).toEqual([[0, 39], [40, 79], [80, 100]]); // input untouched
  });

  it("gives the new tier an unused palette color and a unique label", () => {
    const tiers = createDefaultScoreTiers().map((t, i) => (i === 0 ? { ...t, label: "Tier 4" } : t));
    const after = addScoreTier(tiers, fixedId);
    expect(after[3].label).toBe("Tier 5");
    const usedBefore = new Set(tiers.map((t) => t.color));
    expect(usedBefore.has(after[3].color)).toBe(false);
    expect(SCORE_TIER_PALETTE).toContain(after[3].color);
  });

  it("splits the widest tier when the last one is a single point", () => {
    const tiers: ScoreTier[] = [
      { id: "tier_aaa", label: "A", color: "#111111", from: 0, to: 59 },
      { id: "tier_bbb", label: "B", color: "#222222", from: 60, to: 99 },
      { id: "tier_ccc", label: "C", color: "#333333", from: 100, to: 100 },
    ];
    const after = addScoreTier(tiers, fixedId);
    expect(ranges(after)).toEqual([[0, 29], [30, 59], [60, 99], [100, 100]]);
    expect(validateScoreTiers(after)).toEqual([]);
  });

  it("stops at the tier limit", () => {
    let tiers = createDefaultScoreTiers();
    while (canAddScoreTier(tiers)) tiers = addScoreTier(tiers, fixedId);
    expect(tiers).toHaveLength(SCORE_TIER_LIMITS.maxTiers);
    expect(validateScoreTiers(tiers)).toEqual([]);
    expect(addScoreTier(tiers, fixedId)).toEqual(tiers);
  });
});

describe("removeScoreTier", () => {
  it("hands the removed range to the tier before it", () => {
    const tiers = createDefaultScoreTiers();
    expect(ranges(removeScoreTier(tiers, "tier_medium"))).toEqual([[0, 79], [80, 100]]);
    expect(ranges(removeScoreTier(tiers, "tier_high"))).toEqual([[0, 39], [40, 100]]);
  });

  it("never removes the first tier", () => {
    const tiers = createDefaultScoreTiers();
    expect(canRemoveScoreTier(tiers, "tier_low")).toBe(false);
    expect(canRemoveScoreTier(tiers, "tier_medium")).toBe(true);
    expect(canRemoveScoreTier(tiers, "tier_unknown")).toBe(false);
    expect(removeScoreTier(tiers, "tier_low")).toEqual(tiers);
  });
});

describe("moving a boundary", () => {
  it("'to' moves the next tier's 'from' with it", () => {
    expect(ranges(setScoreTierTo(createDefaultScoreTiers(), "tier_low", 49))).toEqual([[0, 49], [50, 79], [80, 100]]);
  });

  it("'from' moves the previous tier's 'to' with it", () => {
    expect(ranges(setScoreTierFrom(createDefaultScoreTiers(), "tier_high", 70))).toEqual([[0, 39], [40, 69], [70, 100]]);
  });

  it("can't move the fixed ends", () => {
    const tiers = createDefaultScoreTiers();
    expect(setScoreTierTo(tiers, "tier_high", 90)).toEqual(tiers);
    expect(setScoreTierFrom(tiers, "tier_low", 10)).toEqual(tiers);
  });

  it("rounds and keeps values where the neighbour stays within 0–100", () => {
    const tiers = createDefaultScoreTiers();
    expect(ranges(setScoreTierTo(tiers, "tier_medium", 150))).toEqual([[0, 39], [40, 99], [100, 100]]);
    expect(ranges(setScoreTierFrom(tiers, "tier_medium", -5))).toEqual([[0, 0], [1, 79], [80, 100]]);
    expect(ranges(setScoreTierTo(tiers, "tier_low", 41.6))).toEqual([[0, 42], [43, 79], [80, 100]]);
    expect(setScoreTierTo(tiers, "tier_low", Number.NaN)).toEqual(tiers);
  });

  it("can leave an empty range, which validation then reports", () => {
    const after = setScoreTierTo(createDefaultScoreTiers(), "tier_low", 85);
    expect(ranges(after)).toEqual([[0, 85], [86, 79], [80, 100]]);
    expect(validateScoreTiers(after).map((i) => i.tierId)).toContain("tier_medium");
  });
});

describe("updateScoreTier", () => {
  it("changes label / color of one tier only", () => {
    const tiers = createDefaultScoreTiers();
    const after = updateScoreTier(tiers, "tier_medium", { label: "Okay", color: "#000000" });
    expect(after[1]).toMatchObject({ label: "Okay", color: "#000000", from: 40, to: 79 });
    expect(after[0]).toEqual(tiers[0]);
    expect(tiers[1].label).toBe("Medium");
  });
});

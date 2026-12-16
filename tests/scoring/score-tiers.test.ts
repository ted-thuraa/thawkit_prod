// Score-tier rules (lib/scoring/score-tiers.ts): what counts as a valid tier
// list, how stored values are read, and which tier a percentage lands in.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SCORE_TIERS,
  SCORE_TIER_LIMITS,
  areScoreTiersEqual,
  createDefaultScoreTiers,
  formatScoreTierRange,
  normalizeScoreTiers,
  readStoredScoreTiers,
  resolveScoreTier,
  scoreTiersSchema,
  validateScoreTiers,
  type ScoreTier,
} from "@/lib/scoring";

// Ids are padded to satisfy the `tier_` + 3–32 chars rule.
const tier = (id: string, label: string, from: number, to: number, color = "#123456"): ScoreTier => ({
  id: `tier_${id}xx`,
  label,
  color,
  from,
  to,
});

const messages = (tiers: ScoreTier[]) => validateScoreTiers(tiers).map((i) => i.message);

describe("defaults", () => {
  it("are Low 0–39, Medium 40–79, High 80–100 (product overview §7)", () => {
    expect(createDefaultScoreTiers().map((t) => [t.label, t.from, t.to])).toEqual([
      ["Low", 0, 39],
      ["Medium", 40, 79],
      ["High", 80, 100],
    ]);
  });

  it("are valid", () => {
    expect(validateScoreTiers(createDefaultScoreTiers())).toEqual([]);
    expect(scoreTiersSchema.safeParse(createDefaultScoreTiers()).success).toBe(true);
  });

  it("hand out a fresh copy each time and cannot be mutated", () => {
    const a = createDefaultScoreTiers();
    a[0].label = "Changed";
    expect(createDefaultScoreTiers()[0].label).toBe("Low");
    expect(Object.isFrozen(DEFAULT_SCORE_TIERS)).toBe(true);
    expect(Object.isFrozen(DEFAULT_SCORE_TIERS[0])).toBe(true);
  });
});

describe("validateScoreTiers", () => {
  it("accepts the five-tier example from the product overview", () => {
    const five = [
      tier("a", "Critical gaps", 0, 24),
      tier("b", "Early stage", 25, 49),
      tier("c", "Developing", 50, 74),
      tier("d", "Strong", 75, 89),
      tier("e", "Advanced", 90, 100),
    ];
    expect(validateScoreTiers(five)).toEqual([]);
  });

  it("accepts a single tier covering everything, and a one-point tier", () => {
    expect(validateScoreTiers([tier("all", "All", 0, 100)])).toEqual([]);
    expect(validateScoreTiers([tier("a", "Most", 0, 99), tier("b", "Perfect", 100, 100)])).toEqual([]);
  });

  it("requires at least one and at most the limit of tiers", () => {
    expect(messages([])).toEqual(["Add at least one tier."]);
    const many = Array.from({ length: SCORE_TIER_LIMITS.maxTiers + 1 }, (_, i) =>
      tier(`t${i}x`, `T${i}`, i, i === SCORE_TIER_LIMITS.maxTiers ? 100 : i),
    );
    expect(messages(many)).toContain(`You can have up to ${SCORE_TIER_LIMITS.maxTiers} tiers.`);
  });

  it("anchors the first tier at 0 and the last at 100", () => {
    const issues = validateScoreTiers([tier("a", "A", 5, 50), tier("b", "B", 51, 90)]);
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tierId: "tier_axx", field: "from", message: "The first tier must start at 0%." }),
        expect.objectContaining({ tierId: "tier_bxx", field: "to", message: "The last tier must end at 100%." }),
      ]),
    );
  });

  it("rejects gaps and overlaps between neighbours", () => {
    expect(messages([tier("a", "A", 0, 39), tier("b", "B", 45, 100)])).toEqual([
      "Must start at 40%, right after the previous tier.",
    ]);
    expect(messages([tier("a", "A", 0, 50), tier("b", "B", 40, 100)])).toEqual([
      "Must start at 51%, right after the previous tier.",
    ]);
  });

  it("rejects an empty range", () => {
    const issues = validateScoreTiers([tier("a", "A", 0, 60), tier("b", "B", 61, 50), tier("c", "C", 51, 100)]);
    expect(issues).toContainEqual(
      expect.objectContaining({ tierId: "tier_bxx", field: "to", message: `"To" can't be lower than "From" (61%).` }),
    );
  });

  it("requires whole percentages within 0–100", () => {
    for (const bad of [-1, 101, 39.5, Number.NaN]) {
      expect(messages([tier("a", "A", 0, bad), tier("b", "B", 40, 100)])).toContain(
        "Use a whole number from 0 to 100.",
      );
    }
  });

  it("requires a label, within the length limit, unique ignoring case", () => {
    expect(messages([tier("a", "   ", 0, 100)])).toEqual(["Give this tier a label."]);
    expect(messages([tier("a", "x".repeat(SCORE_TIER_LIMITS.labelMax + 1), 0, 100)])).toEqual([
      `Labels can be at most ${SCORE_TIER_LIMITS.labelMax} characters.`,
    ]);
    expect(messages([tier("a", "Low", 0, 50), tier("b", " low ", 51, 100)])).toEqual([
      `"low" is already used by another tier.`,
    ]);
    expect(messages([tier("a", "Lo\u0007w", 0, 100)])).toEqual([
      "This label contains an unsupported character.",
    ]);
  });

  it("requires a #rrggbb color and a unique, well-formed id", () => {
    expect(messages([tier("a", "A", 0, 100, "red")])).toEqual(["Pick a valid color."]);
    expect(messages([{ ...tier("a", "A", 0, 50), id: "nope" }, tier("b", "B", 51, 100)])).toHaveLength(1);
    expect(messages([tier("a", "A", 0, 50), tier("a", "B", 51, 100)])).toHaveLength(1);
  });
});

describe("scoreTiersSchema (server write boundary)", () => {
  it("normalizes labels and colors", () => {
    const parsed = scoreTiersSchema.parse([tier("a", "  Low ", 0, 49, "#ABCDEF"), tier("b", "High", 50, 100)]);
    expect(parsed[0]).toMatchObject({ label: "Low", color: "#abcdef" });
  });

  it("rejects unknown keys and wrong types", () => {
    expect(scoreTiersSchema.safeParse([{ ...tier("a", "A", 0, 100), extra: 1 }]).success).toBe(false);
    expect(scoreTiersSchema.safeParse([{ ...tier("a", "A", 0, 100), from: "0" }]).success).toBe(false);
    expect(scoreTiersSchema.safeParse("[]").success).toBe(false);
  });

  it("applies the cross-tier rules, with a readable message and path", () => {
    const result = scoreTiersSchema.safeParse([tier("a", "A", 0, 39), tier("b", "B", 45, 100)]);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({
      message: "Must start at 40%, right after the previous tier.",
      path: [1, "from"],
    });
  });
});

describe("readStoredScoreTiers", () => {
  it("returns a valid stored list, normalized", () => {
    const stored = [tier("a", "Low ", 0, 49, "#FF0000"), tier("b", "High", 50, 100)];
    expect(readStoredScoreTiers(stored)).toEqual({
      tiers: [tier("a", "Low", 0, 49, "#ff0000"), tier("b", "High", 50, 100)],
      isFallback: false,
    });
  });

  it("falls back to the defaults for anything unusable", () => {
    for (const raw of [null, undefined, {}, "x", [], [{ id: "tier_a" }], [tier("a", "A", 3, 100)]]) {
      expect(readStoredScoreTiers(raw)).toEqual({ tiers: createDefaultScoreTiers(), isFallback: true });
    }
  });
});

describe("resolveScoreTier", () => {
  const defaults = createDefaultScoreTiers();
  const label = (p: number) => resolveScoreTier(p, defaults)?.label;

  it("labels the documented boundaries (product overview §34)", () => {
    expect([39, 40, 79, 80].map(label)).toEqual(["Low", "Medium", "Medium", "High"]);
    expect(label(60)).toBe("Medium");
    expect(label(0)).toBe("Low");
    expect(label(100)).toBe("High");
  });

  it("uses lower bounds for fractional percentages", () => {
    expect(label(39.5)).toBe("Low");
    expect(label(79.99)).toBe("Medium");
    expect(label(55.6)).toBe("Medium");
  });

  it("clamps out-of-range percentages (negative points, rounding)", () => {
    expect(label(-12)).toBe("Low");
    expect(label(130)).toBe("High");
  });

  it("returns null when there is nothing to resolve", () => {
    expect(resolveScoreTier(Number.NaN, defaults)).toBeNull();
    expect(resolveScoreTier(50, [])).toBeNull();
  });
});

describe("helpers", () => {
  it("compares field by field, in order", () => {
    const a = createDefaultScoreTiers();
    expect(areScoreTiersEqual(a, createDefaultScoreTiers())).toBe(true);
    expect(areScoreTiersEqual(a, [...a].reverse())).toBe(false);
    expect(areScoreTiersEqual(a, a.slice(1))).toBe(false);
    expect(areScoreTiersEqual(a, a.map((t, i) => (i === 1 ? { ...t, color: "#000000" } : t)))).toBe(false);
  });

  it("formats ranges", () => {
    expect(formatScoreTierRange({ from: 40, to: 79 })).toBe("40–79%");
    expect(formatScoreTierRange({ from: 100, to: 100 })).toBe("100%");
  });

  it("normalizes without mutating its input", () => {
    const input = [tier("a", " A ", 0, 100, "#ABCDEF")];
    expect(normalizeScoreTiers(input)[0]).toMatchObject({ label: "A", color: "#abcdef" });
    expect(input[0].label).toBe(" A ");
  });
});

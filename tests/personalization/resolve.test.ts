import { describe, expect, it } from "vitest";
import {
  DEFAULT_VERSION,
  applyPersonalizationPlan,
  applyResultPersonalization,
  evaluateSectionVisibility,
  planResultPersonalization,
  resolveShownVersion,
  scoreFor,
  tierIdFor,
} from "@/lib/personalization";
import type { Layer, SectionPersonalization } from "@/types/funnel";
import {
  CAT_A,
  HIGH,
  LOW,
  MEDIUM,
  TIERS,
  button,
  find,
  heading,
  image,
  page,
  scores,
  section,
  text,
} from "./fixtures";

const overallVersions = (
  byTier: NonNullable<SectionPersonalization["versions"]>["byTier"],
): SectionPersonalization => ({ versions: { basedOn: { kind: "overall" }, byTier } });

describe("scores and tiers", () => {
  it("reads the overall or a category score; unknown or non-finite is null", () => {
    const s = scores(55, { [CAT_A]: 30 });
    expect(scoreFor({ kind: "overall" }, s)).toBe(55);
    expect(scoreFor({ kind: "category", categoryId: CAT_A }, s)).toBe(30);
    expect(scoreFor({ kind: "category", categoryId: "gone" }, s)).toBeNull();
    expect(scoreFor({ kind: "overall" }, scores(Number.NaN))).toBeNull();
    expect(scoreFor({ kind: "category", categoryId: "constructor" }, s)).toBeNull();
  });

  it("maps scores to tiers with lower bounds (39.5 is still Low)", () => {
    const tier = (p: number) => tierIdFor({ kind: "overall" }, scores(p), TIERS);
    expect(tier(39)).toBe(LOW);
    expect(tier(39.5)).toBe(LOW);
    expect(tier(40)).toBe(MEDIUM);
    expect(tier(79.9)).toBe(MEDIUM);
    expect(tier(80)).toBe(HIGH);
    expect(tierIdFor({ kind: "overall" }, scores(null), TIERS)).toBeNull();
  });
});

describe("evaluateSectionVisibility", () => {
  const tiersRule = (tierIds: string[], categoryId?: string): SectionPersonalization => ({
    visibility: {
      mode: "tiers",
      score: categoryId ? { kind: "category", categoryId } : { kind: "overall" },
      tierIds,
    },
  });

  it("shows everyone without a rule and nobody with 'nobody'", () => {
    expect(evaluateSectionVisibility(undefined, scores(10), TIERS)).toEqual({
      visible: true,
      reason: "everyone",
    });
    expect(
      evaluateSectionVisibility({ visibility: { mode: "nobody" } }, scores(10), TIERS),
    ).toEqual({ visible: false, reason: "nobody" });
  });

  it("shows only the selected tiers", () => {
    const rule = tiersRule([LOW, MEDIUM]);
    expect(evaluateSectionVisibility(rule, scores(20), TIERS).visible).toBe(true);
    expect(evaluateSectionVisibility(rule, scores(79), TIERS).visible).toBe(true);
    expect(evaluateSectionVisibility(rule, scores(80), TIERS)).toEqual({
      visible: false,
      reason: "not_in_tiers",
    });
    expect(evaluateSectionVisibility(tiersRule([]), scores(50), TIERS).visible).toBe(false);
  });

  it("fails closed when the rule's score can't be computed", () => {
    const rule = tiersRule([LOW, MEDIUM, HIGH], CAT_A);
    expect(evaluateSectionVisibility(rule, scores(50, {}), TIERS)).toEqual({
      visible: false,
      reason: "score_unavailable",
    });
    expect(evaluateSectionVisibility(rule, scores(50, { [CAT_A]: null }), TIERS).visible).toBe(false);
    expect(evaluateSectionVisibility(tiersRule([LOW]), scores(null), TIERS).visible).toBe(false);
  });
});

describe("resolveShownVersion", () => {
  const s = section("s", [heading("h", "Default")], {
    versions: {
      basedOn: { kind: "category", categoryId: CAT_A },
      byTier: { [LOW]: { blocks: {} }, tier_gone: { blocks: {} } },
    },
  });
  const ctx = (overall: number | null, a: number | null) => ({
    scores: scores(overall, { [CAT_A]: a }),
    tiers: TIERS,
  });

  it("uses the basedOn score's tier when it has its own version", () => {
    expect(resolveShownVersion(s, ctx(90, 10))).toBe(LOW);
    // The overall score is irrelevant: the section is based on category A.
    expect(resolveShownVersion(s, ctx(10, 90))).toBe(DEFAULT_VERSION);
  });

  it("falls back to the default content", () => {
    expect(resolveShownVersion(s, ctx(10, 50))).toBe(DEFAULT_VERSION); // Medium: no version
    expect(resolveShownVersion(s, ctx(10, null))).toBe(DEFAULT_VERSION); // no score
    expect(resolveShownVersion(section("x", []), ctx(10, 10))).toBe(DEFAULT_VERSION); // versions off
  });

  it("shows the peeked version of the peeked section only", () => {
    const peek = (version: string, sectionId = "s") => ({
      ...ctx(10, 90),
      peek: { sectionId, version },
    });
    expect(resolveShownVersion(s, peek(LOW))).toBe(LOW);
    expect(resolveShownVersion(s, peek(DEFAULT_VERSION))).toBe(DEFAULT_VERSION);
    expect(resolveShownVersion(s, peek(HIGH))).toBe(DEFAULT_VERSION); // no such version
    expect(resolveShownVersion(s, peek(LOW, "other"))).toBe(DEFAULT_VERSION);
  });
});

describe("applyResultPersonalization", () => {
  const ctx = (overall: number) => ({ scores: scores(overall), tiers: TIERS });

  function fixture() {
    const plain = section("plain", [heading("p-h", "Plain")]);
    const versioned = section(
      "versioned",
      [
        heading("v-h", "Default title"),
        image("v-img", "asset-default"),
        button("v-btn", "Book", "https://default"),
        heading("v-other", "Untouched"),
      ],
      overallVersions({
        [LOW]: {
          blocks: {
            "v-h": { text: text("Low title") },
            "v-btn": { link: null },
          },
        },
      }),
    );
    return { plain, versioned, layers: page(plain, versioned) };
  }

  it("returns the same tree when nothing is personalized", () => {
    const layers = page(section("a", [heading("h", "x")]));
    const result = applyResultPersonalization(layers, ctx(20));
    expect(result.layers).toBe(layers);
    expect(result.hiddenSectionIds.size).toBe(0);
  });

  it("applies the shown version and keeps untouched branches' identity", () => {
    const { plain, versioned, layers } = fixture();
    const { layers: out, shownVersions } = applyResultPersonalization(layers, ctx(20));

    expect(shownVersions.get("versioned")).toBe(LOW);
    expect(find(out, "v-h")!.variables!.text).toEqual(text("Low title"));
    expect(find(out, "v-btn")!.variables!.link).toBeUndefined(); // null = removed
    expect(find(out, "plain")).toBe(plain);
    expect(find(out, "v-other")).toBe(find(versioned.children!, "v-other"));
    expect(find(out, "v-img")).toBe(find(versioned.children!, "v-img"));
    // The stored tree is untouched.
    expect(find(layers, "v-h")!.variables!.text).toEqual(text("Default title"));
  });

  it("shows the default content for a tier without a version", () => {
    const { versioned, layers } = fixture();
    const { layers: out } = applyResultPersonalization(layers, ctx(60));
    expect(find(out, "versioned")).toBe(versioned);
  });

  it("never applies overrides inside component instances or quizzes", () => {
    const inside: Layer = { id: "inner", name: "text", restrictions: { editText: true }, variables: { text: text("CMS") } };
    const s = section(
      "s",
      [
        { id: "inst", name: "div", componentId: "cmp", children: [inside] },
        { id: "quiz", name: "quiz", children: [{ ...inside, id: "quiz-part" }] },
      ],
      overallVersions({
        [LOW]: { blocks: { inner: { text: text("x") }, "quiz-part": { text: text("y") } } },
      }),
    );
    const layers = page(s);
    expect(applyResultPersonalization(layers, ctx(20)).layers).toBe(layers);
  });

  it("editor mode keeps hidden sections (reported); respondent mode removes them and strips rules", () => {
    const hidden = section("hidden", [heading("h1", "Only for High")], {
      visibility: { mode: "tiers", score: { kind: "overall" }, tierIds: [HIGH] },
    });
    const { versioned } = fixture();
    const layers = page(hidden, versioned);

    const editor = applyResultPersonalization(layers, ctx(20));
    expect([...editor.hiddenSectionIds]).toEqual(["hidden"]);
    expect(find(editor.layers, "hidden")).toBe(hidden);
    expect(find(editor.layers, "versioned")!.personalization).toBeDefined();

    const respondent = applyResultPersonalization(layers, ctx(20), "respondent");
    expect(find(respondent.layers, "hidden")).toBeUndefined();
    expect(respondent.hiddenSectionIds.size).toBe(0);
    const resolved = find(respondent.layers, "versioned")!;
    expect(resolved.personalization).toBeUndefined();
    expect(find([resolved], "v-h")!.variables!.text).toEqual(text("Low title"));
  });

  it("keys plans by outcome: scores that pick the same versions give the same key", () => {
    const { layers } = fixture();
    const low = planResultPersonalization(layers, ctx(10));
    expect(planResultPersonalization(layers, ctx(35)).key).toBe(low.key);
    expect(planResultPersonalization(layers, ctx(60)).key).not.toBe(low.key);
    expect(planResultPersonalization(page(section("a", [])), ctx(10)).key).toBe("[]");
  });

  it("keeps an applied section's identity across calls (memoized renderers skip it)", () => {
    const { layers } = fixture();
    const first = applyPersonalizationPlan(layers, planResultPersonalization(layers, ctx(10)));
    const second = applyPersonalizationPlan(layers, planResultPersonalization(layers, ctx(30)));
    expect(find(second, "versioned")).toBe(find(first, "versioned"));

    // An edit elsewhere doesn't re-apply an unchanged section either.
    const body = layers[0];
    const edited = [{ ...body, children: [section("plain", [heading("p-h", "Edited")]), body.children![1]] }];
    const third = applyPersonalizationPlan(edited, planResultPersonalization(edited, ctx(10)));
    expect(find(third, "versioned")).toBe(find(first, "versioned"));
  });

  it("only treats top-level sections as personalizable", () => {
    const nested = section("nested", [heading("n-h", "Default")], overallVersions({
      [LOW]: { blocks: { "n-h": { text: text("Low") } } },
    }));
    const layers = page(section("outer", [{ id: "wrap", name: "div", children: [nested] }]));
    expect(applyResultPersonalization(layers, ctx(20)).layers).toBe(layers);
  });
});

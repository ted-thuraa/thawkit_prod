import { describe, expect, it } from "vitest";
import {
  PERSONALIZATION_LIMITS,
  sanitizeLayerPersonalization,
} from "@/lib/personalization";
import type { Layer, SectionPersonalization } from "@/types/funnel";
import {
  CAT_A,
  LOW,
  MEDIUM,
  find,
  heading,
  imageValue,
  image,
  page,
  rich,
  section,
  text,
  urlLink,
} from "./fixtures";

const valid: SectionPersonalization = {
  visibility: {
    mode: "tiers",
    score: { kind: "category", categoryId: CAT_A },
    tierIds: [LOW, MEDIUM],
  },
  versions: {
    basedOn: { kind: "overall" },
    byTier: {
      [LOW]: {
        blocks: {
          h: { text: rich("Low") },
          img: { image: imageValue("b"), link: null },
        },
      },
      [MEDIUM]: { blocks: { h: { text: text("Medium") } } },
    },
  },
};

const withRaw = (personalization: unknown): Layer[] =>
  page({
    ...section("s", [heading("h", "x"), image("img", "a", urlLink("https://x"))]),
    personalization: personalization as SectionPersonalization,
  });

describe("sanitizeLayerPersonalization", () => {
  it("keeps valid personalization as it is", () => {
    const { layers, dropped } = sanitizeLayerPersonalization(withRaw(valid), "result_page");
    expect(dropped).toBe(0);
    expect(find(layers, "s")!.personalization).toEqual(valid);
  });

  it.each([
    ["an unknown visibility mode", { visibility: { mode: "audience", ids: [] } }],
    ["an unknown top-level key", { ...valid, extra: true }],
    ["a malformed tier id", { versions: { basedOn: { kind: "overall" }, byTier: { low: { blocks: {} } } } }],
    ["an unknown slot", { versions: { basedOn: { kind: "overall" }, byTier: { [LOW]: { blocks: { h: { style: {} } } } } } }],
    ["a wrong text variable", { versions: { basedOn: { kind: "overall" }, byTier: { [LOW]: { blocks: { h: { text: { type: "html", data: {} } } } } } } }],
    ["a string instead of an object", "nobody"],
  ])("drops %s", (_label, raw) => {
    const { layers, dropped } = sanitizeLayerPersonalization(withRaw(raw), "result_page");
    expect(dropped).toBe(1);
    expect(find(layers, "s")!.personalization).toBeUndefined();
  });

  it("never lets a prototype key through", () => {
    const rawWith = (key: string) =>
      JSON.parse(
        `{"versions":{"basedOn":{"kind":"overall"},"byTier":{"${LOW}":{"blocks":{"${key}":{"text":{"type":"dynamic_text","data":{"content":"x"}}}}}}}}`,
      );

    // Zod drops a "__proto__" key from records outright.
    const proto = sanitizeLayerPersonalization(withRaw(rawWith("__proto__")), "result_page");
    const blocks = find(proto.layers, "s")!.personalization!.versions!.byTier[LOW].blocks;
    expect(Object.keys(blocks)).toEqual([]);
    expect(Object.getPrototypeOf(blocks)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).text).toBeUndefined();

    // Other reserved keys fail validation.
    for (const key of ["constructor", "prototype"]) {
      const result = sanitizeLayerPersonalization(withRaw(rawWith(key)), "result_page");
      expect(result.dropped).toBe(1);
      expect(find(result.layers, "s")!.personalization).toBeUndefined();
    }
  });

  it("enforces the size limits", () => {
    const blocks = Object.fromEntries(
      Array.from({ length: PERSONALIZATION_LIMITS.maxBlocksPerVersion + 1 }, (_, i) => [
        `b${i}`,
        { text: text("x") },
      ]),
    );
    const raw = { versions: { basedOn: { kind: "overall" }, byTier: { [LOW]: { blocks } } } };
    expect(sanitizeLayerPersonalization(withRaw(raw), "result_page").dropped).toBe(1);
  });

  it("prunes after validating (non-result pages lose everything)", () => {
    const { layers, dropped } = sanitizeLayerPersonalization(withRaw(valid), "landing_page");
    expect(dropped).toBe(0);
    expect(find(layers, "s")!.personalization).toBeUndefined();
  });

  it("tolerates malformed nodes it doesn't own", () => {
    const layers = [null, 3, { id: "body", name: "body", children: "nope" }] as unknown as Layer[];
    expect(() => sanitizeLayerPersonalization(layers, "result_page")).not.toThrow();
  });
});

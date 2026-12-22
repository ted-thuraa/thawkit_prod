import { describe, expect, it } from "vitest";
import {
  applyResultPersonalization,
  prunePersonalization,
  remapPersonalizationIds,
} from "@/lib/personalization";
import { regenerateIdsWithInteractionRemapping as regenerateTreeUtils } from "@/lib/editor/layer-tree-utils";
import { regenerateIdsWithInteractionRemapping as regenerateLayerUtils } from "@/lib/layer-utils";
import type { Layer, SectionPersonalization } from "@/types/funnel";
import {
  HIGH,
  LOW,
  MEDIUM,
  TIERS,
  find,
  heading,
  image,
  imageValue,
  page,
  scores,
  section,
  text,
} from "./fixtures";

const versions = (
  blocks: NonNullable<SectionPersonalization["versions"]>["byTier"][string]["blocks"],
  extra: NonNullable<SectionPersonalization["versions"]>["byTier"] = {},
): SectionPersonalization => ({
  versions: { basedOn: { kind: "overall" }, byTier: { [LOW]: { blocks }, ...extra } },
});

describe("prunePersonalization", () => {
  it("returns the same tree when everything is valid", () => {
    const layers = page(
      section("s", [heading("h", "x")], {
        visibility: { mode: "tiers", score: { kind: "overall" }, tierIds: [LOW] },
        ...versions({ h: { text: text("Low") } }),
      }),
    );
    expect(prunePersonalization(layers, "result_page")).toBe(layers);
  });

  it("strips everything on pages that aren't result pages", () => {
    const layers = page(section("s", [heading("h", "x")], versions({ h: { text: text("Low") } })));
    const pruned = prunePersonalization(layers, "normal_page");
    expect(find(pruned, "s")!.personalization).toBeUndefined();
    expect(find(pruned, "h")).toBe(find(layers, "h"));
  });

  it("strips personalization that isn't on a top-level section", () => {
    const nested = section("nested", [], { visibility: { mode: "nobody" } });
    const onBlock: Layer = { ...heading("h", "x"), personalization: { visibility: { mode: "nobody" } } };
    const layers = page(section("outer", [{ id: "wrap", name: "div", children: [nested] }, onBlock]));
    const pruned = prunePersonalization(layers, "result_page");
    expect(find(pruned, "nested")!.personalization).toBeUndefined();
    expect(find(pruned, "h")!.personalization).toBeUndefined();
  });

  it("drops overrides of missing, excluded or slot-less blocks; keeps deleted tiers' versions", () => {
    const layers = page(
      section(
        "s",
        [
          heading("h", "x"),
          image("img", "a"),
          { id: "inst", name: "div", componentId: "c", children: [heading("in", "x")] },
        ],
        versions(
          {
            h: { text: text("Low") },
            img: { image: imageValue("b"), text: text("images have no text") },
            in: { text: text("inside a component") },
            gone: { text: text("deleted block") },
          },
          { tier_removed: { blocks: { h: { text: text("old") } } } },
        ),
      ),
    );
    const byTier = find(prunePersonalization(layers, "result_page"), "s")!.personalization!
      .versions!.byTier;
    expect(byTier[LOW].blocks).toEqual({
      h: { text: text("Low") },
      img: { image: imageValue("b") },
    });
    expect(byTier.tier_removed).toEqual({ blocks: { h: { text: text("old") } } });
  });

  it("de-duplicates visibility tiers", () => {
    const layers = page(
      section("s", [], {
        visibility: { mode: "tiers", score: { kind: "overall" }, tierIds: [LOW, HIGH, LOW] },
      }),
    );
    const visibility = find(prunePersonalization(layers, "result_page"), "s")!.personalization!
      .visibility;
    expect(visibility).toEqual({ mode: "tiers", score: { kind: "overall" }, tierIds: [LOW, HIGH] });
  });
});

describe("id remapping on duplicate / paste", () => {
  const original = () =>
    section("s", [heading("h", "Default"), heading("h2", "Second")], versions(
      { h: { text: text("Low") } },
      { [MEDIUM]: { blocks: { h2: { text: text("Medium") } } } },
    ));

  for (const [name, regenerate] of [
    ["layer-tree-utils", regenerateTreeUtils],
    ["layer-utils", regenerateLayerUtils],
  ] as const) {
    it(`a duplicated section keeps its versions (${name})`, () => {
      const copy = regenerate(original());
      const newH = copy.children![0].id;
      const newH2 = copy.children![1].id;
      expect(newH).not.toBe("h");

      const byTier = copy.personalization!.versions!.byTier;
      expect(byTier[LOW].blocks).toEqual({ [newH]: { text: text("Low") } });
      expect(byTier[MEDIUM].blocks).toEqual({ [newH2]: { text: text("Medium") } });

      const { layers } = applyResultPersonalization(page(copy), {
        scores: scores(20),
        tiers: TIERS,
      });
      expect(find(layers, newH)!.variables!.text).toEqual(text("Low"));
    });
  }

  it("drops overrides of blocks outside the copied subtree", () => {
    const remapped = remapPersonalizationIds(original(), new Map([["h", "h-copy"]]));
    expect(remapped.personalization!.versions!.byTier[LOW].blocks).toEqual({
      "h-copy": { text: text("Low") },
    });
    expect(remapped.personalization!.versions!.byTier[MEDIUM].blocks).toEqual({});
  });
});

import { describe, expect, it } from "vitest";
import {
  applyResultPersonalization,
  resolveEditTarget,
  routeLayerUpdate,
  type EditTarget,
  type PersonalizationContext,
} from "@/lib/personalization";
import type { Layer, SectionPersonalization } from "@/types/funnel";
import {
  CAT_A,
  LOW,
  MEDIUM,
  TIERS,
  button,
  find,
  heading,
  image,
  imageValue,
  page,
  rich,
  scores,
  section,
  text,
  urlLink,
} from "./fixtures";

const LOW_CTX: PersonalizationContext = { scores: scores(20), tiers: TIERS };
const LOW_TARGET: EditTarget = { kind: "version", sectionId: "s", tierId: LOW };

function versioned(
  blocks: NonNullable<SectionPersonalization["versions"]>["byTier"][string]["blocks"] = {},
): Layer[] {
  return page(
    section(
      "s",
      [
        heading("h", "Default title"),
        image("img", "asset-default", urlLink("https://default-img")),
        button("btn", "Book", "https://default"),
      ],
      { versions: { basedOn: { kind: "overall" }, byTier: { [LOW]: { blocks } } } },
    ),
    section("plain", [heading("p", "Plain")]),
  );
}

/** What an editor sends: built from the layer as rendered (the shown version). */
function onScreen(layers: Layer[], id: string, ctx = LOW_CTX): Layer {
  return find(applyResultPersonalization(layers, ctx).layers, id)!;
}

const lowBlocks = (layers: Layer[]) =>
  find(layers, "s")!.personalization!.versions!.byTier[LOW].blocks;

describe("resolveEditTarget", () => {
  const layers = versioned();

  it("targets the version the block's section shows", () => {
    expect(resolveEditTarget(layers, "h", LOW_CTX)).toEqual(LOW_TARGET);
    expect(resolveEditTarget(layers, "btn-label", LOW_CTX)).toEqual(LOW_TARGET);
  });

  it("targets the base for the default content, the section itself and non-sections", () => {
    const medium = { scores: scores(60), tiers: TIERS };
    expect(resolveEditTarget(layers, "h", medium)).toEqual({ kind: "base" });
    expect(resolveEditTarget(layers, "s", LOW_CTX)).toEqual({ kind: "base" });
    expect(resolveEditTarget(layers, "p", LOW_CTX)).toEqual({ kind: "base" });
    expect(resolveEditTarget(layers, "body", LOW_CTX)).toEqual({ kind: "base" });
    expect(resolveEditTarget(layers, "missing", LOW_CTX)).toEqual({ kind: "base" });
  });

  it("targets the base for layers inside component instances", () => {
    const withInstance = page(
      section("s", [{ id: "inst", name: "div", componentId: "c", children: [heading("in", "x")] }], {
        versions: { basedOn: { kind: "overall" }, byTier: { [LOW]: { blocks: {} } } },
      }),
    );
    expect(resolveEditTarget(withInstance, "in", LOW_CTX)).toEqual({ kind: "base" });
  });

  it("follows the section's own basedOn score", () => {
    const layers2 = page(
      section("s", [heading("h", "x")], {
        versions: {
          basedOn: { kind: "category", categoryId: CAT_A },
          byTier: { [MEDIUM]: { blocks: {} } },
        },
      }),
    );
    const ctx = { scores: scores(20, { [CAT_A]: 50 }), tiers: TIERS };
    expect(resolveEditTarget(layers2, "h", ctx)).toEqual({
      kind: "version",
      sectionId: "s",
      tierId: MEDIUM,
    });
  });

  it("blocks every edit to a section being peeked at", () => {
    const ctx = { ...LOW_CTX, peek: { sectionId: "s", version: LOW } };
    const blocked = { kind: "blocked", sectionId: "s", reason: "peek" };
    expect(resolveEditTarget(layers, "h", ctx)).toEqual(blocked);
    expect(resolveEditTarget(layers, "s", ctx)).toEqual(blocked);
    expect(resolveEditTarget(layers, "p", ctx)).toEqual({ kind: "base" });
  });
});

describe("routeLayerUpdate: base", () => {
  it("is a shallow merge that keeps untouched branches", () => {
    const layers = versioned();
    const next = routeLayerUpdate(layers, "p", { classes: "big" }, { kind: "base" });
    expect(find(next, "p")!.classes).toBe("big");
    expect(find(next, "s")).toBe(find(layers, "s"));
  });

  it("returns the same tree when nothing changes or the target is blocked", () => {
    const layers = versioned();
    const p = find(layers, "p")!;
    expect(routeLayerUpdate(layers, "p", { classes: p.classes }, { kind: "base" })).toBe(layers);
    expect(
      routeLayerUpdate(layers, "h", { classes: "x" }, { kind: "blocked", sectionId: "s", reason: "peek" }),
    ).toBe(layers);
  });
});

describe("routeLayerUpdate: version", () => {
  it("writes a text edit into the version only", () => {
    const layers = versioned();
    const h = onScreen(layers, "h");
    const next = routeLayerUpdate(
      layers,
      "h",
      { variables: { ...h.variables, text: rich("Low title") } },
      LOW_TARGET,
    );
    expect(lowBlocks(next)).toEqual({ h: { text: rich("Low title") } });
    expect(find(next, "h")!.variables!.text).toEqual(text("Default title"));
    expect(find(next, "plain")).toBe(find(layers, "plain"));
  });

  it("never leaks another overridden slot into the default content", () => {
    // Low already has its own image; the editor now changes the link.
    const layers = versioned({ img: { image: imageValue("asset-low") } });
    const img = onScreen(layers, "img");
    expect(img.variables!.image).toEqual(imageValue("asset-low"));

    const next = routeLayerUpdate(
      layers,
      "img",
      { variables: { ...img.variables, link: urlLink("https://low") } },
      LOW_TARGET,
    );
    const base = find(next, "img")!;
    expect(base.variables!.image).toEqual(imageValue("asset-default"));
    expect(base.variables!.link).toEqual(urlLink("https://default-img"));
    expect(lowBlocks(next).img).toEqual({
      image: imageValue("asset-low"),
      link: urlLink("https://low"),
    });
  });

  it("sends style and non-content changes to the shared base", () => {
    const layers = versioned({ h: { text: text("Low title") } });
    const h = onScreen(layers, "h");
    const visibility = { groups: [] };
    const next = routeLayerUpdate(
      layers,
      "h",
      { classes: "text-3xl", variables: { ...h.variables, conditionalVisibility: visibility } },
      LOW_TARGET,
    );
    const base = find(next, "h")!;
    expect(base.classes).toBe("text-3xl");
    expect(base.variables!.conditionalVisibility).toEqual(visibility);
    expect(base.variables!.text).toEqual(text("Default title")); // no leak
    expect(lowBlocks(next)).toEqual({ h: { text: text("Low title") } });
  });

  it("drops an override edited back to the default", () => {
    const layers = versioned({ h: { text: text("Low title") } });
    const h = onScreen(layers, "h");
    const next = routeLayerUpdate(
      layers,
      "h",
      { variables: { ...h.variables, text: text("Default title") } },
      LOW_TARGET,
    );
    expect(lowBlocks(next)).toEqual({});
    // The version itself stays ("own version, nothing changed yet").
    expect(find(next, "s")!.personalization!.versions!.byTier[LOW]).toEqual({ blocks: {} });
  });

  it("records a link removed in the version as null", () => {
    const layers = versioned();
    const btn = onScreen(layers, "btn");
    const variables = { ...btn.variables };
    delete variables.link;
    const next = routeLayerUpdate(layers, "btn", { variables }, LOW_TARGET);
    expect(lowBlocks(next)).toEqual({ btn: { link: null } });
    expect(find(next, "btn")!.variables!.link).toEqual(urlLink("https://default"));
    expect(onScreen(next, "btn").variables!.link).toBeUndefined();
  });

  it("keeps tier overrides when the default content is edited", () => {
    const layers = versioned({ h: { text: text("Low title") } });
    const h = find(layers, "h")!;
    const next = routeLayerUpdate(
      layers,
      "h",
      { variables: { ...h.variables, text: text("New default") } },
      { kind: "base" },
    );
    expect(find(next, "h")!.variables!.text).toEqual(text("New default"));
    expect(lowBlocks(next)).toEqual({ h: { text: text("Low title") } });
  });

  it("routes legacy plain-text content into the version", () => {
    const layers = versioned();
    const next = routeLayerUpdate(layers, "h", { content: "Low plain" }, LOW_TARGET);
    expect(find(next, "h")!.content).toBeUndefined();
    expect(lowBlocks(next)).toEqual({ h: { text: text("Low plain") } });
  });

  it("returns the same tree for a write that changes nothing", () => {
    const layers = versioned({ h: { text: text("Low title") } });
    const h = onScreen(layers, "h");
    expect(routeLayerUpdate(layers, "h", { variables: { ...h.variables } }, LOW_TARGET)).toBe(layers);
  });

  it("falls back to a plain write when the version is gone", () => {
    const layers = versioned();
    const target: EditTarget = { kind: "version", sectionId: "s", tierId: MEDIUM };
    const next = routeLayerUpdate(layers, "h", { classes: "x" }, target);
    expect(find(next, "h")!.classes).toBe("x");
  });
});

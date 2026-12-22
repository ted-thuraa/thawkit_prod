/**
 * `applyEditorLayerUpdate`: the editor's single write path (canvas and right
 * panel), over the REAL pages, preview, editor and score-tiers stores. Edits
 * are built the way the editors build them: from the layer as RENDERED, i.e.
 * with the previewed tier's version applied.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/auth", () => ({ auth: {}, getServerSession: vi.fn() }));
vi.mock("@/actions/editor/editor-actions", () => ({
  createPageAction: vi.fn(),
  deletePageAction: vi.fn(),
  duplicatePageAction: vi.fn(),
  savePageLayersAction: vi.fn(async () => ({
    success: true,
    data: { savedAt: new Date().toISOString() },
  })),
}));
vi.mock("@/lib/editor/editor-read-api", () => ({ pagesReadApi: {} }));

import { applyResultPersonalization } from "@/lib/personalization";
import {
  applyEditorLayerUpdate,
  isLayerEditBlocked,
} from "@/stores/editor/apply-editor-layer-update";
import { useEditorStore } from "@/stores/editor/useEditorStore";
import { usePagesStore } from "@/stores/editor/usePagesStore";
import {
  selectPersonalizationContext,
  useResultPreviewStore,
} from "@/stores/editor/useResultPreviewStore";
import { useScoreTiersStore } from "@/stores/editor/useScoreTiersStore";
import type { Layer, SectionPersonalization } from "@/types/funnel";
import {
  LOW,
  TIERS,
  find,
  heading,
  page,
  section,
  text,
  urlLink,
} from "./fixtures";

const RESULT = "result";
const LANDING = "landing";
const [LOW_TIER, MEDIUM_TIER] = TIERS;

const lowVersion = (blocks = {}): SectionPersonalization => ({
  versions: { basedOn: { kind: "overall" }, byTier: { [LOW]: { blocks } } },
});

function tree(personalization?: SectionPersonalization): Layer[] {
  return page(
    section("s1", [heading("h1", "Hello")], personalization),
    section("s2", [heading("h2", "Other")]),
  );
}

function seed(personalization?: SectionPersonalization) {
  usePagesStore.getState().hydrateFromBootstrap(
    [
      { id: RESULT, pageType: "result_page" } as never,
      { id: LANDING, pageType: "landing_page" } as never,
    ],
    [
      { page_id: RESULT, layers: tree(personalization) } as never,
      { page_id: LANDING, layers: tree(personalization) } as never,
    ],
  );
}

const stored = (pageId = RESULT) => usePagesStore.getState().pagesByPageId[pageId].layers;
const s1Versions = (pageId = RESULT) =>
  find(stored(pageId), "s1")?.personalization?.versions;

/** The layer as the canvas and right panel show it right now. */
function rendered(layerId: string): Layer {
  const { layers } = applyResultPersonalization(
    stored(),
    selectPersonalizationContext(useResultPreviewStore.getState(), TIERS),
  );
  return find(layers, layerId)!;
}

/** An inline text edit, as `LayerRenderer.handleEditorChange` builds it. */
function textEdit(layerId: string, content: string, pageId = RESULT) {
  const layer = pageId === RESULT ? rendered(layerId) : find(stored(pageId), layerId)!;
  applyEditorLayerUpdate(pageId, layerId, {
    variables: { ...layer.variables, text: text(content) },
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); // autosave timers
  useScoreTiersStore.getState().hydrateFromBootstrap(TIERS);
  useResultPreviewStore.getState().reset();
  useResultPreviewStore.getState().applyTierPreset(LOW_TIER);
  useEditorStore.getState().setCurrentPageId(RESULT);
  useEditorStore.setState({ editingComponentId: null });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("applyEditorLayerUpdate · result pages", () => {
  it("writes a content edit into the previewed tier's version only", () => {
    seed(lowVersion());
    textEdit("h1", "Hello, Low");

    expect(find(stored(), "h1")?.variables?.text).toEqual(text("Hello"));
    expect(s1Versions()?.byTier[LOW].blocks).toEqual({ h1: { text: text("Hello, Low") } });
    expect(rendered("h1").variables?.text).toEqual(text("Hello, Low"));
    expect(usePagesStore.getState().saveStatusByPageId[RESULT]).toBe("dirty");
  });

  it("keeps styles shared and never leaks the version's content into the default", () => {
    seed(lowVersion({ h1: { text: text("Hello, Low") } }));

    // A right-panel edit spreads the RENDERED variables (with Low's text).
    const shown = rendered("h1");
    applyEditorLayerUpdate(RESULT, "h1", {
      classes: "text-3xl",
      variables: { ...shown.variables, link: urlLink("https://low.example") },
    });

    const base = find(stored(), "h1")!;
    expect(base.classes).toBe("text-3xl");
    expect(base.variables?.text).toEqual(text("Hello")); // not "Hello, Low"
    expect(base.variables?.link).toBeUndefined();
    expect(s1Versions()?.byTier[LOW].blocks.h1).toEqual({
      text: text("Hello, Low"),
      link: urlLink("https://low.example"),
    });
  });

  it("edits Everyone else while the previewed tier has no version of its own", () => {
    seed(lowVersion());
    useResultPreviewStore.getState().applyTierPreset(MEDIUM_TIER);
    textEdit("h1", "Hello, everyone");

    expect(find(stored(), "h1")?.variables?.text).toEqual(text("Hello, everyone"));
    expect(s1Versions()?.byTier[LOW].blocks).toEqual({});
  });

  it("drops every edit to a section being peeked at, and blocks inline editing there", () => {
    seed(lowVersion());
    useResultPreviewStore.getState().setPeek({ sectionId: "s1", version: LOW });
    const before = stored();

    textEdit("h1", "Ignored");
    applyEditorLayerUpdate(RESULT, "s1", { classes: "py-20" });
    expect(stored()).toBe(before);
    expect(isLayerEditBlocked("h1")).toBe(true);
    expect(isLayerEditBlocked("s1")).toBe(true);

    // Other sections are unaffected.
    expect(isLayerEditBlocked("h2")).toBe(false);
    textEdit("h2", "Edited");
    expect(find(stored(), "h2")?.variables?.text).toEqual(text("Edited"));

    useResultPreviewStore.getState().setPeek(null);
    expect(isLayerEditBlocked("h1")).toBe(false);
  });

  it("leaves the page clean when an edit changes nothing", () => {
    seed(lowVersion({ h1: { text: text("Hello, Low") } }));
    const before = stored();
    textEdit("h1", "Hello, Low");
    expect(stored()).toBe(before);
    expect(usePagesStore.getState().saveStatusByPageId[RESULT]).not.toBe("dirty");
  });
});

describe("applyEditorLayerUpdate · everything else is unchanged", () => {
  it("other page types take the plain write, even with stray personalization", () => {
    seed(lowVersion());
    useEditorStore.getState().setCurrentPageId(LANDING);
    textEdit("h1", "Landing text", LANDING);

    expect(find(stored(LANDING), "h1")?.variables?.text).toEqual(text("Landing text"));
    expect(s1Versions(LANDING)?.byTier[LOW].blocks).toEqual({});
    expect(isLayerEditBlocked("h1")).toBe(false);
  });

  it("a component being edited takes the plain write", () => {
    seed(lowVersion());
    useEditorStore.setState({ editingComponentId: "component-1" });
    applyEditorLayerUpdate(RESULT, "h1", {
      variables: { text: text("Plain") },
    });
    expect(find(stored(), "h1")?.variables?.text).toEqual(text("Plain"));
    expect(s1Versions()?.byTier[LOW].blocks).toEqual({});
  });
});

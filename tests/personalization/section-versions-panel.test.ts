// @vitest-environment jsdom
/**
 * The REAL Personalize popover's "Different versions by score" (spec §7)
 * over the REAL pages, preview, editor and score-tiers stores. The funnel
 * scoring model is stubbed (it loads CMS data), and so is everything the
 * pages store would reach on the server side.
 */
import "../file-manager/jsdom-polyfills";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FunnelScoringModelState } from "@/hooks/use-funnel-scoring-model";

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

const model = vi.hoisted(() => ({
  current: null as FunnelScoringModelState | null,
}));
vi.mock("@/hooks/use-funnel-scoring-model", () => ({
  useFunnelScoringModel: () => model.current,
}));

import { PersonalizePopover } from "@/app/(main)/campaign/[campaignId]/edit/_components/result/PersonalizePopover";
import { findSection } from "@/lib/personalization";
import { applyEditorLayerUpdate } from "@/stores/editor/apply-editor-layer-update";
import { useEditorStore } from "@/stores/editor/useEditorStore";
import { usePagesStore } from "@/stores/editor/usePagesStore";
import { useResultPreviewStore } from "@/stores/editor/useResultPreviewStore";
import { useScoreTiersStore } from "@/stores/editor/useScoreTiersStore";
import type { Layer, SectionPersonalization } from "@/types/funnel";
import { CAT_A, HIGH, LOW, MEDIUM, TIERS, find, heading, page, section, text } from "./fixtures";

const PAGE = "result";
const MEDIUM_TIER = TIERS[1];

function seed(personalization?: SectionPersonalization) {
  const layers: Layer[] = page(
    section("s1", [heading("h1", "Hello"), heading("h1b", "Second")], personalization),
  );
  usePagesStore
    .getState()
    .hydrateFromBootstrap(
      [{ id: PAGE, pageType: "result_page" } as never],
      [{ page_id: PAGE, layers } as never],
    );
}

const stored = () => usePagesStore.getState().pagesByPageId[PAGE].layers;
const s1 = () => findSection(stored(), "s1")!;
const versions = () => s1().personalization?.versions;

let iframe: HTMLIFrameElement;

function renderOpenPopover() {
  render(
    h(PersonalizePopover, {
      pageId: PAGE,
      iframeElement: iframe,
      containerElement: null,
      zoom: 100,
    }),
  );
  act(() => useResultPreviewStore.getState().setPersonalizeSectionId("s1"));
}

const dialog = () => screen.getByRole("dialog", { name: /Personalize/ });
const toggle = () =>
  within(dialog()).getByRole("switch", { name: "Different versions by score" });
const row = (name: string) => within(dialog()).getByRole("listitem", { name });
const rowButton = (name: string, button: string) =>
  within(row(name)).getByRole("button", { name: button });
const prompt = () => screen.getByRole("alertdialog");

/** An inline edit of `layerId`'s text, routed like the canvas routes it. */
function editText(layerId: string, content: string) {
  act(() => applyEditorLayerUpdate(PAGE, layerId, { variables: { text: text(content) } }));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); // autosave timers
  iframe = document.createElement("iframe");
  document.body.appendChild(iframe);

  useScoreTiersStore.getState().hydrateFromBootstrap(TIERS);
  useResultPreviewStore.getState().reset();
  useResultPreviewStore.getState().syncCategories([CAT_A]);
  useResultPreviewStore.getState().applyTierPreset(MEDIUM_TIER); // 60%
  useEditorStore.getState().setCurrentPageId(PAGE);
  useEditorStore.getState().setSelectedLayerId("h1");
  useEditorStore.setState({ editingComponentId: null });
  model.current = {
    questions: [],
    categories: [{ id: CAT_A, name: "About you", excluded: false }],
    maxPoints: { overall: 0, categories: {} },
    collectionIds: [],
    missingCollectionIds: [],
    status: "ready",
  };
  seed();
});

afterEach(() => {
  cleanup();
  iframe.remove();
  vi.useRealTimers();
});

describe("Different versions by score", () => {
  it("is off by default; turning it on lists Everyone else and every tier", () => {
    renderOpenPopover();
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    expect(dialog().textContent).toContain("Off");
    expect(within(dialog()).queryByRole("list", { name: "Versions" })).toBeNull();

    fireEvent.click(toggle());
    expect(versions()).toEqual({ basedOn: { kind: "overall" }, byTier: {} });
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    expect(dialog().textContent).toContain("On · 0 of 3 tiers differ");
    expect(row("Everyone else").textContent).toContain("Also seen by Low, Medium, High");
    expect(row("Low").textContent).toContain("Follows Everyone else");
    expect(within(row("Low")).getByRole("button", { name: "Add version" })).toBeTruthy();
    // Medium is previewed and follows the default content.
    expect(row("Everyone else").textContent).toContain("Showing");
    expect(dialog().textContent).toContain("Anything you leave alone follows Everyone else");
  });

  it("Add version starts a copy of Everyone else and says so", () => {
    seed({ versions: { basedOn: { kind: "overall" }, byTier: {} } });
    renderOpenPopover();

    fireEvent.click(rowButton("Low", "Add version"));
    expect(versions()?.byTier).toEqual({ [LOW]: { blocks: {} } });
    expect(within(dialog()).getByRole("status").textContent).toBe(
      "Added a Low version of this section. Its blocks start as copies of Everyone else.",
    );
    expect(row("Low").textContent).toContain("Own version, nothing changed yet");
    expect(row("Everyone else").textContent).toContain("Also seen by Medium, High");
    expect(dialog().textContent).toContain("On · 1 of 3 tiers differ");

    // Medium is previewed: Low offers Edit, Everyone else is showing.
    expect(within(row("Low")).queryByText("Showing")).toBeNull();
    expect(within(row("Everyone else")).getByText("Showing")).toBeTruthy();
  });

  it("a row's Edit previews that tier; edits then land in its version", () => {
    seed({ versions: { basedOn: { kind: "overall" }, byTier: { [LOW]: { blocks: {} } } } });
    renderOpenPopover();

    fireEvent.click(rowButton("Low", "Edit"));
    expect(useResultPreviewStore.getState().overall).toBe(20);
    expect(within(row("Low")).getByText("Showing")).toBeTruthy();
    expect(within(row("Everyone else")).getByRole("button", { name: "Edit" })).toBeTruthy();

    editText("h1", "Hello, Low");
    expect(row("Low").textContent).toContain("1 block differs");
    editText("h1b", "Second, Low");
    expect(row("Low").textContent).toContain("2 blocks differ");
    expect(find(stored(), "h1")?.variables?.text).toEqual(text("Hello"));

    // Everyone else's Edit goes back to a tier that follows it.
    fireEvent.click(rowButton("Everyone else", "Edit"));
    expect(useResultPreviewStore.getState().overall).toBe(60);
  });

  it("Reset deletes the version: at once when unchanged, after asking when it has edits", () => {
    seed({
      versions: {
        basedOn: { kind: "overall" },
        byTier: {
          [LOW]: { blocks: {} },
          [HIGH]: { blocks: { h1: { text: text("Hello, High") } } },
        },
      },
    });
    renderOpenPopover();

    fireEvent.click(rowButton("Low", "Reset"));
    expect(Object.keys(versions()!.byTier)).toEqual([HIGH]);

    fireEvent.click(rowButton("High", "Reset"));
    expect(prompt().textContent).toContain("Reset the High version?");
    expect(prompt().textContent).toContain("Its changed block goes back to Everyone else");
    fireEvent.click(within(prompt()).getByRole("button", { name: "Cancel" }));
    expect(Object.keys(versions()!.byTier)).toEqual([HIGH]);

    fireEvent.click(rowButton("High", "Reset"));
    fireEvent.click(within(prompt()).getByRole("button", { name: "Reset" }));
    expect(versions()?.byTier).toEqual({});
  });

  it("turning off asks which version everyone gets; the pick becomes the content", () => {
    seed({
      versions: {
        basedOn: { kind: "overall" },
        byTier: { [LOW]: { blocks: { h1: { text: text("Hello, Low") } } } },
      },
    });
    renderOpenPopover();

    fireEvent.click(toggle());
    expect(prompt().textContent).toContain(
      "Turning versions off — which one should everyone get?",
    );
    expect(prompt().textContent).toContain("can't be undone");
    // Cancel keeps versions on.
    fireEvent.click(within(prompt()).getByRole("button", { name: "Cancel" }));
    expect(versions()).toBeDefined();

    fireEvent.click(toggle());
    const choice = within(prompt()).getByRole("radio", { name: /^Low/ });
    expect(choice.textContent).toContain("1 block differs");
    expect(
      within(prompt()).getByRole("radio", { name: /^Everyone else/ }).getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(choice);
    fireEvent.click(within(prompt()).getByRole("button", { name: "Turn off versions" }));

    expect(s1().personalization).toBeUndefined();
    expect(find(stored(), "h1")?.variables?.text).toEqual(text("Hello, Low"));
  });

  it("turns off at once when no tier has a version of its own", () => {
    seed({ versions: { basedOn: { kind: "overall" }, byTier: {} } });
    renderOpenPopover();
    fireEvent.click(toggle());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(s1().personalization).toBeUndefined();
  });

  it("Based on picks the score; Edit then moves only that category", () => {
    seed({ versions: { basedOn: { kind: "overall" }, byTier: { [LOW]: { blocks: {} } } } });
    renderOpenPopover();

    const select = within(dialog()).getByLabelText("Based on") as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual([
      "Overall score",
      "About you score",
    ]);
    fireEvent.change(select, { target: { value: `category:${CAT_A}` } });
    expect(versions()?.basedOn).toEqual({ kind: "category", categoryId: CAT_A });

    fireEvent.click(rowButton("Low", "Edit"));
    expect(useResultPreviewStore.getState().categories[CAT_A]).toBe(20); // Low's preset
    expect(within(row("Low")).getByText("Showing")).toBeTruthy();
  });

  it("flags versions based on a score that can't be calculated", () => {
    seed({
      versions: {
        basedOn: { kind: "category", categoryId: "gone" },
        byTier: { [LOW]: { blocks: {} } },
      },
    });
    renderOpenPopover();
    expect(within(dialog()).getByRole("alert").textContent).toContain(
      "Everyone sees Everyone else until you pick another score",
    );
    expect((rowButton("Low", "Edit") as HTMLButtonElement).disabled).toBe(true);
  });

  it("lists a deleted tier's version and deletes it after asking", () => {
    seed({
      versions: {
        basedOn: { kind: "overall" },
        byTier: { tier_gone: { blocks: { h1: { text: text("Old") } } } },
      },
    });
    renderOpenPopover();

    expect(row("Removed tier").textContent).toContain("nobody sees this version");
    fireEvent.click(rowButton("Removed tier", "Delete"));
    fireEvent.click(within(prompt()).getByRole("button", { name: "Delete" }));
    expect(versions()?.byTier).toEqual({});
  });

  it("stops listing Everyone else once every tier has its own version", () => {
    seed({
      versions: {
        basedOn: { kind: "overall" },
        byTier: { [LOW]: { blocks: {} }, [MEDIUM]: { blocks: {} }, [HIGH]: { blocks: {} } },
      },
    });
    renderOpenPopover();
    expect(dialog().textContent).toContain("On · 3 of 3 tiers differ");
    expect(within(dialog()).queryByRole("listitem", { name: "Everyone else" })).toBeNull();
    expect(within(row("Medium")).getByText("Showing")).toBeTruthy();
  });
});

// @vitest-environment jsdom
/**
 * The REAL Personalize popover ("Who sees this?", spec §6) and the toolbar's
 * ◇ toggle over the REAL pages, preview, editor and score-tiers stores. The
 * funnel scoring model is stubbed (it loads CMS data), and so is everything
 * the pages store would reach on the server side.
 */
import "../file-manager/jsdom-polyfills";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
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
import { usePersonalizeToggle } from "@/hooks/use-personalize-toggle";
import { findSection } from "@/lib/personalization";
import { useEditorStore } from "@/stores/editor/useEditorStore";
import { usePagesStore } from "@/stores/editor/usePagesStore";
import { useResultPreviewStore } from "@/stores/editor/useResultPreviewStore";
import { useScoreTiersStore } from "@/stores/editor/useScoreTiersStore";
import type { Layer, SectionPersonalization } from "@/types/funnel";
import { CAT_A, CAT_B, HIGH, LOW, MEDIUM, TIERS, heading, page, section } from "./fixtures";

const PAGE = "result";

function modelWith(
  categories: FunnelScoringModelState["categories"],
): FunnelScoringModelState {
  return {
    questions: [],
    categories,
    maxPoints: { overall: 0, categories: {} },
    collectionIds: [],
    missingCollectionIds: [],
    status: "ready",
  };
}

function seed(personalization?: SectionPersonalization) {
  const layers: Layer[] = page(
    section("s1", [heading("h1", "Hello")], personalization),
    section("s2", [heading("h2", "Other")]),
  );
  usePagesStore
    .getState()
    .hydrateFromBootstrap(
      [{ id: PAGE, pageType: "result_page" } as never],
      [{ page_id: PAGE, layers } as never],
    );
}

const rules = () =>
  findSection(usePagesStore.getState().pagesByPageId[PAGE].layers, "s1")
    ?.personalization;

let iframe: HTMLIFrameElement;

function renderPopover() {
  return render(
    h(PersonalizePopover, {
      pageId: PAGE,
      iframeElement: iframe,
      containerElement: null,
      zoom: 100,
    }),
  );
}

function open(sectionId = "s1") {
  act(() => useResultPreviewStore.getState().setPersonalizeSectionId(sectionId));
}

const dialog = () => screen.getByRole("dialog", { name: /Personalize/ });
const radio = (name: string) => within(dialog()).getByRole("radio", { name });
const tierChip = (label: string) =>
  within(within(dialog()).getByRole("group", { name: "Score tiers" })).getByRole("button", {
    name: new RegExp(`^${label}`),
  });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); // autosave timers
  iframe = document.createElement("iframe");
  document.body.appendChild(iframe);

  useScoreTiersStore.getState().hydrateFromBootstrap(TIERS);
  useResultPreviewStore.getState().reset();
  useResultPreviewStore.getState().applyTierPreset(TIERS[1]); // Medium, 60%
  useEditorStore.getState().setCurrentPageId(PAGE);
  useEditorStore.getState().setSelectedLayerId("h1"); // a block of s1
  model.current = modelWith([
    { id: CAT_A, name: "About you", excluded: false },
    { id: CAT_B, name: "Industry", excluded: true },
  ]);
  seed();
});

afterEach(() => {
  cleanup();
  iframe.remove();
  vi.useRealTimers();
});

describe("PersonalizePopover · Who sees this?", () => {
  it("is closed until ◇ opens it, and starts on Everyone", () => {
    renderPopover();
    expect(screen.queryByRole("dialog")).toBeNull();

    open();
    expect(radio("Everyone").getAttribute("aria-checked")).toBe("true");
    expect(dialog().textContent).toContain("Shown to everyone");
    expect(within(dialog()).queryByRole("group", { name: "Score tiers" })).toBeNull();
  });

  it("Some visitors → tier chips build the rule, with a live status", () => {
    renderPopover();
    open();

    fireEvent.click(radio("Some visitors"));
    expect(rules()).toEqual({
      visibility: { mode: "tiers", score: { kind: "overall" }, tierIds: [] },
    });
    expect(dialog().textContent).toContain("No tiers picked, so nobody sees it");
    expect(dialog().textContent).toContain("Pick at least one tier");

    // By score level is the only method for now.
    expect(within(dialog()).getByRole("tab", { name: "By score level" }).getAttribute("aria-selected")).toBe("true");
    expect((within(dialog()).getByRole("tab", { name: /By audience/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(dialog()).getByRole("tab", { name: /Sign-up/ }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(tierChip("Low"));
    expect(rules()?.visibility).toEqual({ mode: "tiers", score: { kind: "overall" }, tierIds: [LOW] });
    expect(tierChip("Low").getAttribute("aria-pressed")).toBe("true");
    expect(dialog().textContent).toContain("Shown only to Low scorers");
    // Previewing Medium: this rule hides the section.
    expect(dialog().textContent).toContain("Hidden in this preview (Medium)");

    fireEvent.click(tierChip("High"));
    fireEvent.click(tierChip("Medium"));
    // Stored in tier order.
    expect(rules()?.visibility).toEqual({
      mode: "tiers",
      score: { kind: "overall" },
      tierIds: [LOW, MEDIUM, HIGH],
    });
    expect(dialog().textContent).toContain("Shown only to Low, Medium and High scorers");
    expect(dialog().textContent).toContain("Visible in this preview (Medium)");

    fireEvent.click(tierChip("High")); // toggles off
    expect(rules()?.visibility).toMatchObject({ tierIds: [LOW, MEDIUM] });

    // An edit autosaves like any other.
    expect(usePagesStore.getState().saveStatusByPageId[PAGE]).toBe("dirty");
  });

  it("the score select offers the overall score and scored categories only", () => {
    renderPopover();
    open();
    fireEvent.click(radio("Some visitors"));
    fireEvent.click(tierChip("Low"));

    const select = within(dialog()).getByLabelText("Score") as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual([
      "Overall score",
      "About you score",
    ]);

    fireEvent.change(select, { target: { value: `category:${CAT_A}` } });
    expect(rules()?.visibility).toEqual({
      mode: "tiers",
      score: { kind: "category", categoryId: CAT_A },
      tierIds: [LOW],
    });
    expect(dialog().textContent).toContain("Shown only to Low scorers in About you");
  });

  it("Everyone removes the rule; Some visitors brings the last one back", () => {
    renderPopover();
    open();
    fireEvent.click(radio("Some visitors"));
    fireEvent.click(tierChip("High"));

    fireEvent.click(radio("Everyone"));
    expect(rules()).toBeUndefined();
    expect(dialog().textContent).toContain("Shown to everyone");

    fireEvent.click(radio("Some visitors"));
    expect(rules()?.visibility).toEqual({
      mode: "tiers",
      score: { kind: "overall" },
      tierIds: [HIGH],
    });
  });

  it("Nobody hides the section from everyone", () => {
    renderPopover();
    open();
    fireEvent.click(radio("Nobody"));
    expect(rules()).toEqual({ visibility: { mode: "nobody" } });
    expect(dialog().textContent).toContain("Hidden from everyone");
    expect(dialog().textContent).toContain("It stays on the canvas while selected");
  });

  it("keeps a section's versions when its visibility changes", () => {
    const versions = { basedOn: { kind: "overall" as const }, byTier: { [LOW]: { blocks: {} } } };
    seed({ versions });
    renderPopover();
    open();
    fireEvent.click(radio("Nobody"));
    expect(rules()).toEqual({ versions, visibility: { mode: "nobody" } });
    fireEvent.click(radio("Everyone"));
    expect(rules()).toEqual({ versions });
  });

  it("flags a rule whose category can't be scored, and keeps it selected", () => {
    seed({
      visibility: {
        mode: "tiers",
        score: { kind: "category", categoryId: CAT_B }, // excluded
        tierIds: [LOW],
      },
    });
    renderPopover();
    open();

    expect(within(dialog()).getByRole("alert").textContent).toContain(
      "This score can't be calculated",
    );
    const select = within(dialog()).getByLabelText("Score") as HTMLSelectElement;
    expect(select.value).toBe(`category:${CAT_B}`);
    expect(select.selectedOptions[0].textContent).toBe("Industry score (excluded)");
    expect(select.selectedOptions[0].disabled).toBe(true);
  });

  it("chips write current tiers only, dropping tiers deleted since", () => {
    seed({
      visibility: { mode: "tiers", score: { kind: "overall" }, tierIds: ["tier_gone", LOW] },
    });
    renderPopover();
    open();
    fireEvent.click(tierChip("Medium"));
    expect(rules()?.visibility).toMatchObject({ tierIds: [LOW, MEDIUM] });
  });
});

describe("PersonalizePopover · lifecycle", () => {
  it("× closes it", () => {
    renderPopover();
    open();
    fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
    expect(useResultPreviewStore.getState().personalizeSectionId).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("stays open while the selection moves inside the section, and closes when it leaves", () => {
    renderPopover();
    open();
    act(() => useEditorStore.getState().setSelectedLayerId("s1"));
    expect(screen.queryByRole("dialog")).not.toBeNull();

    act(() => useEditorStore.getState().setSelectedLayerId("h2")); // another section
    expect(useResultPreviewStore.getState().personalizeSectionId).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes when its section is deleted", () => {
    renderPopover();
    open();
    act(() => usePagesStore.getState().deleteLayer(PAGE, "s1"));
    expect(useResultPreviewStore.getState().personalizeSectionId).toBeNull();
  });

  it("closes on a page change and when unmounted", () => {
    const { rerender, unmount } = renderPopover();
    open();
    rerender(
      h(PersonalizePopover, {
        pageId: "other",
        iframeElement: iframe,
        containerElement: null,
        zoom: 100,
      }),
    );
    expect(useResultPreviewStore.getState().personalizeSectionId).toBeNull();

    open();
    unmount();
    expect(useResultPreviewStore.getState().personalizeSectionId).toBeNull();
  });
});

describe("usePersonalizeToggle (toolbar ◇)", () => {
  it("toggles its section's popover and reports existing rules", () => {
    const { result } = renderHook(() => usePersonalizeToggle("s1"));
    expect(result.current).toMatchObject({ open: false, personalized: false });

    act(() => result.current.toggle());
    expect(useResultPreviewStore.getState().personalizeSectionId).toBe("s1");
    expect(result.current.open).toBe(true);

    act(() =>
      usePagesStore
        .getState()
        .updateLayer(PAGE, "s1", { personalization: { visibility: { mode: "nobody" } } }),
    );
    expect(result.current.personalized).toBe(true);

    act(() => result.current.toggle());
    expect(useResultPreviewStore.getState().personalizeSectionId).toBeNull();
  });

  it("switches the popover to another section rather than closing it", () => {
    act(() => useResultPreviewStore.getState().setPersonalizeSectionId("s2"));
    const { result } = renderHook(() => usePersonalizeToggle("s1"));
    act(() => result.current.toggle());
    expect(useResultPreviewStore.getState().personalizeSectionId).toBe("s1");
  });
});

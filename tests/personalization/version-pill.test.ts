// @vitest-environment jsdom
/**
 * The REAL version pill (spec §8) over the REAL pages, preview, editor and
 * score-tiers stores: when it shows, what it says, and the peek. Its
 * imperative positioning needs real layout and is checked in the browser.
 *
 * jsdom has no layout: the pill is never positioned (it stays
 * `display: none`) and the menu's "hide while the pill is detached" styling
 * always applies, so every query passes `hidden: true`.
 */
import "../file-manager/jsdom-polyfills";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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

import { VersionPill } from "@/app/(main)/campaign/[campaignId]/edit/_components/result/VersionPill";
import { DEFAULT_VERSION } from "@/lib/personalization";
import { useEditorStore } from "@/stores/editor/useEditorStore";
import { usePagesStore } from "@/stores/editor/usePagesStore";
import { useResultPreviewStore } from "@/stores/editor/useResultPreviewStore";
import { useScoreTiersStore } from "@/stores/editor/useScoreTiersStore";
import type { SectionPersonalization } from "@/types/funnel";
import { HIGH, LOW, MEDIUM, TIERS, heading, page, section } from "./fixtures";

const PAGE = "result";
const [LOW_TIER, MEDIUM_TIER] = TIERS;

function seed(personalization?: SectionPersonalization) {
  usePagesStore
    .getState()
    .hydrateFromBootstrap(
      [{ id: PAGE, pageType: "result_page" } as never],
      [{ page_id: PAGE, layers: page(section("s1", [heading("h1", "Hello")], personalization)) } as never],
    );
}

const withVersions = (...tierIds: string[]): SectionPersonalization => ({
  versions: {
    basedOn: { kind: "overall" },
    byTier: Object.fromEntries(tierIds.map((id) => [id, { blocks: {} }])),
  },
});

function renderPill(props: { sectionId?: string | null; hidden?: boolean } = {}) {
  const element = (p: typeof props) =>
    h("div", null, h(VersionPill, { sectionId: "s1", hidden: false, ...p }));
  const view = render(element(props));
  return { ...view, rerenderPill: (p: typeof props) => view.rerender(element(p)) };
}

const pill = () => screen.getByRole("button", { hidden: true, name: /^Version:/ });
const noPill = () => expect(screen.queryByRole("button", { hidden: true })).toBeNull();
const openMenu = () => fireEvent.keyDown(pill(), { key: "Enter" });
const menu = () => screen.getByRole("menu", { hidden: true });
const item = (name: string) =>
  within(menu()).getByRole("menuitemradio", { hidden: true, name: new RegExp(`^${name}`) });
const peek = () => useResultPreviewStore.getState().peek;

beforeEach(() => {
  useScoreTiersStore.getState().hydrateFromBootstrap(TIERS);
  useResultPreviewStore.getState().reset();
  useResultPreviewStore.getState().applyTierPreset(MEDIUM_TIER);
  useEditorStore.getState().setCurrentPageId(PAGE);
});

afterEach(() => {
  cleanup();
});

describe("VersionPill", () => {
  it("appears only once some tier has a version of its own", () => {
    seed();
    const { rerenderPill } = renderPill();
    noPill();

    act(() => seed({ versions: { basedOn: { kind: "overall" }, byTier: {} } }));
    rerenderPill({});
    noPill();

    act(() => seed(withVersions(LOW)));
    rerenderPill({});
    expect(pill()).toBeTruthy();

    rerenderPill({ sectionId: null });
    noPill();
  });

  it("names the version on the canvas and counts the versions", () => {
    seed(withVersions(LOW));
    renderPill();
    expect(pill().textContent).toContain("Everyone else"); // Medium follows the default
    expect(pill().textContent).toContain("2 versions");

    act(() => useResultPreviewStore.getState().applyTierPreset(LOW_TIER));
    expect(pill().textContent).toContain("Low");
    expect(pill().textContent).not.toContain("Everyone else");

    act(() => seed(withVersions(LOW, MEDIUM, HIGH)));
    expect(pill().textContent).toContain("3 versions"); // nobody gets the default any more
  });

  it("peeks at a version without changing the preview; closing reverts", () => {
    seed(withVersions(LOW));
    renderPill();
    openMenu();

    expect(item("Everyone else").textContent).toContain("Seen by Medium, High");
    expect(item("Low").textContent).toContain("Seen by Low");
    expect(item("Everyone else").getAttribute("aria-checked")).toBe("true");

    fireEvent.click(item("Low"));
    expect(peek()).toEqual({ sectionId: "s1", version: LOW });
    expect(useResultPreviewStore.getState().overall).toBe(60); // preview unchanged
    expect(item("Low").getAttribute("aria-checked")).toBe("true"); // still open
    expect(pill().textContent).toContain("Peeking");

    // The version the preview shows anyway ends the peek.
    fireEvent.click(item("Everyone else"));
    expect(peek()).toBeNull();
    expect(pill().textContent).toContain("2 versions");

    fireEvent.click(item("Low"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu", { hidden: true })).toBeNull();
    expect(peek()).toBeNull();
  });

  it("ends its peek when hidden, when the section changes and when unmounted", () => {
    seed(withVersions(LOW));
    const { rerenderPill, unmount } = renderPill();

    act(() => useResultPreviewStore.getState().setPeek({ sectionId: "s1", version: LOW }));
    rerenderPill({ hidden: true });
    expect(peek()).toBeNull();

    rerenderPill({ hidden: false });
    act(() => useResultPreviewStore.getState().setPeek({ sectionId: "s1", version: LOW }));
    rerenderPill({ sectionId: "s2" });
    expect(peek()).toBeNull();

    rerenderPill({ sectionId: "s1" });
    act(() => useResultPreviewStore.getState().setPeek({ sectionId: "s1", version: LOW }));
    unmount();
    expect(peek()).toBeNull();
  });

  it("leaves other sections' peeks alone", () => {
    seed(withVersions(LOW));
    const { unmount } = renderPill();
    act(() =>
      useResultPreviewStore.getState().setPeek({ sectionId: "elsewhere", version: DEFAULT_VERSION }),
    );
    unmount();
    expect(peek()).toEqual({ sectionId: "elsewhere", version: DEFAULT_VERSION });
  });
});

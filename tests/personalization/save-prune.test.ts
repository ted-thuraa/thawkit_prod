/**
 * The autosave sends personalization pruned for the page's type (only the
 * PAYLOAD: the store keeps its own tree, whose reference the save's
 * "unchanged" check relies on). The server sanitizes again on its side.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { savePageLayersAction } = vi.hoisted(() => ({
  savePageLayersAction: vi.fn(async (..._args: unknown[]) => ({
    success: true as const,
    data: { savedAt: new Date().toISOString() },
  })),
}));

vi.mock("@/lib/auth/auth", () => ({ auth: {}, getServerSession: vi.fn() }));
vi.mock("@/actions/editor/editor-actions", () => ({
  createPageAction: vi.fn(),
  deletePageAction: vi.fn(),
  duplicatePageAction: vi.fn(),
  savePageLayersAction,
}));
vi.mock("@/stores/editor/useComponentsStore", () => ({
  triggerThumbnailGeneration: vi.fn(),
  useComponentsStore: { getState: () => ({}) },
}));
vi.mock("@/stores/editor/useEditorBootstrapStore", () => ({
  useEditorBootstrapStore: { getState: () => ({ campaignId: "c1" }) },
}));
vi.mock("@/lib/editor/editor-read-api", () => ({ pagesReadApi: {} }));

import { usePagesStore } from "@/stores/editor/usePagesStore";
import type { Layer, PageType, SectionPersonalization } from "@/types/funnel";
import { LOW, div, find, heading, page, section } from "./fixtures";

const RULE: SectionPersonalization = {
  visibility: { mode: "tiers", score: { kind: "overall" }, tierIds: [LOW] },
};

/** A personalized section, plus personalization on a nested div (never honoured). */
const tree = (): Layer[] =>
  page(
    section("s1", [div("inner", [heading("h1", "Hi")], { personalization: RULE })], RULE),
  );

function seed(pageType: PageType | undefined) {
  usePagesStore
    .getState()
    .hydrateFromBootstrap(
      [{ id: "p", ...(pageType ? { pageType } : {}) } as never],
      [{ page_id: "p", layers: tree() } as never],
    );
}

async function saveAfterEdit(): Promise<Layer[]> {
  usePagesStore.getState().updateLayer("p", "h1", { customName: "Edited" });
  await vi.runAllTimersAsync();
  expect(savePageLayersAction).toHaveBeenCalledTimes(1);
  return savePageLayersAction.mock.calls[0][2] as Layer[];
}

beforeEach(() => {
  vi.useFakeTimers();
  savePageLayersAction.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("autosave prunes personalization in the payload", () => {
  it("result page: keeps section rules, drops them anywhere else", async () => {
    seed("result_page");
    const saved = await saveAfterEdit();
    expect(find(saved, "s1")!.personalization).toEqual(RULE);
    expect(find(saved, "inner")!.personalization).toBeUndefined();
  });

  it("any other page: drops every rule", async () => {
    seed("normal_page");
    const saved = await saveAfterEdit();
    expect(find(saved, "s1")!.personalization).toBeUndefined();
    expect(find(saved, "inner")!.personalization).toBeUndefined();
  });

  it("leaves the store's tree alone, so the page is clean after the save", async () => {
    seed("normal_page");
    await saveAfterEdit();
    const layers = usePagesStore.getState().pagesByPageId.p.layers;
    expect(find(layers, "s1")!.personalization).toEqual(RULE); // inert until reload
    expect(usePagesStore.getState().saveStatusByPageId.p).toBeUndefined();
  });

  it("an unknown page type sends the tree untouched (the server prunes)", async () => {
    seed(undefined);
    const saved = await saveAfterEdit();
    expect(saved).toBe(usePagesStore.getState().pagesByPageId.p.layers);
  });
});

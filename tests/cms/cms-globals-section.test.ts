// @vitest-environment jsdom
/**
 * G6 at the UI layer: the Globals section is addressed by the URL
 * (/edit/cms/globals), not by transient store state. REAL CmsContentEditor +
 * REAL CollectionsSidebar + REAL useCampaignEditorUrl + REAL stores over the
 * same in-memory router as cms-editor-navigation.test.ts.
 */
import "../file-manager/jsdom-polyfills";
import { createElement as h, useSyncExternalStore } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = { url: "/campaign/camp_1/edit/cms", history: [] as Array<{ kind: string; url: string }> };
  const set = (kind: string, url: string) => {
    state.url = url;
    state.history.push({ kind, url });
    listeners.forEach((l) => l());
  };
  return { state, set, subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)), get: () => state.url };
});

vi.mock("next/navigation", () => {
  const snapshot = () => nav.get();
  const useUrl = () => useSyncExternalStore(nav.subscribe, snapshot, snapshot);
  return {
    usePathname: () => new URL(useUrl(), "http://x").pathname,
    useSearchParams: () => new URL(useUrl(), "http://x").searchParams,
    useRouter: () => ({
      push: (u: string) => nav.set("push", u),
      replace: (u: string) => nav.set("replace", u),
      back: () => {},
      prefetch: () => {},
    }),
  };
});

const { read, globalsApi, toast } = vi.hoisted(() => ({
  read: {
    getItems: vi.fn(), searchItems: vi.fn(), getFields: vi.fn(), getItemById: vi.fn(),
    getItemSlugs: vi.fn(), getAllFields: vi.fn(), getReferencedItemsBatch: vi.fn(), refresh: vi.fn(),
  },
  globalsApi: { getAll: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), getUsage: vi.fn() },
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), message: vi.fn() }),
}));

vi.mock("@/lib/auth/auth", () => ({ auth: {}, getServerSession: vi.fn() }));
vi.mock("@/lib/editor/editor-read-api", () => ({
  collectionsReadApi: new Proxy(read, { get: (t, k) => (t as never)[k] }),
  assetsReadApi: { fetchPage: vi.fn(), getByIds: vi.fn(), getFolders: vi.fn() },
  pagesReadApi: { getLayers: vi.fn() },
  callEditorAction: vi.fn(),
}));
vi.mock("@/lib/editor/editor-collection-write-api", () => ({
  collectionsWriteApi: new Proxy({}, { get: () => vi.fn() }),
}));
vi.mock("@/lib/editor/editor-global-write-api", () => ({
  globalVariablesActionsApi: {
    getAll: (...a: unknown[]) => globalsApi.getAll(...a),
    create: (...a: unknown[]) => globalsApi.create(...a),
    update: (...a: unknown[]) => globalsApi.update(...a),
    delete: (...a: unknown[]) => globalsApi.delete(...a),
    getUsage: (...a: unknown[]) => globalsApi.getUsage(...a),
  },
}));
vi.mock("@/lib/editor/editor-asset-write-api", () => ({
  assetsWriteApi: {}, assetFoldersApi: {}, assetsApi: {},
}));
vi.mock("@/lib/assets/uploadthing-client", () => ({
  useUploadThing: () => ({ startUpload: vi.fn(), isUploading: false }),
}));
vi.mock("sonner", () => ({ toast }));
// Heavy children that are not under test (vi.mock is hoisted, so no loop).
vi.mock("@/app/(main)/campaign/[campaignId]/edit/_components/CMS/CollectionItemSheet", () => ({ default: () => null }));
vi.mock("@/app/(main)/campaign/[campaignId]/edit/_components/CMS/FieldFormDialog", () => ({ default: () => null }));
vi.mock("@/app/(main)/campaign/[campaignId]/edit/_components/FieldsDropdown", () => ({ default: () => null }));
vi.mock("@/app/(main)/campaign/[campaignId]/edit/_components/ColorFieldInput", () => ({ default: () => null }));
vi.mock("@/app/(main)/campaign/[campaignId]/edit/_components/CMS/CollectionLinkFieldInput", () => ({ default: () => null }));
vi.mock("@/app/(main)/campaign/[campaignId]/edit/_components/RichTextEditor", () => ({ default: () => null }));
vi.mock("@/app/(main)/campaign/[campaignId]/edit/_components/RichTextEditorSheet", () => ({ default: () => null }));
vi.mock("@/app/(main)/campaign/[campaignId]/edit/_components/AssetFieldCard", () => ({ default: () => null }));

import CmsContentEditor from "@/app/(main)/campaign/[campaignId]/edit/_components/CMS/cmsContentEditor";
import CollectionsSidebar from "@/app/(main)/campaign/[campaignId]/edit/_components/CMS/collectionsSidebar";
import { useCollectionsStore } from "@/stores/editor/useCollectionsStore";
import { useGlobalsStore } from "@/stores/editor/useGlobalsStore";
import type { Collection, GlobalVariable } from "@/types/funnel";

const CAMP = "camp_1";
const COL_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const url = (path = "") => `/campaign/${CAMP}/edit/cms${path}`;

const collection = (id: string, name: string, order: number): Collection => ({
  id, name, uuid: id, order, sorting: null, created_at: "", updated_at: "", deleted_at: null,
  is_published: false, draft_items_count: 0, has_published_version: false,
});
const global = (id: string, name: string): GlobalVariable => ({
  id, name, key: null, type: "text", value: `v-${name}`, data: {}, order: 0,
  is_published: false, created_at: "", updated_at: "", deleted_at: null,
});

const mount = () =>
  render(
    h("div", null, h(CollectionsSidebar, { campaignId: CAMP }), h(CmsContentEditor, { campaignId: CAMP })),
  );
const globalsButton = () => screen.getByRole("button", { name: /global variables/i });

beforeEach(() => {
  nav.state.url = url();
  nav.state.history = [];
  for (const fn of [...Object.values(read), ...Object.values(globalsApi), toast, toast.error, toast.success]) fn.mockReset();
  read.getItems.mockResolvedValue({ data: { items: [], total: 0 } });
  read.getFields.mockResolvedValue({ data: [] });
  read.getItemSlugs.mockResolvedValue({ data: {} });
  read.getReferencedItemsBatch.mockResolvedValue({ data: {} });
  // The manager (re)loads on mount, so the adapter must serve the same list.
  globalsApi.getAll.mockResolvedValue({ data: [global("g1", "Brand name")] });
  useGlobalsStore.getState().reset();
  useGlobalsStore.setState({ globals: [global("g1", "Brand name")] });
  useCollectionsStore.setState({
    collections: [collection(COL_A, "Posts", 0)],
    fields: { [COL_A]: [] }, items: { [COL_A]: [] }, itemsTotalCount: { [COL_A]: 0 },
    lastItemsQuery: { [COL_A]: { page: 1, limit: 25 } },
    selectedCollectionId: null, crossCollectionSlugs: {}, isLoading: false, error: null,
  });
});
afterEach(cleanup);

describe("G6 — the Globals section lives in the URL", () => {
  it("/cms/globals renders the globals manager, not a collection", async () => {
    nav.state.url = url("/globals");
    mount();
    expect(await screen.findByText("Brand name")).toBeTruthy();
    expect(useCollectionsStore.getState().selectedCollectionId).toBeNull();
  });

  it("/cms/globals is not an unknown collection: no toast, no redirect", async () => {
    nav.state.url = url("/globals");
    mount();
    await screen.findByText("Brand name");
    await act(async () => {});
    expect(toast.error).not.toHaveBeenCalled();
    expect(nav.state.history).toEqual([]);
    expect(nav.state.url).toBe(url("/globals"));
  });

  it("the sidebar button navigates to /cms/globals (push, so Back returns)", async () => {
    nav.state.url = url(`/${COL_A}`);
    mount();
    await waitFor(() => expect(globalsButton().getAttribute("aria-current")).toBeNull());
    fireEvent.click(globalsButton());
    expect(nav.state.history.at(-1)).toEqual({ kind: expect.stringMatching(/push|replace/), url: url("/globals") });
    expect(await screen.findByText("Brand name")).toBeTruthy();
    expect(globalsButton().getAttribute("aria-current")).toBe("page");
  });

  it("a reload (fresh mount, empty section state) keeps the Globals section", async () => {
    nav.state.url = url("/globals");
    const first = mount();
    await screen.findByText("Brand name");
    first.unmount();
    useCollectionsStore.getState().reset?.();
    useGlobalsStore.setState({ globals: [global("g1", "Brand name")] });
    mount();
    expect(await screen.findByText("Brand name")).toBeTruthy();
    expect(globalsButton().getAttribute("aria-current")).toBe("page");
    expect(nav.state.url).toBe(url("/globals"));
  });

  it("selecting a collection afterwards leaves the Globals section", async () => {
    nav.state.url = url("/globals");
    mount();
    await screen.findByText("Brand name");
    act(() => nav.set("push", url(`/${COL_A}`)));
    await waitFor(() => expect(globalsButton().getAttribute("aria-current")).toBeNull());
    expect(screen.queryByText("Brand name")).toBeNull();
    expect(useCollectionsStore.getState().selectedCollectionId).toBe(COL_A);
  });

  it("the Globals button is not marked current on a collection page", async () => {
    nav.state.url = url(`/${COL_A}`);
    mount();
    await waitFor(() => expect(useCollectionsStore.getState().selectedCollectionId).toBe(COL_A));
    expect(globalsButton().getAttribute("aria-current")).toBeNull();
  });
});

// Phase 4: the bootstrap carries globals, the asset preload sees the assets
// they reference, and a failed globals section degrades without breaking the
// editor.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/auth", () => ({ auth: {}, getServerSession: vi.fn() }));
vi.mock("@/lib/editor/editor-read-api", () => ({
  assetsReadApi: { fetchPage: vi.fn(), getByIds: vi.fn(), getFolders: vi.fn() },
}));
vi.mock("@/lib/editor/editor-asset-write-api", () => ({
  assetsWriteApi: { delete: vi.fn() },
  assetFoldersApi: { create: vi.fn(), update: vi.fn() },
  assetsApi: { createSvg: vi.fn(), getFolderCounts: vi.fn(), getUsage: vi.fn() },
}));
const getAll = vi.fn();
vi.mock("@/lib/editor/editor-global-write-api", () => ({
  globalVariablesActionsApi: { getAll: (...a: unknown[]) => getAll(...a), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
}));

import { collectReferencedAssetIds } from "@/lib/editor/bootstrap/collect-asset-ids";
import { hydrateEditorStores } from "@/stores/editor/hydrate-editor-stores";
import { useEditorBootstrapStore } from "@/stores/editor/useEditorBootstrapStore";
import { useGlobalsStore } from "@/stores/editor/useGlobalsStore";
import type { EditorBootstrapContext } from "@/lib/editor/resolve-editor-bootstrap";
import type { BootstrapSection } from "@/lib/editor/bootstrap/types";
import type { GlobalVariable } from "@/types/funnel";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const PAGE = "44444444-4444-4444-8444-444444444444";

const sources = (globals: Array<{ type: GlobalVariable["type"]; value: string | null; data?: unknown }>) =>
  ({ json: [], fields: {}, items: {}, globals }) as Parameters<typeof collectReferencedAssetIds>[0];

describe("collectReferencedAssetIds → globals", () => {
  it("picks up an image global's asset id", () => {
    expect(collectReferencedAssetIds(sources([{ type: "image", value: A }]))).toEqual([A]);
  });

  it("picks up the asset behind an asset-link global, but not a page link", () => {
    const assetLink = JSON.stringify({ type: "asset", asset: { id: B } });
    const pageLink = JSON.stringify({ type: "page", page: { id: PAGE } });
    const ids = collectReferencedAssetIds(
      sources([
        { type: "link", value: assetLink },
        { type: "link", value: pageLink },
      ]),
    );
    expect(ids).toEqual([B]);
  });

  it("ignores values that cannot reference an asset, whatever they look like", () => {
    // A text global that merely CONTAINS a uuid is not an asset reference.
    const ids = collectReferencedAssetIds(
      sources([
        { type: "text", value: A },
        { type: "rich_text", value: `{"type":"doc","asset_id":"${B}"}` },
        { type: "number", value: "12" },
        { type: "color", value: "#fff" },
      ]),
    );
    expect(ids).toEqual([]);
  });

  it("is defensive about null, empty, malformed and non-uuid values", () => {
    expect(
      collectReferencedAssetIds(
        sources([
          { type: "image", value: null },
          { type: "image", value: "" },
          { type: "image", value: "https://cdn.example.com/x.png" },
          { type: "image", value: "not-a-uuid" },
          { type: "link", value: "{not json" },
          { type: "link", value: "null" },
          { type: "link", value: JSON.stringify({ type: "asset", asset: { id: "legacy-id" } }) },
        ]),
      ),
    ).toEqual([]);
  });

  it("de-duplicates, lower-cases, and merges with ids found elsewhere", () => {
    const ids = collectReferencedAssetIds({
      json: [{ type: "asset", data: { asset_id: A } }],
      fields: {},
      items: {},
      globals: [
        { type: "image", value: A.toUpperCase() },
        { type: "image", value: C },
      ],
    });
    expect([...ids].sort()).toEqual([A, C].sort());
  });

  it("scans a global's free-form data with the structural rules", () => {
    expect(
      collectReferencedAssetIds(sources([{ type: "text", value: "x", data: { image: { asset_id: B } } }])),
    ).toEqual([B]);
  });

  it("still works for callers that pass no globals", () => {
    expect(collectReferencedAssetIds({ json: [], fields: {}, items: {} })).toEqual([]);
  });
});

const g = (id: string): GlobalVariable => ({
  id, name: id, key: null, type: "text", value: "v", data: {}, order: 0, is_published: false,
  created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z", deleted_at: null,
});

const payload = (globals: BootstrapSection<GlobalVariable[]>): EditorBootstrapContext =>
  ({
    campaign: { id: "camp_1" },
    funnel: { id: "funnel_1" },
    pages: [],
    pageLayers: [],
    components: [],
    layerStyles: [],
    assets: { status: "error", error: "skipped in test" },
    collections: { status: "error", error: "skipped in test" },
    globals,
    scoreTiers: [],
    generatedAt: "2026-01-01T00:00:00.000Z",
  }) as unknown as EditorBootstrapContext;

beforeEach(() => {
  getAll.mockReset();
  useGlobalsStore.getState().reset();
});

describe("hydrateEditorStores → globals section", () => {
  it("hydrates the store and marks it loaded, so the manager does not refetch", () => {
    hydrateEditorStores(payload({ status: "ready", data: [g("a"), g("b")] }));

    expect(useGlobalsStore.getState()).toMatchObject({ hasLoaded: true, loadError: null, isLoading: false });
    expect(useGlobalsStore.getState().globals.map((x) => x.id)).toEqual(["a", "b"]);
    expect(useEditorBootstrapStore.getState().sectionErrors.globals).toBeUndefined();
  });

  it("an empty funnel is a loaded, empty list (not an error, not 'not loaded')", () => {
    hydrateEditorStores(payload({ status: "ready", data: [] }));
    expect(useGlobalsStore.getState()).toMatchObject({ globals: [], hasLoaded: true, loadError: null });
  });

  it("records a failed section: store stays not-loaded with the reason, and the section is reported", () => {
    hydrateEditorStores(payload({ status: "error", error: "Failed to load globals." }));

    expect(useGlobalsStore.getState()).toMatchObject({ globals: [], hasLoaded: false, loadError: "Failed to load globals." });
    expect(useEditorBootstrapStore.getState().sectionErrors.globals).toBe("Failed to load globals.");
    // The rest of the editor still comes up.
    expect(useEditorBootstrapStore.getState().status).toBe("ready");
  });

  it("a failed section can be recovered by the manager's on-open load", async () => {
    hydrateEditorStores(payload({ status: "error", error: "Failed to load globals." }));
    getAll.mockResolvedValue({ data: [g("late")] });

    await useGlobalsStore.getState().loadGlobals();

    expect(useGlobalsStore.getState()).toMatchObject({ hasLoaded: true, loadError: null });
    expect(useGlobalsStore.getState().globals.map((x) => x.id)).toEqual(["late"]);
  });
});

describe("useGlobalsStore.setLoadError", () => {
  it("abandons an in-flight request that began before the failure was recorded", async () => {
    let resolve!: (v: unknown) => void;
    getAll.mockReturnValue(new Promise((r) => (resolve = r)));
    const pending = useGlobalsStore.getState().loadGlobals();

    useGlobalsStore.getState().setLoadError("boom");
    resolve({ data: [g("stale")] });
    await pending;

    expect(useGlobalsStore.getState()).toMatchObject({ globals: [], hasLoaded: false, isLoading: false, loadError: "boom" });
  });

  it("a later load is not deduped onto the abandoned request", async () => {
    let resolveOld!: (v: unknown) => void;
    getAll.mockReturnValueOnce(new Promise((r) => (resolveOld = r)));
    void useGlobalsStore.getState().loadGlobals();
    useGlobalsStore.getState().setLoadError("boom");

    getAll.mockResolvedValueOnce({ data: [g("fresh")] });
    await useGlobalsStore.getState().loadGlobals();
    resolveOld({ data: [g("stale")] });
    await Promise.resolve();

    expect(getAll).toHaveBeenCalledTimes(2);
    expect(useGlobalsStore.getState().globals.map((x) => x.id)).toEqual(["fresh"]);
  });
});

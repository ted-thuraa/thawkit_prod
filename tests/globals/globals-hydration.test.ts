// Entering a campaign must never inherit the previous campaign's global
// variables (a module-singleton store survives client-side navigation).
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/auth", () => ({ auth: {}, getServerSession: vi.fn() }));
// Same edge as the manager test: the assets store would otherwise import the
// UploadThing server module, which validates production env vars on load.
vi.mock("@/lib/editor/editor-read-api", () => ({
  assetsReadApi: { fetchPage: vi.fn(), getByIds: vi.fn(), getFolders: vi.fn() },
}));
vi.mock("@/lib/editor/editor-asset-write-api", () => ({
  assetsWriteApi: { delete: vi.fn() },
  assetFoldersApi: { create: vi.fn(), update: vi.fn() },
  assetsApi: { createSvg: vi.fn(), getFolderCounts: vi.fn(), getUsage: vi.fn() },
}));
vi.mock("@/lib/editor/editor-global-write-api", () => ({
  globalVariablesActionsApi: { getAll: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
}));

import { hydrateEditorStores } from "@/stores/editor/hydrate-editor-stores";
import { useGlobalsStore } from "@/stores/editor/useGlobalsStore";
import type { EditorBootstrapContext } from "@/lib/editor/resolve-editor-bootstrap";
import type { BootstrapSection } from "@/lib/editor/bootstrap/types";
import type { GlobalVariable } from "@/types/funnel";

const global = (id: string): GlobalVariable => ({
  id, name: id, key: null, type: "text", value: "v", data: {}, order: 0, is_published: false,
  created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z", deleted_at: null,
});

const bootstrap = (
  campaignId: string,
  globals: GlobalVariable[] | BootstrapSection<GlobalVariable[]> = [],
): EditorBootstrapContext =>
  ({
    campaign: { id: campaignId },
    funnel: { id: `funnel_${campaignId}` },
    pages: [],
    pageLayers: [],
    components: [],
    layerStyles: [],
    assets: { status: "error", error: "skipped in test" },
    collections: { status: "error", error: "skipped in test" },
    globals: Array.isArray(globals) ? { status: "ready", data: globals } : globals,
    scoreTiers: [],
    generatedAt: "2026-01-01T00:00:00.000Z",
  }) as unknown as EditorBootstrapContext;

beforeEach(() => useGlobalsStore.getState().reset());

describe("hydrateEditorStores → globals store", () => {
  it("never carries the previous campaign's globals into the next one", () => {
    hydrateEditorStores(bootstrap("camp_A", [global("from-campaign-A")]));
    expect(useGlobalsStore.getState().globals.map((g) => g.id)).toEqual(["from-campaign-A"]);

    hydrateEditorStores(bootstrap("camp_B", [global("from-campaign-B")])); // navigate

    expect(useGlobalsStore.getState().globals.map((g) => g.id)).toEqual(["from-campaign-B"]);
  });

  it("drops the previous campaign's globals when the new bootstrap's globals failed", () => {
    hydrateEditorStores(bootstrap("camp_A", [global("from-campaign-A")]));

    hydrateEditorStores(bootstrap("camp_B", { status: "error", error: "Failed to load globals." }));

    expect(useGlobalsStore.getState()).toMatchObject({
      globals: [],
      hasLoaded: false,
      isLoading: false,
      loadError: "Failed to load globals.",
    });
  });

  it("is idempotent for the same campaign (StrictMode double effect)", () => {
    const payload = bootstrap("camp_A", [global("g1")]);
    hydrateEditorStores(payload);
    hydrateEditorStores(payload);
    expect(useGlobalsStore.getState()).toMatchObject({ hasLoaded: true, loadError: null });
    expect(useGlobalsStore.getState().globals).toHaveLength(1);
  });
});

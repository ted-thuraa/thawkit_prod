// Wiring + campaign-switch safety of the Global Variables client adapter.
// The server actions are mocked; the shared `callEditorAction` runner and the
// bootstrap store are real.
import { beforeEach, describe, expect, it, vi } from "vitest";

const actions = {
  listGlobalVariablesAction: vi.fn(),
  createGlobalVariableAction: vi.fn(),
  updateGlobalVariableAction: vi.fn(),
  deleteGlobalVariableAction: vi.fn(),
  getGlobalUsageAction: vi.fn(),
};
vi.mock("@/actions/editor/global-actions", () => ({
  listGlobalVariablesAction: (...a: unknown[]) => actions.listGlobalVariablesAction(...a),
  createGlobalVariableAction: (...a: unknown[]) => actions.createGlobalVariableAction(...a),
  updateGlobalVariableAction: (...a: unknown[]) => actions.updateGlobalVariableAction(...a),
  deleteGlobalVariableAction: (...a: unknown[]) => actions.deleteGlobalVariableAction(...a),
  getGlobalUsageAction: (...a: unknown[]) => actions.getGlobalUsageAction(...a),
}));
// editor-read-api imports the read actions; they are irrelevant here.
vi.mock("@/actions/editor/editor-read-actions", () => ({
  fetchAssetsPageAction: vi.fn(),
  getAssetFoldersAction: vi.fn(),
  getAssetsByIdsAction: vi.fn(),
  getCollectionFieldsAction: vi.fn(),
  getCollectionItemByIdAction: vi.fn(),
  getCollectionItemsAction: vi.fn(),
  getPageLayersAction: vi.fn(),
  getItemSlugsAction: vi.fn(),
  getReferencedItemsBatchAction: vi.fn(),
  refreshCollectionsAction: vi.fn(),
}));

import { globalVariablesActionsApi as api } from "@/lib/editor/editor-global-write-api";
import { useEditorBootstrapStore } from "@/stores/editor/useEditorBootstrapStore";

const G = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  for (const fn of Object.values(actions)) fn.mockReset();
  useEditorBootstrapStore.setState({ campaignId: "camp_1" });
});

describe("globalVariablesActionsApi", () => {
  it("passes the current campaign id and the payload to each action", async () => {
    actions.listGlobalVariablesAction.mockResolvedValue({ success: true, data: [] });
    actions.createGlobalVariableAction.mockResolvedValue({ success: true, data: { id: G } });
    actions.updateGlobalVariableAction.mockResolvedValue({ success: true, data: { id: G } });
    actions.deleteGlobalVariableAction.mockResolvedValue({ success: true, data: { id: G } });

    expect(await api.getAll()).toEqual({ data: [] });
    expect(await api.create({ name: "A", type: "text", value: "x" })).toEqual({ data: { id: G } });
    expect(await api.update(G, { value: "y" })).toEqual({ data: { id: G } });
    expect(await api.delete(G)).toEqual({ data: { id: G } });

    expect(actions.listGlobalVariablesAction).toHaveBeenCalledWith("camp_1");
    expect(actions.createGlobalVariableAction).toHaveBeenCalledWith("camp_1", { name: "A", type: "text", value: "x" });
    expect(actions.updateGlobalVariableAction).toHaveBeenCalledWith("camp_1", G, { value: "y" });
    expect(actions.deleteGlobalVariableAction).toHaveBeenCalledWith("camp_1", G);
  });

  it("getUsage passes the campaign id and returns the usage", async () => {
    const usage = { pages: [{ id: "p1", name: "Landing" }], components: [], total: 1 };
    actions.getGlobalUsageAction.mockResolvedValue({ success: true, data: usage });
    expect(await api.getUsage(G)).toEqual({ data: usage });
    expect(actions.getGlobalUsageAction).toHaveBeenCalledWith("camp_1", G);

    actions.getGlobalUsageAction.mockResolvedValue({ success: false, error: "Global variable not found." });
    expect(await api.getUsage(G)).toEqual({ error: "Global variable not found." });
  });

  it("turns a failure result into { error } and never throws", async () => {
    actions.createGlobalVariableAction.mockResolvedValue({ success: false, error: "A global variable named “A” already exists." });
    expect(await api.create({ name: "A", type: "text" })).toEqual({ error: "A global variable named “A” already exists." });

    actions.listGlobalVariablesAction.mockRejectedValue(new Error("Failed to fetch"));
    expect(await api.getAll()).toEqual({ error: "Failed to fetch" });
  });

  it("refuses to run before the editor knows its campaign", async () => {
    useEditorBootstrapStore.setState({ campaignId: null });
    expect(await api.getAll()).toEqual({ error: "The editor is still loading." });
    expect(actions.listGlobalVariablesAction).not.toHaveBeenCalled();
  });

  it("drops a result that arrives after the editor switched campaigns", async () => {
    let release!: (v: unknown) => void;
    actions.listGlobalVariablesAction.mockReturnValue(new Promise((r) => (release = r)));
    const settled = vi.fn();
    api.getAll().then(settled);

    useEditorBootstrapStore.setState({ campaignId: "camp_2" });
    release({ success: true, data: [{ id: "stale-from-camp_1" }] });
    await new Promise((r) => setTimeout(r, 20));

    expect(settled).not.toHaveBeenCalled(); // never resolves: stale data can't reach the store
  });
});

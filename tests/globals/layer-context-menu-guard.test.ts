// @vitest-environment jsdom
/**
 * "Create component" on a layer that binds a funnel global is refused with an
 * explanation (G19). REAL LayerContextMenu + REAL stores; the heavy dialogs
 * and the network edges are stubbed.
 */
import "../file-manager/jsdom-polyfills";
import { createElement as h } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { toast, dialogProps } = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), message: vi.fn() }),
  dialogProps: { current: null as null | { open: boolean } },
}));

vi.mock("@/lib/auth/auth", () => ({ auth: {}, getServerSession: vi.fn() }));
vi.mock("@/lib/editor/editor-read-api", () => ({
  assetsReadApi: { fetchPage: vi.fn(), getByIds: vi.fn(), getFolders: vi.fn() },
  pagesReadApi: { getLayers: vi.fn() },
  callEditorAction: vi.fn(),
}));
vi.mock("@/lib/editor/editor-asset-write-api", () => ({ assetsWriteApi: {}, assetFoldersApi: {}, assetsApi: {} }));
vi.mock("@/lib/editor/editor-global-write-api", () => ({ globalVariablesActionsApi: {} }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/app/(main)/campaign/[campaignId]/edit/_components/CreateComponentDialog", () => ({
  default: (props: { open: boolean }) => {
    dialogProps.current = props;
    return h("div", { "data-testid": "create-dialog", "data-open": String(props.open) });
  },
}));
vi.mock("@/app/(main)/campaign/[campaignId]/edit/_components/SaveLayoutDialog", () => ({ default: () => null }));

import LayerContextMenu from "@/app/(main)/campaign/[campaignId]/edit/_components/LayerContextMenu";
import { useGlobalsStore } from "@/stores/editor/useGlobalsStore";
import { usePagesStore } from "@/stores/editor/usePagesStore";
import type { GlobalVariable } from "@/types/funnel";

const PAGE = "page_1";
const G = "9f1c2a3b-0000-4000-8000-000000000001";
const global = (id: string): GlobalVariable => ({
  id, name: "Brand", key: null, type: "text", value: "x", data: {}, order: 0,
  is_published: false, created_at: "", updated_at: "", deleted_at: null,
});

function seedLayers(layers: unknown[]) {
  usePagesStore.setState({
    pagesByPageId: { [PAGE]: { layers } },
  } as never);
}

async function openAndClickCreate() {
  render(h(LayerContextMenu, { layerId: "l1", pageId: PAGE }, h("div", { "data-testid": "row" }, "row")));
  fireEvent.contextMenu(screen.getByTestId("row"));
  fireEvent.click(await screen.findByText("Create component"));
}

beforeEach(() => {
  toast.mockReset(); toast.error.mockReset();
  dialogProps.current = null;
  useGlobalsStore.getState().reset();
  useGlobalsStore.setState({ globals: [global(G)] });
});
afterEach(cleanup);

describe("LayerContextMenu — Create component vs global bindings", () => {
  it("refuses a layer bound to a global and explains why; the name dialog stays closed", async () => {
    seedLayers([{ id: "l1", name: "text", variables: { text: { data: { source: "global", field_id: G, global_id: G } } } }]);
    await openAndClickCreate();
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringMatching(/global variables/i),
      expect.objectContaining({ description: expect.stringMatching(/shared across funnels/i) }),
    );
    expect(dialogProps.current?.open ?? false).toBe(false);
  });

  it("also refuses an id-only binding (visibility condition) via the known ids", async () => {
    seedLayers([{ id: "l1", name: "div", variables: { conditionalVisibility: { groups: [{ conditions: [{ source: "collection_field", fieldId: G }] }] } } }]);
    await openAndClickCreate();
    expect(toast.error).toHaveBeenCalled();
    expect(dialogProps.current?.open ?? false).toBe(false);
  });

  it("opens the name dialog for a layer with no global binding", async () => {
    seedLayers([{ id: "l1", name: "div", variables: {} }]);
    await openAndClickCreate();
    expect(toast.error).not.toHaveBeenCalled();
    expect(dialogProps.current?.open).toBe(true);
  });
});

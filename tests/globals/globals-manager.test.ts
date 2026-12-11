// @vitest-environment jsdom
/**
 * The REAL GlobalsManager with the REAL globals store. Only the network
 * adapter, toasts and the heavy type-specific editors (rich text, color
 * picker, link picker, asset card — none of them part of what is tested here)
 * are stubbed. Covers what a user sees when loading or saving FAILS, which
 * used to be nothing at all.
 */
import "../file-manager/jsdom-polyfills";
import { createElement as h } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { api, toast } = vi.hoisted(() => ({
  api: { getAll: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), getUsage: vi.fn() },
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), message: vi.fn() }),
}));

vi.mock("@/lib/auth/auth", () => ({ auth: {}, getServerSession: vi.fn() }));
vi.mock("@/lib/editor/editor-global-write-api", () => ({
  globalVariablesActionsApi: {
    getAll: (...a: unknown[]) => api.getAll(...a),
    create: (...a: unknown[]) => api.create(...a),
    update: (...a: unknown[]) => api.update(...a),
    delete: (...a: unknown[]) => api.delete(...a),
    getUsage: (...a: unknown[]) => api.getUsage(...a),
  },
}));
// useAssetsStore (used for image previews) would otherwise drag in the
// UploadThing server module, which validates production env vars at import.
vi.mock("@/lib/editor/editor-read-api", () => ({
  assetsReadApi: { fetchPage: vi.fn(), getByIds: vi.fn(), getFolders: vi.fn() },
}));
vi.mock("@/lib/editor/editor-asset-write-api", () => ({
  assetsWriteApi: { delete: vi.fn() },
  assetFoldersApi: { create: vi.fn(), update: vi.fn() },
  assetsApi: { createSvg: vi.fn(), getFolderCounts: vi.fn(), getUsage: vi.fn() },
}));
vi.mock("sonner", () => ({ toast }));
// Heavy editors that are not under test.
vi.mock("@/app/(main)/campaign/[campaignId]/edit/_components/ColorFieldInput", () => ({ default: () => null }));
vi.mock("@/app/(main)/campaign/[campaignId]/edit/_components/CMS/CollectionLinkFieldInput", () => ({ default: () => null }));
vi.mock("@/app/(main)/campaign/[campaignId]/edit/_components/RichTextEditor", () => ({ default: () => null }));
vi.mock("@/app/(main)/campaign/[campaignId]/edit/_components/RichTextEditorSheet", () => ({ default: () => null }));
vi.mock("@/app/(main)/campaign/[campaignId]/edit/_components/AssetFieldCard", () => ({ default: () => null }));

import GlobalsManager from "@/app/(main)/campaign/[campaignId]/edit/_components/CMS/globalsManager";
import { useGlobalsStore } from "@/stores/editor/useGlobalsStore";
import { usePagesStore } from "@/stores/editor/usePagesStore";
import type { GlobalVariable } from "@/types/funnel";

const g = (id: string, name: string, order: number, extra: Partial<GlobalVariable> = {}): GlobalVariable => ({
  id, name, key: null, type: "text", value: `value of ${name}`, data: {}, order,
  is_published: false, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z",
  deleted_at: null, ...extra,
});

const mount = () => render(h(GlobalsManager, { timezone: "UTC" }));
const dialog = () => screen.getByRole("dialog");

beforeEach(() => {
  for (const fn of [...Object.values(api), toast, toast.success, toast.error]) fn.mockReset();
  useGlobalsStore.getState().reset();
});
afterEach(cleanup);

describe("loading", () => {
  it("shows a spinner — not the empty state — until the load settles", async () => {
    let release!: (v: unknown) => void;
    api.getAll.mockReturnValue(new Promise((r) => (release = r)));
    mount();
    expect(screen.queryByText("No global variables")).toBeNull();
    release({ data: [] });
    expect(await screen.findByText("No global variables")).toBeTruthy();
  });

  it("lists the loaded globals", async () => {
    api.getAll.mockResolvedValue({ data: [g("1", "Company name", 0), g("2", "Phone", 1)] });
    mount();
    expect(await screen.findByText("Company name")).toBeTruthy();
    expect(screen.getByText("Phone")).toBeTruthy();
    expect(screen.queryByText("No global variables")).toBeNull();
  });

  it("does not refetch when the store is already hydrated", () => {
    useGlobalsStore.getState().hydrateFromBootstrap([g("1", "Company name", 0)]);
    mount();
    expect(screen.getByText("Company name")).toBeTruthy();
    expect(api.getAll).not.toHaveBeenCalled();
  });

  it("shows the failure with a retry — never a false empty state — and recovers", async () => {
    api.getAll.mockResolvedValueOnce({ error: "Failed to load global variables." });
    mount();
    expect(await screen.findByText("Couldn't load global variables")).toBeTruthy();
    expect(screen.getByText("Failed to load global variables.")).toBeTruthy();
    expect(screen.queryByText("No global variables")).toBeNull();

    api.getAll.mockResolvedValueOnce({ data: [g("1", "Company name", 0)] });
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Company name")).toBeTruthy();
    expect(screen.queryByText("Couldn't load global variables")).toBeNull();
  });
});

describe("creating", () => {
  async function openCreate() {
    useGlobalsStore.getState().hydrateFromBootstrap([g("1", "Existing", 0)]);
    mount();
    await userEvent.click(screen.getByRole("button", { name: /New variable/ }));
    return within(dialog());
  }

  it("creates a global, confirms, closes the dialog and shows the row", async () => {
    api.create.mockResolvedValue({ data: g("2", "Company name", 1, { value: "Acme" }) });
    const d = await openCreate();
    await userEvent.type(d.getAllByRole("textbox")[0], "  Company name  ");
    await userEvent.type(d.getAllByRole("textbox")[1], "Acme");
    await userEvent.click(d.getByRole("button", { name: "Create" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Global variable created"));
    expect(api.create).toHaveBeenCalledWith({ name: "Company name", type: "text", value: "Acme" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("Company name")).toBeTruthy();
  });

  it("tells the user WHY a create failed and keeps the dialog and their input", async () => {
    api.create.mockResolvedValue({ error: "A global variable named “Existing” already exists." });
    const d = await openCreate();
    await userEvent.type(d.getAllByRole("textbox")[0], "Existing");
    await userEvent.type(d.getAllByRole("textbox")[1], "typed value");
    await userEvent.click(d.getByRole("button", { name: "Create" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("A global variable named “Existing” already exists."),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect((within(dialog()).getAllByRole("textbox")[0] as HTMLInputElement).value).toBe("Existing");
    expect((within(dialog()).getAllByRole("textbox")[1] as HTMLInputElement).value).toBe("typed value");
    // the Create button is usable again so the user can fix the name
    expect((within(dialog()).getByRole("button", { name: "Create" }) as HTMLButtonElement).disabled).toBe(false);
    expect(useGlobalsStore.getState().globals).toHaveLength(1);
  });

  it("reports a network failure instead of failing silently", async () => {
    api.create.mockRejectedValue(new Error("Failed to fetch"));
    const d = await openCreate();
    await userEvent.type(d.getAllByRole("textbox")[0], "Phone");
    await userEvent.click(d.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Failed to fetch"));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("requires a name without calling the server", async () => {
    const d = await openCreate();
    await userEvent.click(d.getByRole("button", { name: "Create" }));
    expect(toast.error).toHaveBeenCalledWith("Name is required");
    expect(api.create).not.toHaveBeenCalled();
  });

  it("prevents a double submit while the request is in flight", async () => {
    let release!: (v: unknown) => void;
    api.create.mockReturnValue(new Promise((r) => (release = r)));
    const d = await openCreate();
    await userEvent.type(d.getAllByRole("textbox")[0], "Slow");
    const create = d.getByRole("button", { name: "Create" });
    fireEvent.click(create);
    await waitFor(() => expect((dialog().querySelector("button:disabled")) as HTMLElement | null).not.toBeNull());
    fireEvent.click(create);
    fireEvent.click(create);
    expect(api.create).toHaveBeenCalledTimes(1);
    release({ data: g("2", "Slow", 1) });
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
  });
});

describe("editing", () => {
  it("updates a global through the server and shows the new name", async () => {
    useGlobalsStore.getState().hydrateFromBootstrap([g("1", "Old name", 0)]);
    api.update.mockResolvedValue({ data: g("1", "New name", 0) });
    mount();
    await userEvent.click(screen.getByText("Old name"));
    const d = within(dialog());
    const name = d.getAllByRole("textbox")[0] as HTMLInputElement;
    expect(name.value).toBe("Old name");
    await userEvent.clear(name);
    await userEvent.type(name, "New name");
    await userEvent.click(d.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Global variable updated"));
    expect(api.update).toHaveBeenCalledWith("1", { name: "New name", type: "text", value: "value of Old name" });
    expect(screen.getByText("New name")).toBeTruthy();
  });

  it("keeps the dialog open and explains a rejected update", async () => {
    useGlobalsStore.getState().hydrateFromBootstrap([g("1", "Count", 0, { type: "number", value: "1" })]);
    api.update.mockResolvedValue({ error: "Enter a valid number." });
    mount();
    await userEvent.click(screen.getByText("Count"));
    await userEvent.click(within(dialog()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Enter a valid number."));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
  });
});

const NOT_USED = { data: { pages: [], components: [], total: 0 } };

describe("deleting", () => {
  async function askDelete(name: string) {
    fireEvent.contextMenu(screen.getByText(name));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    return screen.findByRole("dialog");
  }
  /** The confirm button is disabled while usage is being checked. */
  const deleteButton = (dlg: HTMLElement) => within(dlg).getByRole("button", { name: "Delete" }) as HTMLButtonElement;
  const settled = (dlg: HTMLElement) => waitFor(() => expect(within(dlg).queryByText(/Checking where it is used/)).toBeNull());

  it("checks usage first, then deletes after confirmation and removes the row", async () => {
    useGlobalsStore.getState().hydrateFromBootstrap([g("1", "Gone", 0), g("2", "Stays", 1)]);
    api.getUsage.mockResolvedValue(NOT_USED);
    api.delete.mockResolvedValue({ data: { id: "1" } });
    mount();
    const confirm = await askDelete("Gone");
    await settled(confirm);
    expect(api.getUsage).toHaveBeenCalledWith("1");
    await userEvent.click(deleteButton(confirm));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Global variable deleted"));
    expect(api.delete).toHaveBeenCalledWith("1");
    expect(screen.queryByText("Gone")).toBeNull();
    expect(screen.getByText("Stays")).toBeTruthy();
  });

  it("reports a failed delete and keeps the row", async () => {
    useGlobalsStore.getState().hydrateFromBootstrap([g("1", "Sticky", 0)]);
    api.getUsage.mockResolvedValue(NOT_USED);
    api.delete.mockResolvedValue({ error: "Failed to delete the global variable." });
    mount();
    const confirm = await askDelete("Sticky");
    await settled(confirm);
    await userEvent.click(deleteButton(confirm));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Failed to delete the global variable."));
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByText("Sticky")).toBeTruthy();
  });

  it("a global still used by pages / components can't be deleted: lists where, disables confirm", async () => {
    useGlobalsStore.getState().hydrateFromBootstrap([g("1", "Company name", 0)]);
    api.getUsage.mockResolvedValue({
      data: {
        pages: [{ id: "p1", name: "Landing" }],
        components: [{ id: "c1", name: "Hero" }],
        total: 2,
      },
    });
    mount();
    const dlg = await askDelete("Company name");
    await waitFor(() => expect(within(dlg).getByText("Global variable in use")).toBeTruthy());
    expect(within(dlg).getByText("Landing")).toBeTruthy();
    expect(within(dlg).getByText("Hero")).toBeTruthy();
    expect(within(dlg).getByText(/cannot be deleted because it is still used/)).toBeTruthy();
    expect(deleteButton(dlg).disabled).toBe(true);
    expect(api.delete).not.toHaveBeenCalled();
  });

  it("disables confirm while the usage check is still running", async () => {
    useGlobalsStore.getState().hydrateFromBootstrap([g("1", "Slow", 0)]);
    let release!: (v: unknown) => void;
    api.getUsage.mockReturnValue(new Promise((r) => (release = r)));
    mount();
    const dlg = await askDelete("Slow");
    expect(within(dlg).getByText(/Checking where it is used/)).toBeTruthy();
    expect(deleteButton(dlg).disabled).toBe(true);
    release(NOT_USED);
    await waitFor(() => expect(deleteButton(dlg).disabled).toBe(false));
  });

  it("when the usage check itself FAILS it says so, still allows trying, and the server decides", async () => {
    useGlobalsStore.getState().hydrateFromBootstrap([g("1", "Odd", 0)]);
    api.getUsage.mockResolvedValue({ error: "Failed to check where the global variable is used." });
    api.delete.mockResolvedValue({ error: "This global variable is still in use. Remove its usages before deleting it." });
    mount();
    const dlg = await askDelete("Odd");
    await waitFor(() => expect(within(dlg).getByRole("alert").textContent).toMatch(/Couldn.t check where this is used/));
    expect(deleteButton(dlg).disabled).toBe(false);

    api.getUsage.mockResolvedValue({ data: { pages: [{ id: "p1", name: "Landing" }], components: [], total: 1 } });
    await userEvent.click(deleteButton(dlg));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/still in use/)));
    // The refusal re-checks and now shows WHERE, with the row untouched.
    await waitFor(() => expect(within(screen.getByRole("dialog")).getByText("Landing")).toBeTruthy());
    expect(deleteButton(screen.getByRole("dialog")).disabled).toBe(true);
    expect(useGlobalsStore.getState().globals.map((x) => x.id)).toEqual(["1"]);
  });

  it("a binding that appears after a clean check is refused by the server and then listed", async () => {
    useGlobalsStore.getState().hydrateFromBootstrap([g("1", "Racy", 0)]);
    api.getUsage.mockResolvedValueOnce(NOT_USED);
    api.delete.mockResolvedValue({ error: "This global variable is still in use. Remove its usages before deleting it." });
    mount();
    const dlg = await askDelete("Racy");
    await settled(dlg);

    api.getUsage.mockResolvedValue({ data: { pages: [], components: [{ id: "c9", name: "Footer" }], total: 1 } });
    await userEvent.click(deleteButton(dlg));

    await waitFor(() => expect(within(screen.getByRole("dialog")).getByText("Footer")).toBeTruthy());
    expect(toast.success).not.toHaveBeenCalled();
    expect(useGlobalsStore.getState().globals.map((x) => x.id)).toEqual(["1"]);
  });

  it("flushes pending page saves BEFORE asking the server where the global is used", async () => {
    useGlobalsStore.getState().hydrateFromBootstrap([g("1", "Fresh", 0)]);
    const order: string[] = [];
    let finishFlush!: (v: boolean) => void;
    const flush = vi
      .spyOn(usePagesStore.getState(), "flushPendingSaves")
      .mockImplementation(() => {
        order.push("flush");
        return new Promise<boolean>((r) => (finishFlush = r));
      });
    api.getUsage.mockImplementation(async () => {
      order.push("usage");
      return NOT_USED;
    });
    try {
      mount();
      const dlg = await askDelete("Fresh");
      await waitFor(() => expect(flush).toHaveBeenCalled());
      // The server has not been asked while the save is still in flight.
      expect(api.getUsage).not.toHaveBeenCalled();
      finishFlush(true);
      await waitFor(() => expect(api.getUsage).toHaveBeenCalledWith("1"));
      expect(order).toEqual(["flush", "usage"]);
      await settled(dlg);
    } finally {
      flush.mockRestore();
    }
  });

  it("still checks usage when flushing the saves throws", async () => {
    useGlobalsStore.getState().hydrateFromBootstrap([g("1", "Fresh", 0)]);
    const flush = vi
      .spyOn(usePagesStore.getState(), "flushPendingSaves")
      .mockRejectedValue(new Error("offline"));
    api.getUsage.mockResolvedValue(NOT_USED);
    try {
      mount();
      const dlg = await askDelete("Fresh");
      await settled(dlg);
      expect(api.getUsage).toHaveBeenCalledWith("1");
      expect(deleteButton(dlg).disabled).toBe(false);
    } finally {
      flush.mockRestore();
    }
  });

  it("re-checks every time the dialog is opened (no stale 'in use' after the binding was removed)", async () => {
    useGlobalsStore.getState().hydrateFromBootstrap([g("1", "Again", 0)]);
    api.getUsage.mockResolvedValueOnce({ data: { pages: [{ id: "p1", name: "Landing" }], components: [], total: 1 } });
    mount();
    const first = await askDelete("Again");
    await waitFor(() => expect(within(first).getByText("Global variable in use")).toBeTruthy());
    await userEvent.click(within(first).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    api.getUsage.mockResolvedValue(NOT_USED);
    const second = await askDelete("Again");
    await waitFor(() => expect(within(second).getByText("Delete global variable")).toBeTruthy());
    expect(api.getUsage).toHaveBeenCalledTimes(2);
    expect(deleteButton(second).disabled).toBe(false);
  });
});

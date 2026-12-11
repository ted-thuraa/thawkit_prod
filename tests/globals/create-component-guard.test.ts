import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createComponentViaApi } from "@/lib/layer-utils";
import type { Layer } from "@/types/funnel";

const G = "9f1c2a3b-0000-4000-8000-000000000001";
const layer = (variables: unknown) => ({ id: "l1", name: "text", variables }) as unknown as Layer;

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ data: { id: "cmp_1", name: "C", layers: [] } }),
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("createComponentViaApi — components cannot bind funnel globals", () => {
  it("refuses a layer bound to a global: returns null and makes NO request", async () => {
    const bound = layer({ text: { type: "field", data: { field_id: G, source: "global", global_id: G } } });
    await expect(createComponentViaApi("Hero", [bound])).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });

  it("refuses when the binding is on a nested child", async () => {
    const parent = { id: "p", name: "div", children: [layer({ text: { data: { global_id: G } } })] } as unknown as Layer;
    await expect(createComponentViaApi("Hero", [parent])).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still creates a component from layers with ordinary CMS bindings", async () => {
    const ok = layer({ text: { type: "field", data: { field_id: "ffffffff-0000-4000-8000-000000000001", source: "collection" } } });
    const result = await createComponentViaApi("Hero", [ok]);
    expect(result).toMatchObject({ id: "cmp_1" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

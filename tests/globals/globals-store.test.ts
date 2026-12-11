// The REAL zustand store with only the network adapter mocked. Covers the
// result contract, server ordering, de-duplication, request sharing and —
// most importantly — that a response from a previous campaign / epoch can
// never write into the current one.
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getAll: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
}));
vi.mock("@/lib/editor/editor-global-write-api", () => ({
  globalVariablesActionsApi: {
    getAll: (...a: unknown[]) => api.getAll(...a),
    create: (...a: unknown[]) => api.create(...a),
    update: (...a: unknown[]) => api.update(...a),
    delete: (...a: unknown[]) => api.delete(...a),
  },
}));

import { useGlobalsStore } from "@/stores/editor/useGlobalsStore";
import type { GlobalVariable } from "@/types/funnel";

const g = (id: string, order: number, extra: Partial<GlobalVariable> = {}): GlobalVariable => ({
  id,
  name: `Name ${id}`,
  key: null,
  type: "text",
  value: null,
  data: {},
  order,
  is_published: false,
  created_at: `2026-01-0${(order % 9) + 1}T00:00:00.000Z`,
  updated_at: "2026-01-01T00:00:00.000Z",
  deleted_at: null,
  ...extra,
});

const ids = () => useGlobalsStore.getState().globals.map((x) => x.id);
const st = () => useGlobalsStore.getState();

/** A promise the test settles by hand, to interleave requests deterministically. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  st().reset();
});

describe("initial state", () => {
  it("starts empty, not loaded, not loading, with no error", () => {
    expect(st()).toMatchObject({ globals: [], isLoading: false, hasLoaded: false, loadError: null });
  });
});

describe("loadGlobals", () => {
  it("loads, sorts in server order and marks the store loaded", async () => {
    api.getAll.mockResolvedValue({ data: [g("c", 2), g("a", 0), g("b", 1)] });
    const p = st().loadGlobals();
    expect(st().isLoading).toBe(true);
    await p;
    expect(ids()).toEqual(["a", "b", "c"]);
    expect(st()).toMatchObject({ isLoading: false, hasLoaded: true, loadError: null });
  });

  it("breaks order ties by creation time, then id", async () => {
    api.getAll.mockResolvedValue({
      data: [
        g("z", 0, { created_at: "2026-01-02T00:00:00.000Z" }),
        g("b", 0, { created_at: "2026-01-01T00:00:00.000Z" }),
        g("a", 0, { created_at: "2026-01-01T00:00:00.000Z" }),
      ],
    });
    await st().loadGlobals();
    expect(ids()).toEqual(["a", "b", "z"]);
  });

  it("records a failed load without pretending the list is empty-but-loaded", async () => {
    api.getAll.mockResolvedValue({ error: "Failed to load global variables." });
    await st().loadGlobals();
    expect(st()).toMatchObject({
      hasLoaded: false,
      isLoading: false,
      loadError: "Failed to load global variables.",
      globals: [],
    });
  });

  it("records a thrown error, then recovers on a later successful load", async () => {
    api.getAll.mockRejectedValueOnce(new Error("Failed to fetch"));
    await st().loadGlobals();
    expect(st().loadError).toBe("Failed to fetch");

    api.getAll.mockResolvedValueOnce({ data: [g("a", 0)] });
    await st().loadGlobals();
    expect(st()).toMatchObject({ loadError: null, hasLoaded: true });
    expect(ids()).toEqual(["a"]);
  });

  it("keeps showing the loaded list when a refresh fails", async () => {
    api.getAll.mockResolvedValueOnce({ data: [g("a", 0)] });
    await st().loadGlobals();
    api.getAll.mockResolvedValueOnce({ error: "boom" });
    await st().loadGlobals();
    expect(ids()).toEqual(["a"]);
    expect(st().hasLoaded).toBe(true);
  });

  it("shares one request between concurrent callers", async () => {
    const d = deferred<{ data: GlobalVariable[] }>();
    api.getAll.mockReturnValue(d.promise);
    const p1 = st().loadGlobals();
    const p2 = st().loadGlobals();
    expect(p2).toBe(p1);
    d.resolve({ data: [g("a", 0)] });
    await Promise.all([p1, p2]);
    expect(api.getAll).toHaveBeenCalledTimes(1);
  });

  it("allows a new request once the previous one settled", async () => {
    api.getAll.mockResolvedValue({ data: [] });
    await st().loadGlobals();
    await st().loadGlobals();
    expect(api.getAll).toHaveBeenCalledTimes(2);
  });
});

describe("campaign switching (epoch safety)", () => {
  it("ignores a load that settles after reset()", async () => {
    const d = deferred<{ data: GlobalVariable[] }>();
    api.getAll.mockReturnValue(d.promise);
    const p = st().loadGlobals();
    st().reset(); // editor moved to another campaign
    d.resolve({ data: [g("old-campaign", 0)] });
    await p;
    expect(st()).toMatchObject({ globals: [], hasLoaded: false, isLoading: false });
  });

  it("ignores a load that settles after hydrateFromBootstrap()", async () => {
    const d = deferred<{ data: GlobalVariable[] }>();
    api.getAll.mockReturnValue(d.promise);
    const p = st().loadGlobals();
    st().hydrateFromBootstrap([g("fresh", 0)]);
    d.resolve({ data: [g("stale", 0)] });
    await p;
    expect(ids()).toEqual(["fresh"]);
  });

  it("does not reuse the previous campaign's in-flight request after reset()", async () => {
    const old = deferred<{ data: GlobalVariable[] }>();
    api.getAll.mockReturnValueOnce(old.promise);
    const first = st().loadGlobals();
    st().reset();
    api.getAll.mockResolvedValueOnce({ data: [g("new", 0)] });
    await st().loadGlobals();
    expect(api.getAll).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual(["new"]);
    old.resolve({ data: [g("old", 0)] });
    await first;
    expect(ids()).toEqual(["new"]);
  });

  it("a create that settles after reset() reports success but leaves the new campaign's store alone", async () => {
    const d = deferred<{ data: GlobalVariable }>();
    api.create.mockReturnValue(d.promise);
    const p = st().createGlobal({ name: "A", type: "text" });
    st().hydrateFromBootstrap([g("other-campaign", 0)]);
    d.resolve({ data: g("late", 1) });
    expect(await p).toMatchObject({ ok: true });
    expect(ids()).toEqual(["other-campaign"]);
  });

  it("an update and a delete that settle after reset() do not touch the store", async () => {
    st().hydrateFromBootstrap([g("a", 0)]);
    const du = deferred<{ data: GlobalVariable }>();
    const dd = deferred<{ data: { id: string } }>();
    api.update.mockReturnValue(du.promise);
    api.delete.mockReturnValue(dd.promise);
    const pu = st().updateGlobal("a", { value: "x" });
    const pd = st().deleteGlobal("a");
    st().hydrateFromBootstrap([g("a", 0, { value: "fresh" })]);
    du.resolve({ data: g("a", 0, { value: "stale" }) });
    dd.resolve({ data: { id: "a" } });
    await Promise.all([pu, pd]);
    expect(st().globals).toEqual([g("a", 0, { value: "fresh" })]);
  });
});

describe("hydrateFromBootstrap / reset", () => {
  it("hydrates sorted data and marks the store loaded", () => {
    st().hydrateFromBootstrap([g("b", 1), g("a", 0)]);
    expect(ids()).toEqual(["a", "b"]);
    expect(st()).toMatchObject({ hasLoaded: true, isLoading: false, loadError: null });
  });

  it("clears a previous load error", async () => {
    api.getAll.mockResolvedValue({ error: "boom" });
    await st().loadGlobals();
    st().hydrateFromBootstrap([]);
    expect(st().loadError).toBeNull();
    expect(st().hasLoaded).toBe(true);
  });

  it("reset() returns to the initial state", () => {
    st().hydrateFromBootstrap([g("a", 0)]);
    st().reset();
    expect(st()).toMatchObject({ globals: [], hasLoaded: false, isLoading: false, loadError: null });
  });
});

describe("createGlobal", () => {
  it("adds the confirmed global in order and returns it", async () => {
    st().hydrateFromBootstrap([g("a", 0), g("c", 2)]);
    api.create.mockResolvedValue({ data: g("b", 1) });
    const res = await st().createGlobal({ name: "B", type: "text", value: "x" });
    expect(res).toEqual({ ok: true, data: g("b", 1) });
    expect(ids()).toEqual(["a", "b", "c"]);
    expect(api.create).toHaveBeenCalledWith({ name: "B", type: "text", value: "x" });
  });

  it("does not duplicate a global a reload already delivered", async () => {
    api.create.mockResolvedValue({ data: g("a", 0) });
    st().hydrateFromBootstrap([g("a", 0)]);
    await st().createGlobal({ name: "A", type: "text" });
    expect(ids()).toEqual(["a"]);
  });

  it("returns the server's reason and leaves the store untouched on failure", async () => {
    st().hydrateFromBootstrap([g("a", 0)]);
    api.create.mockResolvedValue({ error: "A global variable named “A” already exists." });
    const res = await st().createGlobal({ name: "A", type: "text" });
    expect(res).toEqual({ ok: false, error: "A global variable named “A” already exists." });
    expect(ids()).toEqual(["a"]);
    expect(st().loadError).toBeNull(); // a failed save must not blank the list
  });

  it("returns a message when the call throws", async () => {
    api.create.mockRejectedValue(new Error("Failed to fetch"));
    expect(await st().createGlobal({ name: "A", type: "text" })).toEqual({ ok: false, error: "Failed to fetch" });
  });

  it("falls back to a generic message when no data and no error come back", async () => {
    api.create.mockResolvedValue({});
    expect(await st().createGlobal({ name: "A", type: "text" })).toEqual({
      ok: false,
      error: "Failed to create the global variable.",
    });
  });
});

describe("updateGlobal", () => {
  it("replaces the global and re-sorts when its order changed", async () => {
    st().hydrateFromBootstrap([g("a", 0), g("b", 1), g("c", 2)]);
    api.update.mockResolvedValue({ data: g("a", 5, { name: "Renamed" }) });
    const res = await st().updateGlobal("a", { name: "Renamed", order: 5 });
    expect(res.ok).toBe(true);
    expect(ids()).toEqual(["b", "c", "a"]);
    expect(st().getGlobalById("a")?.name).toBe("Renamed");
    expect(api.update).toHaveBeenCalledWith("a", { name: "Renamed", order: 5 });
  });

  it("returns the reason and leaves the global unchanged on failure", async () => {
    st().hydrateFromBootstrap([g("a", 0, { value: "keep" })]);
    api.update.mockResolvedValue({ error: "Enter a valid number." });
    expect(await st().updateGlobal("a", { value: "abc" })).toEqual({ ok: false, error: "Enter a valid number." });
    expect(st().getGlobalById("a")?.value).toBe("keep");
  });

  it("returns a message when the call throws", async () => {
    api.update.mockRejectedValue(new Error("Failed to fetch"));
    expect(await st().updateGlobal("a", { value: "x" })).toEqual({ ok: false, error: "Failed to fetch" });
  });
});

describe("deleteGlobal", () => {
  it("removes the global only after the server confirms", async () => {
    st().hydrateFromBootstrap([g("a", 0), g("b", 1)]);
    const d = deferred<{ data: { id: string } }>();
    api.delete.mockReturnValue(d.promise);
    const p = st().deleteGlobal("a");
    expect(ids()).toEqual(["a", "b"]); // not optimistic
    d.resolve({ data: { id: "a" } });
    expect(await p).toEqual({ ok: true, data: undefined });
    expect(ids()).toEqual(["b"]);
    expect(api.delete).toHaveBeenCalledWith("a");
  });

  it("keeps the global and returns the reason when the server refuses", async () => {
    st().hydrateFromBootstrap([g("a", 0)]);
    api.delete.mockResolvedValue({ error: "Global variable not found." });
    expect(await st().deleteGlobal("a")).toEqual({ ok: false, error: "Global variable not found." });
    expect(ids()).toEqual(["a"]);
  });

  it("returns a message when the call throws and keeps the global", async () => {
    st().hydrateFromBootstrap([g("a", 0)]);
    api.delete.mockRejectedValue(new Error("Failed to fetch"));
    expect(await st().deleteGlobal("a")).toEqual({ ok: false, error: "Failed to fetch" });
    expect(ids()).toEqual(["a"]);
  });
});

describe("getGlobalById", () => {
  it("finds a global or returns undefined", () => {
    st().hydrateFromBootstrap([g("a", 0)]);
    expect(st().getGlobalById("a")?.id).toBe("a");
    expect(st().getGlobalById("nope")).toBeUndefined();
  });
});

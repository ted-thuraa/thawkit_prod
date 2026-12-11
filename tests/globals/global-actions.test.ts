// Authorization + validation contract of the Global Variables server actions.
// Guards and mutations are mocked: this proves ORDER and WIRING (auth first,
// validate second, mutate third, scope from the server). The SQL itself is
// covered by tests/globals/global-mutations.integration.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";

const scope = { organizationId: "org_1", funnelId: "fun_1", campaignId: "camp_1", userId: "user_1" };
const requireCampaignScope = vi.fn();
const m = {
  listGlobalVariables: vi.fn(),
  createGlobalVariable: vi.fn(),
  updateGlobalVariable: vi.fn(),
  deleteGlobalVariable: vi.fn(),
};

vi.mock("@/lib/editor/read/guards", () => ({
  requireCampaignScope: (...a: unknown[]) => requireCampaignScope(...a),
}));
vi.mock("@/lib/editor/write/global-mutations", () => ({
  listGlobalVariables: (...a: unknown[]) => m.listGlobalVariables(...a),
  createGlobalVariable: (...a: unknown[]) => m.createGlobalVariable(...a),
  updateGlobalVariable: (...a: unknown[]) => m.updateGlobalVariable(...a),
  deleteGlobalVariable: (...a: unknown[]) => m.deleteGlobalVariable(...a),
}));
vi.mock("@/lib/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { ForbiddenError, UnauthenticatedError, ValidationError } from "@/lib/errors";
import * as actions from "@/actions/editor/global-actions";

const CAMP = "camp_1";
const G = "11111111-1111-4111-8111-111111111111";

const cases: Array<[string, () => Promise<unknown>, () => ReturnType<typeof vi.fn>]> = [
  ["listGlobalVariablesAction", () => actions.listGlobalVariablesAction(CAMP), () => m.listGlobalVariables],
  ["createGlobalVariableAction", () => actions.createGlobalVariableAction(CAMP, { name: "Company", type: "text", value: "Acme" }), () => m.createGlobalVariable],
  ["updateGlobalVariableAction", () => actions.updateGlobalVariableAction(CAMP, G, { value: "x" }), () => m.updateGlobalVariable],
  ["deleteGlobalVariableAction", () => actions.deleteGlobalVariableAction(CAMP, G), () => m.deleteGlobalVariable],
];

beforeEach(() => {
  requireCampaignScope.mockReset().mockResolvedValue(scope);
  for (const fn of Object.values(m)) fn.mockReset().mockResolvedValue({ ok: true });
});

describe.each(cases)("%s", (_name, call, target) => {
  it("authenticates first: an unauthenticated caller reaches nothing", async () => {
    requireCampaignScope.mockRejectedValue(new UnauthenticatedError());
    const res = (await call()) as { success: boolean };
    expect(res.success).toBe(false);
    for (const fn of Object.values(m)) expect(fn).not.toHaveBeenCalled();
  });

  it("enforces the edit permission: a forbidden caller reaches nothing", async () => {
    requireCampaignScope.mockRejectedValue(new ForbiddenError("no edit access"));
    const res = await call();
    expect(res).toEqual({ success: false, error: "no edit access" });
    for (const fn of Object.values(m)) expect(fn).not.toHaveBeenCalled();
  });

  it("passes the server-derived scope (never client data) to the mutation", async () => {
    const res = (await call()) as { success: boolean };
    expect(res.success).toBe(true);
    expect(target()).toHaveBeenCalledTimes(1);
    expect(target().mock.calls[0][0]).toBe(scope);
  });

  it("never leaks unexpected errors", async () => {
    target().mockRejectedValue(new Error("connection to db-prod-3.internal:5432 refused"));
    const res = (await call()) as { success: boolean; error: string };
    expect(res.success).toBe(false);
    expect(res.error).not.toMatch(/db-prod|5432|refused/);
  });
});

describe("validation happens before any data access", () => {
  it("rejects a malformed global id on update and delete", async () => {
    expect(await actions.updateGlobalVariableAction(CAMP, "nope", { value: "x" })).toEqual({ success: false, error: "Invalid request." });
    expect(await actions.deleteGlobalVariableAction(CAMP, "../etc")).toEqual({ success: false, error: "Invalid request." });
    expect(m.updateGlobalVariable).not.toHaveBeenCalled();
    expect(m.deleteGlobalVariable).not.toHaveBeenCalled();
  });

  it("rejects mass-assignment of tenant / system columns", async () => {
    for (const extra of [{ funnelId: "other" }, { funnel_id: "other" }, { id: G }, { is_published: true }, { created_at: "x" }]) {
      const c = await actions.createGlobalVariableAction(CAMP, { name: "A", type: "text", ...extra });
      const u = await actions.updateGlobalVariableAction(CAMP, G, { name: "A", ...extra });
      expect(c.success, JSON.stringify(extra)).toBe(false);
      expect(u.success, JSON.stringify(extra)).toBe(false);
    }
    expect(m.createGlobalVariable).not.toHaveBeenCalled();
    expect(m.updateGlobalVariable).not.toHaveBeenCalled();
  });

  it("rejects bad names, unknown types, NUL bytes and oversized payloads", async () => {
    const bads: unknown[] = [
      { name: "", type: "text" },
      { name: "   ", type: "text" },
      { name: "x".repeat(201), type: "text" },
      { name: "A", type: "boolean" },
      { name: "A", type: "text", value: "a\u0000b" },
      { name: "a\u0000", type: "text" },
      { name: "A", type: "text", value: "v".repeat(2_000_001) },
      { name: "A", type: "text", key: "has space" },
      { name: "A", type: "text", order: -1 },
      { name: "A", type: "text", order: 1.5 },
      { name: "A", type: "text", data: { blob: "z".repeat(10_001) } },
      { name: "A" },
      null,
      "string",
      [],
    ];
    for (const b of bads) {
      const res = await actions.createGlobalVariableAction(CAMP, b);
      expect(res.success, JSON.stringify(b)?.slice(0, 60)).toBe(false);
    }
    expect(m.createGlobalVariable).not.toHaveBeenCalled();
  });

  it("rejects an empty update", async () => {
    expect((await actions.updateGlobalVariableAction(CAMP, G, {})).success).toBe(false);
    expect(m.updateGlobalVariable).not.toHaveBeenCalled();
  });

  it("rejects an empty campaign id before authorizing", async () => {
    expect((await actions.listGlobalVariablesAction("")).success).toBe(false);
    expect(requireCampaignScope).not.toHaveBeenCalled();
  });
});

describe("payload normalization", () => {
  it("trims the name and passes a clean typed payload through", async () => {
    await actions.createGlobalVariableAction(CAMP, { name: "  Company name  ", type: "text", value: "Acme", order: 3 });
    expect(m.createGlobalVariable).toHaveBeenCalledWith(scope, { name: "Company name", type: "text", value: "Acme", order: 3 });
  });

  it("accepts null/omitted value and key", async () => {
    await actions.createGlobalVariableAction(CAMP, { name: "A", type: "image", value: null, key: null });
    expect(m.createGlobalVariable).toHaveBeenCalledWith(scope, { name: "A", type: "image", value: null, key: null });
  });
});

describe("server reasons reach the client", () => {
  it("returns a ValidationError message (e.g. a duplicate name)", async () => {
    m.createGlobalVariable.mockRejectedValue(new ValidationError("A global variable named “A” already exists."));
    expect(await actions.createGlobalVariableAction(CAMP, { name: "A", type: "text" })).toEqual({
      success: false,
      error: "A global variable named “A” already exists.",
    });
  });
});

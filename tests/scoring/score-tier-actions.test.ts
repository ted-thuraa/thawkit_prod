// Authorization + validation contract of the score-tier server action. The
// guard and the mutation are mocked: this proves ORDER and WIRING (auth first,
// validate second, write third, scope from the server). The SQL is covered by
// tests/scoring/score-tier-mutations.integration.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";

const scope = { organizationId: "org_1", funnelId: "fun_1" };
const requireCampaignScope = vi.fn();
const updateScoreTiers = vi.fn();

vi.mock("@/lib/editor/read/guards", () => ({
  requireCampaignScope: (...a: unknown[]) => requireCampaignScope(...a),
}));
vi.mock("@/lib/editor/write/score-tier-mutations", () => ({
  updateScoreTiers: (...a: unknown[]) => updateScoreTiers(...a),
}));
vi.mock("@/lib/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { ForbiddenError, UnauthenticatedError } from "@/lib/errors";
import { updateScoreTiersAction } from "@/actions/editor/score-tier-actions";
import { createDefaultScoreTiers } from "@/lib/scoring";

const defaults = createDefaultScoreTiers();
const edited = defaults.map((t) => (t.id === "tier_low" ? { ...t, label: "  Beginner " } : t));

beforeEach(() => {
  requireCampaignScope.mockReset().mockResolvedValue(scope);
  updateScoreTiers.mockReset().mockImplementation(async (_s, tiers) => ({ status: "saved", tiers }));
});

describe("updateScoreTiersAction", () => {
  it("authenticates first: an unauthenticated caller reaches nothing", async () => {
    requireCampaignScope.mockRejectedValue(new UnauthenticatedError());
    const res = await updateScoreTiersAction("camp_1", { tiers: edited, expected: defaults });
    expect(res.success).toBe(false);
    expect(updateScoreTiers).not.toHaveBeenCalled();
  });

  it("enforces the edit permission", async () => {
    requireCampaignScope.mockRejectedValue(new ForbiddenError("no edit access"));
    const res = await updateScoreTiersAction("camp_1", { tiers: edited, expected: defaults });
    expect(res).toEqual({ success: false, error: "no edit access" });
    expect(updateScoreTiers).not.toHaveBeenCalled();
  });

  it("writes the normalized tiers with the server-derived scope", async () => {
    const res = await updateScoreTiersAction("camp_1", { tiers: edited, expected: defaults });
    expect(res.success).toBe(true);
    expect(requireCampaignScope).toHaveBeenCalledWith("camp_1");
    const [passedScope, tiers, expected] = updateScoreTiers.mock.calls[0];
    expect(passedScope).toBe(scope);
    expect(tiers[0].label).toBe("Beginner");
    expect(expected).toEqual(defaults);
  });

  it("returns a conflict as data, not as an error", async () => {
    updateScoreTiers.mockResolvedValue({ status: "conflict", tiers: defaults });
    const res = await updateScoreTiersAction("camp_1", { tiers: edited, expected: defaults });
    expect(res).toEqual({ success: true, data: { status: "conflict", tiers: defaults } });
  });

  it("rejects invalid tiers with a readable reason and writes nothing", async () => {
    const gap = defaults.map((t) => (t.id === "tier_medium" ? { ...t, from: 45 } : t));
    const res = await updateScoreTiersAction("camp_1", { tiers: gap, expected: defaults });
    expect(res).toEqual({ success: false, error: "Must start at 40%, right after the previous tier." });
    expect(updateScoreTiers).not.toHaveBeenCalled();
  });

  it("rejects malformed payloads", async () => {
    for (const input of [
      null,
      "x",
      { tiers: defaults },
      { tiers: defaults, expected: "nope" },
      { tiers: defaults, expected: defaults, extra: true },
    ]) {
      const res = await updateScoreTiersAction("camp_1", input);
      expect(res).toEqual({ success: false, error: "Invalid request." });
    }
    expect(updateScoreTiers).not.toHaveBeenCalled();
  });

  it("never leaks unexpected errors", async () => {
    updateScoreTiers.mockRejectedValue(new Error("connection to db-prod-3.internal:5432 refused"));
    const res = await updateScoreTiersAction("camp_1", { tiers: edited, expected: defaults });
    expect(res).toEqual({ success: false, error: "Failed to save the score tiers." });
  });
});

/**
 * DB-backed checks of `funnels.score_tiers` and the score-tier write layer
 * against real Postgres: the column default, the CHECK constraint, saving,
 * optimistic-concurrency conflicts and funnel isolation. Skipped unless
 * TEST_DATABASE_URL points at a scratch database that has the project's
 * migrations applied (it inserts and deletes rows):
 *
 *   createdb thawkit_test && DATABASE_URL=postgres://… npx drizzle-kit migrate
 *   TEST_DATABASE_URL=postgres://… npx vitest run --config tests/vitest.config.ts tests/scoring
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { createDefaultScoreTiers, updateScoreTier } from "@/lib/scoring";

const URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!URL)("score tiers (real Postgres)", () => {
  let pool: Pool;
  let mut: typeof import("@/lib/editor/write/score-tier-mutations");

  const run = randomUUID().slice(0, 8);
  const org = `org_${run}`;
  const A = { organizationId: org, funnelId: `funA_${run}` };
  const B = { organizationId: org, funnelId: `funB_${run}` };

  const stored = async (funnelId: string) =>
    (await pool.query(`SELECT score_tiers FROM funnels WHERE id = $1`, [funnelId])).rows[0]?.score_tiers;

  async function seedFunnel(funnelId: string) {
    await pool.query(`INSERT INTO campaigns (id, organization_id, name) VALUES ($1, $2, 'c')`, [`camp_${funnelId}`, org]);
    // No score_tiers: the column default must supply them.
    await pool.query(`INSERT INTO funnels (id, organization_id, campaign_id, name) VALUES ($1, $2, $3, 'F')`, [
      funnelId,
      org,
      `camp_${funnelId}`,
    ]);
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    pool = new Pool({ connectionString: URL });
    mut = await import("@/lib/editor/write/score-tier-mutations");
    await pool.query(`INSERT INTO organization (id, name, created_at) VALUES ($1, $1, now())`, [org]);
    await seedFunnel(A.funnelId);
    await seedFunnel(B.funnelId);
  });

  afterAll(async () => {
    await pool?.query(`DELETE FROM organization WHERE id = $1`, [org]);
    await pool?.end();
  });

  it("gives every new funnel the default tiers", async () => {
    expect(await stored(A.funnelId)).toEqual(createDefaultScoreTiers());
  });

  it("rejects a non-array or an out-of-bounds list at the database level", async () => {
    for (const bad of [`'{}'::jsonb`, `'[]'::jsonb`, `'"x"'::jsonb`]) {
      await expect(pool.query(`UPDATE funnels SET score_tiers = ${bad} WHERE id = $1`, [A.funnelId])).rejects.toThrow(
        /funnels_score_tiers_check/,
      );
    }
  });

  it("saves when the stored tiers match what the edit was based on", async () => {
    const next = updateScoreTier(createDefaultScoreTiers(), "tier_low", { label: "Beginner" });
    const result = await mut.updateScoreTiers(A, next, createDefaultScoreTiers());
    expect(result).toEqual({ status: "saved", tiers: next });
    expect(await stored(A.funnelId)).toEqual(next);
    expect(await stored(B.funnelId)).toEqual(createDefaultScoreTiers()); // other funnel untouched
  });

  it("writes nothing and returns the stored tiers on a conflict", async () => {
    const before = await stored(A.funnelId);
    const mine = updateScoreTier(createDefaultScoreTiers(), "tier_high", { label: "Top" });
    const result = await mut.updateScoreTiers(A, mine, createDefaultScoreTiers()); // stale base
    expect(result).toEqual({ status: "conflict", tiers: before });
    expect(await stored(A.funnelId)).toEqual(before);
  });

  it("lets exactly one of two concurrent saves from the same base win", async () => {
    const base = await stored(A.funnelId);
    const one = updateScoreTier(base, "tier_medium", { label: "One" });
    const two = updateScoreTier(base, "tier_medium", { label: "Two" });
    const results = await Promise.all([mut.updateScoreTiers(A, one, base), mut.updateScoreTiers(A, two, base)]);
    expect(results.map((r) => r.status).sort()).toEqual(["conflict", "saved"]);
  });

  it("treats an unreadable stored value as the defaults", async () => {
    await pool.query(`UPDATE funnels SET score_tiers = '[{"id":"broken"}]'::jsonb WHERE id = $1`, [B.funnelId]);
    const next = updateScoreTier(createDefaultScoreTiers(), "tier_low", { label: "Fixed" });
    const result = await mut.updateScoreTiers(B, next, createDefaultScoreTiers());
    expect(result.status).toBe("saved");
    expect(await stored(B.funnelId)).toEqual(next);
  });

  it("refuses a funnel that doesn't exist", async () => {
    await expect(
      mut.updateScoreTiers({ organizationId: org, funnelId: `missing_${run}` }, createDefaultScoreTiers(), createDefaultScoreTiers()),
    ).rejects.toThrow("Campaign not found.");
  });
});

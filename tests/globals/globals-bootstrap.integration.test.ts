/**
 * DB-backed checks of the Global Variables bootstrap: the loader's tenancy and
 * ordering, and the real `resolveEditorBootstrap` end to end (globals section,
 * the assets they reference, and degradation when the section fails). Skipped
 * unless TEST_DATABASE_URL points at a scratch database with the project's
 * migrations applied:
 *
 *   TEST_DATABASE_URL=postgres://… npx vitest run --config tests/vitest.config.ts tests/globals
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Pool } from "pg";

const URL = process.env.TEST_DATABASE_URL;

// The permission gate is exercised elsewhere; here it just yields the campaign.
let currentCampaign: Record<string, unknown> = {};
vi.mock("@/lib/auth/require-campaign-permission", () => ({
  requireCampaignEditPermission: async () => ({ campaign: currentCampaign }),
}));

describe.skipIf(!URL)("Global Variables bootstrap (real Postgres)", () => {
  let pool: Pool;
  let loader: typeof import("@/lib/editor/bootstrap/load-globals");
  let mut: typeof import("@/lib/editor/write/global-mutations");

  const run = randomUUID().slice(0, 8);
  const org = `org_${run}`;
  const orgOther = `orgO_${run}`;
  const A = { organizationId: org, funnelId: `funA_${run}`, campaignId: `camp_funA_${run}` };
  const A2 = { organizationId: org, funnelId: `funA2_${run}`, campaignId: `camp_funA2_${run}` };
  const B = { organizationId: orgOther, funnelId: `funB_${run}`, campaignId: `camp_funB_${run}` };

  const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    (await pool.query(sql, params)).rows as T[];

  async function seedFunnel(o: string, funnel: string) {
    await pool.query(`INSERT INTO organization (id, name, created_at) VALUES ($1, $1, now()) ON CONFLICT DO NOTHING`, [o]);
    await pool.query(`INSERT INTO campaigns (id, organization_id, name) VALUES ($1, $2, 'c')`, [`camp_${funnel}`, o]);
    await pool.query(`INSERT INTO funnels (id, organization_id, campaign_id, name) VALUES ($1, $2, $3, 'F')`, [funnel, o, `camp_${funnel}`]);
  }
  const addFolder = async (o: string) =>
    (await q<{ id: string }>(`INSERT INTO asset_folders (organization_id, name) VALUES ($1, 'F') RETURNING id`, [o]))[0].id;
  // In a FOLDER, so it is NOT part of the library's first root page: it can
  // only reach the bootstrap through the referenced-assets wave.
  const addFolderedAsset = async (o: string, folderId: string) =>
    (
      await q<{ id: string }>(
        `INSERT INTO assets (organization_id, filename, public_url, mime_type, asset_folder_id)
         VALUES ($1, 'f.png', 'https://x.test/f.png', 'image/png', $2) RETURNING id`,
        [o, folderId],
      )
    )[0].id;

  let n = 0;
  const nm = (p = "G") => `${p}_${run}_${++n}`;

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    pool = new Pool({ connectionString: URL });
    loader = await import("@/lib/editor/bootstrap/load-globals");
    mut = await import("@/lib/editor/write/global-mutations");
    await seedFunnel(org, A.funnelId);
    await seedFunnel(org, A2.funnelId);
    await seedFunnel(orgOther, B.funnelId);
  });

  afterAll(async () => {
    await pool?.query(`DELETE FROM organization WHERE id = ANY($1)`, [[org, orgOther]]);
    await pool?.end();
  });

  describe("loadGlobalsBootstrap", () => {
    it("returns [] for a funnel with no globals", async () => {
      expect(await loader.loadGlobalsBootstrap(A2.funnelId)).toEqual([]);
    });

    it("returns only the requested funnel's globals, never a sibling's or another org's", async () => {
      const a = await mut.createGlobalVariable(A, { name: nm("a"), type: "text", value: "A" });
      await mut.createGlobalVariable(B, { name: nm("b"), type: "text", value: "B" });
      await mut.createGlobalVariable({ ...A, funnelId: A2.funnelId }, { name: nm("a2"), type: "text", value: "A2" });

      const ids = (await loader.loadGlobalsBootstrap(A.funnelId)).map((x) => x.id);
      expect(ids).toContain(a.id);
      const rows = await q<{ funnel_id: string }>(
        `SELECT funnel_id FROM global_variables WHERE id = ANY($1)`,
        [ids],
      );
      expect(new Set(rows.map((r) => r.funnel_id))).toEqual(new Set([A.funnelId]));
    });

    it("returns the editor shape (draft, not deleted)", async () => {
      const g = await mut.createGlobalVariable(A, { name: nm(), type: "text", value: "x" });
      const found = (await loader.loadGlobalsBootstrap(A.funnelId)).find((x) => x.id === g.id);
      expect(found).toEqual(g);
      expect(found).toMatchObject({ is_published: false, deleted_at: null });
    });

    it("lists in exactly the order listGlobalVariables does", async () => {
      await mut.createGlobalVariable(A, { name: nm("z"), type: "text" });
      await mut.createGlobalVariable(A, { name: nm("a"), type: "text", order: 0 });
      await mut.createGlobalVariable(A, { name: nm("m"), type: "text" });

      const viaLoader = (await loader.loadGlobalsBootstrap(A.funnelId)).map((x) => x.id);
      const viaList = (await mut.listGlobalVariables(A)).map((x) => x.id);
      expect(viaLoader).toEqual(viaList);
      expect(viaLoader.length).toBeGreaterThan(3);
    });

    it("refuses an empty funnel id instead of widening the query", async () => {
      await expect(loader.loadGlobalsBootstrap("")).rejects.toThrow(/missing funnelId/);
      await expect(loader.loadGlobalsBootstrap("   ")).rejects.toThrow(/missing funnelId/);
      await expect(loader.loadGlobalsBootstrap(undefined as unknown as string)).rejects.toThrow(/missing funnelId/);
    });
  });

  describe("resolveEditorBootstrap", () => {
    const campaignRow = (f: { organizationId: string; funnelId: string; campaignId: string }) => ({
      id: f.campaignId,
      organizationId: f.organizationId,
    });

    it("delivers a ready globals section for the campaign's funnel", async () => {
      const f = { organizationId: org, funnelId: `funD_${run}`, campaignId: `camp_funD_${run}` };
      await seedFunnel(f.organizationId, f.funnelId);
      const g = await mut.createGlobalVariable(f, { name: nm("boot"), type: "text", value: "hello" });
      currentCampaign = campaignRow(f);
      const { resolveEditorBootstrap } = await import("@/lib/editor/resolve-editor-bootstrap");

      const b = await resolveEditorBootstrap(f.campaignId);

      expect(b.globals.status).toBe("ready");
      if (b.globals.status !== "ready") return;
      expect(b.globals.data.map((x) => x.id)).toEqual([g.id]);
    });

    it("preloads the asset behind an image global and an asset-link global (and not another org's)", async () => {
      const f = { organizationId: org, funnelId: `funC_${run}`, campaignId: `camp_funC_${run}` };
      await seedFunnel(f.organizationId, f.funnelId);
      const folder = await addFolder(org);
      const imageAsset = await addFolderedAsset(org, folder);
      const linkedAsset = await addFolderedAsset(org, folder);
      const unreferenced = await addFolderedAsset(org, folder);
      const foreignFolder = await addFolder(orgOther);
      const foreignAsset = await addFolderedAsset(orgOther, foreignFolder);

      await mut.createGlobalVariable(f, { name: nm("img"), type: "image", value: imageAsset });
      await mut.createGlobalVariable(f, {
        name: nm("lnk"),
        type: "link",
        value: JSON.stringify({ type: "asset", asset: { id: linkedAsset } }),
      });
      // Bypass the write layer's ownership proof: a foreign id that got in some
      // other way (legacy row, manual edit) must still never resolve.
      await pool.query(
        `INSERT INTO global_variables (funnel_id, name, type, value, "order") VALUES ($1, $2, 'image', $3, 99)`,
        [f.funnelId, nm("foreign"), foreignAsset],
      );

      currentCampaign = campaignRow(f);
      const { resolveEditorBootstrap } = await import("@/lib/editor/resolve-editor-bootstrap");
      const b = await resolveEditorBootstrap(f.campaignId);

      expect(b.assets.status).toBe("ready");
      if (b.assets.status !== "ready") return;
      const ids = b.assets.data.assets.map((a) => a.id);
      expect(ids).toContain(imageAsset);
      expect(ids).toContain(linkedAsset);
      expect(ids).not.toContain(unreferenced);
      expect(ids).not.toContain(foreignAsset);
    });

    it("degrades to an error section — and still resolves the editor — when the globals query fails", async () => {
      vi.resetModules();
      vi.doMock("@/lib/editor/bootstrap/load-globals", () => ({
        loadGlobalsBootstrap: () => Promise.reject(new Error("db exploded: secret detail")),
      }));
      try {
        currentCampaign = campaignRow(A2);
        const { resolveEditorBootstrap } = await import("@/lib/editor/resolve-editor-bootstrap");
        const b = await resolveEditorBootstrap(A2.campaignId);

        expect(b.globals).toEqual({ status: "error", error: "Failed to load globals." });
        // Generic message only — internals never reach the browser.
        expect(JSON.stringify(b.globals)).not.toContain("secret");
        // Everything else is intact.
        expect(b.pages).toEqual([]);
        expect(b.collections.status).toBe("ready");
        expect(b.assets.status).toBe("ready");
      } finally {
        vi.doUnmock("@/lib/editor/bootstrap/load-globals");
        vi.resetModules();
      }
    });
  });
});

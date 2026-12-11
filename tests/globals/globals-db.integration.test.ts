/**
 * DB-backed checks of the `global_variables` table against real Postgres:
 * defaults, every CHECK constraint, per-funnel case-insensitive name and key
 * uniqueness, the funnel foreign key and cascade deletes. Skipped unless
 * TEST_DATABASE_URL points at a scratch database that has the project's
 * migrations applied (it inserts and deletes rows):
 *
 *   createdb thawkit_test && DATABASE_URL=postgres://… npx drizzle-kit migrate
 *   TEST_DATABASE_URL=postgres://… npx vitest run --config tests/vitest.config.ts tests/globals
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";

const URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!URL)("global_variables (real Postgres)", () => {
  let pool: Pool;

  const run = randomUUID().slice(0, 8);
  const org = `org_${run}`;
  const orgOther = `orgO_${run}`;
  const funnelA = `fun_${run}`;
  const funnelB = `funO_${run}`;

  async function seed(o: string, funnel: string) {
    await pool.query(
      `INSERT INTO organization (id, name, created_at) VALUES ($1, $1, now())`,
      [o],
    );
    await pool.query(
      `INSERT INTO campaigns (id, organization_id, name) VALUES ($1, $2, 'c')`,
      [`camp_${funnel}`, o],
    );
    await pool.query(
      `INSERT INTO funnels (id, organization_id, campaign_id, name) VALUES ($1, $2, $3, 'F')`,
      [funnel, o, `camp_${funnel}`],
    );
  }

  type Row = {
    id: string;
    funnel_id: string;
    name: string;
    key: string | null;
    type: string;
    value: string | null;
    data: unknown;
    order: number;
    created_at: Date;
    updated_at: Date;
  };

  const insert = async (
    funnel: string,
    over: Partial<{
      name: string;
      key: string | null;
      type: string;
      value: string | null;
      data: unknown;
      order: number;
    }> = {},
  ) => {
    const v = {
      name: `G_${randomUUID().slice(0, 8)}`,
      key: null,
      type: "text",
      value: null,
      data: {},
      order: 0,
      ...over,
    };
    const res = await pool.query<Row>(
      `INSERT INTO global_variables (funnel_id, name, key, type, value, data, "order")
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7) RETURNING *`,
      [funnel, v.name, v.key, v.type, v.value, JSON.stringify(v.data), v.order],
    );
    return res.rows[0];
  };

  /** Asserts the statement fails with the given SQLSTATE (and constraint). */
  async function expectViolation(
    p: Promise<unknown>,
    code: string,
    constraint?: string,
  ) {
    const err = (await p.then(
      () => null,
      (e) => e,
    )) as { code?: string; constraint?: string } | null;
    expect(err, "expected the statement to be rejected").not.toBeNull();
    expect(err!.code).toBe(code);
    if (constraint) expect(err!.constraint).toBe(constraint);
  }

  beforeAll(async () => {
    pool = new Pool({ connectionString: URL });
    await seed(org, funnelA);
    await seed(orgOther, funnelB);
  });

  afterAll(async () => {
    await pool?.query(`DELETE FROM organization WHERE id = ANY($1)`, [
      [org, orgOther],
    ]);
    await pool?.end();
  });

  describe("defaults", () => {
    it("generates an id and fills data, order and timestamps", async () => {
      const row = await insert(funnelA, { name: "Defaults" });
      expect(row.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(row.data).toEqual({});
      expect(row.order).toBe(0);
      expect(row.key).toBeNull();
      expect(row.value).toBeNull();
      expect(row.created_at).toBeInstanceOf(Date);
      expect(row.updated_at).toBeInstanceOf(Date);
    });

    it("accepts every supported type", async () => {
      for (const type of [
        "text",
        "rich_text",
        "number",
        "date",
        "color",
        "image",
        "link",
      ]) {
        const row = await insert(funnelA, { name: `type-${type}`, type });
        expect(row.type).toBe(type);
      }
    });

    it("round-trips jsonb data", async () => {
      const row = await insert(funnelA, {
        name: "WithData",
        type: "date",
        data: { format: "long", nested: { a: [1, 2] } },
      });
      expect(row.data).toEqual({ format: "long", nested: { a: [1, 2] } });
    });
  });

  describe("check constraints", () => {
    it("rejects an unknown type", async () => {
      await expectViolation(
        insert(funnelA, { type: "boolean" }),
        "23514",
        "global_variables_type_check",
      );
      await expectViolation(
        insert(funnelA, { type: "" }),
        "23514",
        "global_variables_type_check",
      );
    });

    it("rejects empty, padded and over-long names", async () => {
      await expectViolation(
        insert(funnelA, { name: "" }),
        "23514",
        "global_variables_name_check",
      );
      await expectViolation(
        insert(funnelA, { name: " padded" }),
        "23514",
        "global_variables_name_check",
      );
      await expectViolation(
        insert(funnelA, { name: "padded " }),
        "23514",
        "global_variables_name_check",
      );
      await expectViolation(
        insert(funnelA, { name: "x".repeat(201) }),
        "23514",
        "global_variables_name_check",
      );
    });

    it("accepts a name of exactly 200 characters and keeps inner spaces", async () => {
      const long = "y".repeat(200);
      expect((await insert(funnelA, { name: long })).name).toBe(long);
      expect((await insert(funnelA, { name: "Company  name" })).name).toBe(
        "Company  name",
      );
    });

    it("rejects an empty or over-long key but allows NULL", async () => {
      await expectViolation(
        insert(funnelA, { key: "" }),
        "23514",
        "global_variables_key_check",
      );
      await expectViolation(
        insert(funnelA, { key: "k".repeat(201) }),
        "23514",
        "global_variables_key_check",
      );
      expect((await insert(funnelA, { key: null })).key).toBeNull();
    });

    it("bounds the stored value at 2,000,000 characters", async () => {
      const ok = await insert(funnelA, {
        name: "BigOk",
        value: "v".repeat(2_000_000),
      });
      expect(ok.value).toHaveLength(2_000_000);
      await expectViolation(
        insert(funnelA, { name: "BigBad", value: "v".repeat(2_000_001) }),
        "23514",
        "global_variables_value_check",
      );
    });

    it("requires data to be a JSON object", async () => {
      // `null` here is the jsonb value 'null' (JSON.stringify), not SQL NULL.
      for (const bad of [[], "x", 1, null]) {
        await expectViolation(
          insert(funnelA, { data: bad }),
          "23514",
          "global_variables_data_check",
        );
      }
    });

    it("rejects a negative order", async () => {
      await expectViolation(
        insert(funnelA, { order: -1 }),
        "23514",
        "global_variables_order_check",
      );
    });
  });

  describe("uniqueness", () => {
    it("rejects a duplicate name in the same funnel, case-insensitively", async () => {
      await insert(funnelA, { name: "Company name" });
      await expectViolation(
        insert(funnelA, { name: "Company name" }),
        "23505",
        "global_variables_funnel_name_unique_idx",
      );
      await expectViolation(
        insert(funnelA, { name: "COMPANY NAME" }),
        "23505",
        "global_variables_funnel_name_unique_idx",
      );
    });

    it("allows the same name in a different funnel", async () => {
      await insert(funnelA, { name: "Shared name" });
      expect((await insert(funnelB, { name: "Shared name" })).funnel_id).toBe(
        funnelB,
      );
    });

    it("enforces key uniqueness per funnel, only when a key is set", async () => {
      await insert(funnelA, { name: "K1", key: "brand" });
      await expectViolation(
        insert(funnelA, { name: "K2", key: "brand" }),
        "23505",
        "global_variables_funnel_key_unique_idx",
      );
      // other funnel: fine; NULL keys never collide
      await insert(funnelB, { name: "K3", key: "brand" });
      await insert(funnelA, { name: "N1", key: null });
      await insert(funnelA, { name: "N2", key: null });
    });

    it("lets an UPDATE rename a row but not into a collision", async () => {
      const a = await insert(funnelA, { name: "Rename me" });
      await insert(funnelA, { name: "Taken" });
      await pool.query(`UPDATE global_variables SET name = 'Renamed' WHERE id = $1`, [a.id]);
      await expectViolation(
        pool.query(`UPDATE global_variables SET name = 'taken' WHERE id = $1`, [a.id]),
        "23505",
        "global_variables_funnel_name_unique_idx",
      );
    });
  });

  describe("ownership", () => {
    it("rejects a global for a funnel that does not exist", async () => {
      await expectViolation(
        insert(`missing_${run}`, { name: "Orphan" }),
        "23503",
        "global_variables_funnel_id_funnels_id_fkey",
      );
    });

    it("cascades when the funnel is deleted, leaving other funnels untouched", async () => {
      const scratchOrg = `orgS_${run}`;
      const scratchFunnel = `funS_${run}`;
      await seed(scratchOrg, scratchFunnel);
      await insert(scratchFunnel, { name: "Doomed 1" });
      await insert(scratchFunnel, { name: "Doomed 2" });
      const before = await pool.query(
        `SELECT count(*)::int AS n FROM global_variables WHERE funnel_id = ANY($1)`,
        [[funnelA, funnelB]],
      );

      await pool.query(`DELETE FROM funnels WHERE id = $1`, [scratchFunnel]);

      const gone = await pool.query(
        `SELECT count(*)::int AS n FROM global_variables WHERE funnel_id = $1`,
        [scratchFunnel],
      );
      expect(gone.rows[0].n).toBe(0);
      const after = await pool.query(
        `SELECT count(*)::int AS n FROM global_variables WHERE funnel_id = ANY($1)`,
        [[funnelA, funnelB]],
      );
      expect(after.rows[0].n).toBe(before.rows[0].n);
      await pool.query(`DELETE FROM organization WHERE id = $1`, [scratchOrg]);
    });

    it("cascades all the way from the organization", async () => {
      const o = `orgC_${run}`;
      const f = `funC_${run}`;
      await seed(o, f);
      await insert(f, { name: "ViaOrg" });
      await pool.query(`DELETE FROM organization WHERE id = $1`, [o]);
      const r = await pool.query(
        `SELECT count(*)::int AS n FROM global_variables WHERE funnel_id = $1`,
        [f],
      );
      expect(r.rows[0].n).toBe(0);
    });
  });

  describe("listing", () => {
    it("returns a funnel's globals ordered by order then created_at, isolated per funnel", async () => {
      const o = `orgL_${run}`;
      const f = `funL_${run}`;
      await seed(o, f);
      const c = await insert(f, { name: "C", order: 2 });
      const a = await insert(f, { name: "A", order: 0 });
      const b = await insert(f, { name: "B", order: 0 });
      const { rows } = await pool.query<Row>(
        `SELECT * FROM global_variables WHERE funnel_id = $1 ORDER BY "order" ASC, created_at ASC`,
        [f],
      );
      expect(rows.map((r) => r.id)).toEqual([a.id, b.id, c.id]);
      await pool.query(`DELETE FROM organization WHERE id = $1`, [o]);
    });
  });
});

/**
 * DB-backed checks of the Global Variables write layer against real Postgres:
 * CRUD, tenant (funnel / organization) isolation, per-type value validation,
 * asset / page reference proofs, name + key conflicts, type changes,
 * serialized creates and the per-funnel cap. Skipped unless TEST_DATABASE_URL
 * points at a scratch database that has the project's migrations applied (it
 * inserts and deletes rows):
 *
 *   createdb thawkit_test && DATABASE_URL=postgres://… npx drizzle-kit migrate
 *   TEST_DATABASE_URL=postgres://… npx vitest run --config tests/vitest.config.ts tests/globals
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { NotFoundError, ValidationError } from "@/lib/errors";

const URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!URL)("Global Variables write layer (real Postgres)", () => {
  let pool: Pool;
  let mut: typeof import("@/lib/editor/write/global-mutations");
  let limits: typeof import("@/lib/editor/write/global-schemas");

  const run = randomUUID().slice(0, 8);
  const org = `org_${run}`;
  const orgOther = `orgO_${run}`;
  // Two funnels in the SAME organization + one funnel in ANOTHER organization.
  const A = { organizationId: org, funnelId: `funA_${run}` };
  const A2 = { organizationId: org, funnelId: `funA2_${run}` };
  const B = { organizationId: orgOther, funnelId: `funB_${run}` };

  const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    (await pool.query(sql, params)).rows as T[];

  async function seedOrg(o: string) {
    await pool.query(`INSERT INTO organization (id, name, created_at) VALUES ($1, $1, now())`, [o]);
  }
  async function seedFunnel(o: string, funnel: string) {
    await pool.query(`INSERT INTO campaigns (id, organization_id, name) VALUES ($1, $2, 'c')`, [`camp_${funnel}`, o]);
    await pool.query(`INSERT INTO funnels (id, organization_id, campaign_id, name) VALUES ($1, $2, $3, 'F')`, [funnel, o, `camp_${funnel}`]);
  }
  const addAsset = async (o: string, mime: string, deleted = false) =>
    (
      await q<{ id: string }>(
        `INSERT INTO assets (organization_id, filename, public_url, mime_type, deleted_at)
         VALUES ($1, 'f', 'https://x.test/f', $2, ${deleted ? "now()" : "NULL"}) RETURNING id`,
        [o, mime],
      )
    )[0].id;
  const addPage = async (funnel: string) => {
    const id = `pg_${randomUUID().slice(0, 8)}`;
    await pool.query(
      `INSERT INTO pages (id, funnel_id, slug, name, "order", page_type, layers, settings)
       VALUES ($1, $2, $3, 'Landing', 0, 'normal_page', '[]'::jsonb, '{}'::jsonb)`,
      [id, funnel, `s_${randomUUID().slice(0, 6)}`],
    );
    return id;
  };
  const link = (l: unknown) => JSON.stringify(l);
  const rowCount = async (funnel: string) =>
    (await q<{ n: number }>(`SELECT count(*)::int AS n FROM global_variables WHERE funnel_id = $1`, [funnel]))[0].n;

  let n = 0;
  const nm = (p = "G") => `${p}_${run}_${++n}`;

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    pool = new Pool({ connectionString: URL });
    mut = await import("@/lib/editor/write/global-mutations");
    limits = await import("@/lib/editor/write/global-schemas");
    await seedOrg(org);
    await seedOrg(orgOther);
    await seedFunnel(org, A.funnelId);
    await seedFunnel(org, A2.funnelId);
    await seedFunnel(orgOther, B.funnelId);
  });

  afterAll(async () => {
    await pool?.query(`DELETE FROM organization WHERE id = ANY($1)`, [[org, orgOther]]);
    await pool?.end();
  });

  describe("create + list", () => {
    it("persists a global and returns the editor shape", async () => {
      const g = await mut.createGlobalVariable(A, { name: "Company name", type: "text", value: "Acme" });
      expect(g).toMatchObject({
        name: "Company name",
        type: "text",
        value: "Acme",
        key: null,
        data: {},
        is_published: false,
        deleted_at: null,
      });
      expect(g.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(new Date(g.created_at).toString()).not.toBe("Invalid Date");
      const [row] = await q(`SELECT funnel_id, value FROM global_variables WHERE id = $1`, [g.id]);
      expect(row).toEqual({ funnel_id: A.funnelId, value: "Acme" });
    });

    it("treats an empty or omitted value as no value", async () => {
      expect((await mut.createGlobalVariable(A, { name: nm(), type: "text", value: "" })).value).toBeNull();
      expect((await mut.createGlobalVariable(A, { name: nm(), type: "text" })).value).toBeNull();
      expect((await mut.createGlobalVariable(A, { name: nm(), type: "image", value: null })).value).toBeNull();
    });

    it("assigns increasing order and honours an explicit one", async () => {
      const f = { organizationId: org, funnelId: A2.funnelId };
      const a = await mut.createGlobalVariable(f, { name: nm(), type: "text" });
      const b = await mut.createGlobalVariable(f, { name: nm(), type: "text" });
      const c = await mut.createGlobalVariable(f, { name: nm(), type: "text", order: 50 });
      expect(b.order).toBe(a.order + 1);
      expect(c.order).toBe(50);
    });

    it("lists only this funnel's globals, in order", async () => {
      const f = B;
      const x = await mut.createGlobalVariable(f, { name: "X", type: "text", order: 2 });
      const y = await mut.createGlobalVariable(f, { name: "Y", type: "text", order: 0 });
      const z = await mut.createGlobalVariable(f, { name: "Z", type: "text", order: 1 });
      const list = await mut.listGlobalVariables(f);
      expect(list.map((g) => g.id)).toEqual([y.id, z.id, x.id]);
      expect(list.every((g) => g.id !== undefined)).toBe(true);
      // another funnel never sees them
      const other = await mut.listGlobalVariables(A);
      expect(other.map((g) => g.id)).not.toEqual(expect.arrayContaining([x.id]));
    });

    it("round-trips typed data", async () => {
      const g = await mut.createGlobalVariable(A, { name: nm(), type: "date", data: { options: [{ id: "a", name: "A" }] } });
      expect(g.data).toEqual({ options: [{ id: "a", name: "A" }] });
    });
  });

  describe("conflicts", () => {
    it("rejects a duplicate name in the same funnel, case-insensitively, with a friendly message", async () => {
      const name = nm("Dup");
      await mut.createGlobalVariable(A, { name, type: "text" });
      const err = await mut.createGlobalVariable(A, { name: name.toUpperCase(), type: "text" }).catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect(err.message).toBe(`A global variable named “${name.toUpperCase()}” already exists.`);
      expect(err.fieldErrors?.name).toHaveLength(1);
      expect(err.message).not.toMatch(/global_variables|unique|constraint|idx/i);
    });

    it("allows the same name in another funnel of the same org and in another org", async () => {
      const name = nm("Shared");
      await mut.createGlobalVariable(A, { name, type: "text" });
      await mut.createGlobalVariable(A2, { name, type: "text" });
      await mut.createGlobalVariable(B, { name, type: "text" });
    });

    it("rejects a duplicate key per funnel, but allows many null keys", async () => {
      const key = `k_${run}_${++n}`;
      await mut.createGlobalVariable(A, { name: nm(), type: "text", key });
      const err = await mut.createGlobalVariable(A, { name: nm(), type: "text", key }).catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect(err.fieldErrors?.key).toBeDefined();
      await mut.createGlobalVariable(A2, { name: nm(), type: "text", key });
      await mut.createGlobalVariable(A, { name: nm(), type: "text", key: null });
      await mut.createGlobalVariable(A, { name: nm(), type: "text", key: null });
    });

    it("lets exactly one of many concurrent same-name creates win", async () => {
      const name = nm("Race");
      const results = await Promise.allSettled(
        Array.from({ length: 8 }, () => mut.createGlobalVariable(A2, { name, type: "text" })),
      );
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      for (const r of results) {
        if (r.status === "rejected") expect(r.reason).toBeInstanceOf(ValidationError);
      }
    });

    it("serializes concurrent creates: every one succeeds with a distinct order", async () => {
      const funnel = `funC_${run}`;
      await seedFunnel(org, funnel);
      const f = { organizationId: org, funnelId: funnel };
      const made = await Promise.all(
        Array.from({ length: 15 }, () => mut.createGlobalVariable(f, { name: nm("C"), type: "text" })),
      );
      expect(new Set(made.map((g) => g.order)).size).toBe(15);
      expect(Math.min(...made.map((g) => g.order))).toBe(0);
      expect(Math.max(...made.map((g) => g.order))).toBe(14);
    });
  });

  describe("value validation by type", () => {
    const bad: Array<[Parameters<typeof mut.createGlobalVariable>[1]["type"], string]> = [
      ["number", "abc"],
      ["date", "2026-12-11"],
      ["color", "red"],
      ["rich_text", "plain"],
      ["image", "not-a-uuid"],
      ["link", "nope"],
      ["link", JSON.stringify({ type: "url", url: "javascript:alert(1)" })],
    ];
    it.each(bad)("rejects an invalid %s value (%s) and stores nothing", async (type, value) => {
      const name = nm("V");
      const err = await mut.createGlobalVariable(A, { name, type, value }).catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect(err.fieldErrors?.value).toHaveLength(1);
      expect(await q(`SELECT 1 FROM global_variables WHERE funnel_id = $1 AND name = $2`, [A.funnelId, name])).toHaveLength(0);
    });

    it("stores valid values of every simple type", async () => {
      const cases: Array<[Parameters<typeof mut.createGlobalVariable>[1]["type"], string]> = [
        ["text", "Hello"],
        ["number", "-3.5"],
        ["date", "2026-12-11T10:00:00.000Z"],
        ["color", "#112233"],
        ["color", "color:var(--abc123)"],
        ["rich_text", JSON.stringify({ type: "doc", content: [] })],
        ["link", link({ type: "url", url: "https://example.com" })],
      ];
      for (const [type, value] of cases) {
        expect((await mut.createGlobalVariable(A, { name: nm(), type, value })).value).toBe(value);
      }
    });
  });

  describe("reference proofs", () => {
    it("image: accepts an image asset of the organization", async () => {
      const id = await addAsset(org, "image/png");
      expect((await mut.createGlobalVariable(A, { name: nm(), type: "image", value: id })).value).toBe(id);
    });

    it("image: rejects another organization's asset, a missing asset, a soft-deleted asset and a non-image", async () => {
      const foreign = await addAsset(orgOther, "image/png");
      const gone = await addAsset(org, "image/png", true);
      const pdf = await addAsset(org, "application/pdf");
      for (const value of [foreign, randomUUID(), gone, pdf]) {
        const err = await mut.createGlobalVariable(A, { name: nm(), type: "image", value }).catch((e) => e);
        expect(err, value).toBeInstanceOf(ValidationError);
        expect(err.message).toBe("The selected image was not found.");
      }
    });

    it("asset link: accepts any file of the org, rejects foreign ones", async () => {
      const pdf = await addAsset(org, "application/pdf");
      const foreign = await addAsset(orgOther, "application/pdf");
      await mut.createGlobalVariable(A, { name: nm(), type: "link", value: link({ type: "asset", asset: { id: pdf } }) });
      const err = await mut
        .createGlobalVariable(A, { name: nm(), type: "link", value: link({ type: "asset", asset: { id: foreign } }) })
        .catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect(err.message).toBe("The selected file was not found.");
    });

    it("page link: accepts this funnel's page, rejects another funnel's and unknown pages", async () => {
      const mine = await addPage(A.funnelId);
      const theirs = await addPage(A2.funnelId); // same org, different funnel
      const foreign = await addPage(B.funnelId);
      await mut.createGlobalVariable(A, { name: nm(), type: "link", value: link({ type: "page", page: { id: mine } }) });
      for (const id of [theirs, foreign, "pg_missing"]) {
        const err = await mut
          .createGlobalVariable(A, { name: nm(), type: "link", value: link({ type: "page", page: { id } }) })
          .catch((e) => e);
        expect(err, id).toBeInstanceOf(ValidationError);
        expect(err.message).toBe("The selected page was not found.");
      }
    });
  });

  describe("update", () => {
    it("renames, changes value, key and order, and bumps updated_at", async () => {
      const g = await mut.createGlobalVariable(A, { name: nm("U"), type: "text", value: "a" });
      await new Promise((r) => setTimeout(r, 15));
      const u = await mut.updateGlobalVariable(A, g.id, { name: nm("U2"), value: "b", key: `uk_${run}_${++n}`, order: 9 });
      expect(u).toMatchObject({ id: g.id, value: "b", order: 9, type: "text" });
      expect(u.name).not.toBe(g.name);
      expect(Date.parse(u.updated_at)).toBeGreaterThan(Date.parse(g.updated_at));
      expect(u.created_at).toBe(g.created_at);
    });

    it("only touches the fields it was given", async () => {
      const g = await mut.createGlobalVariable(A, { name: nm("P"), type: "text", value: "keep", order: 4 });
      const u = await mut.updateGlobalVariable(A, g.id, { name: nm("P2") });
      expect(u).toMatchObject({ value: "keep", order: 4, type: "text" });
    });

    it("can clear a value and a key", async () => {
      const key = `ck_${run}_${++n}`;
      const g = await mut.createGlobalVariable(A, { name: nm(), type: "text", value: "x", key });
      const u = await mut.updateGlobalVariable(A, g.id, { value: "", key: null });
      expect(u.value).toBeNull();
      expect(u.key).toBeNull();
    });

    it("validates a changed value against the stored type", async () => {
      const g = await mut.createGlobalVariable(A, { name: nm(), type: "number", value: "1" });
      const err = await mut.updateGlobalVariable(A, g.id, { value: "abc" }).catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect((await q(`SELECT value FROM global_variables WHERE id = $1`, [g.id]))[0]).toEqual({ value: "1" });
    });

    it("clears the value and data when the type changes without a new value", async () => {
      const g = await mut.createGlobalVariable(A, { name: nm(), type: "text", value: "hello", data: { options: [{ id: "a", name: "A" }] } });
      const u = await mut.updateGlobalVariable(A, g.id, { type: "number" });
      expect(u).toMatchObject({ type: "number", value: null, data: {} });
    });

    it("validates a value supplied with a type change against the NEW type", async () => {
      const g = await mut.createGlobalVariable(A, { name: nm(), type: "text", value: "hello" });
      const err = await mut.updateGlobalVariable(A, g.id, { type: "number", value: "hello" }).catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect((await q(`SELECT type, value FROM global_variables WHERE id = $1`, [g.id]))[0]).toEqual({ type: "text", value: "hello" });
      const ok = await mut.updateGlobalVariable(A, g.id, { type: "number", value: "42" });
      expect(ok).toMatchObject({ type: "number", value: "42" });
    });

    it("proves asset references on update too", async () => {
      const g = await mut.createGlobalVariable(A, { name: nm(), type: "image" });
      const foreign = await addAsset(orgOther, "image/png");
      expect(await mut.updateGlobalVariable(A, g.id, { value: foreign }).catch((e) => e)).toBeInstanceOf(ValidationError);
      const mine = await addAsset(org, "image/jpeg");
      expect((await mut.updateGlobalVariable(A, g.id, { value: mine })).value).toBe(mine);
    });

    it("reports a rename collision as a name error and leaves the row unchanged", async () => {
      const taken = nm("Taken");
      await mut.createGlobalVariable(A, { name: taken, type: "text" });
      const g = await mut.createGlobalVariable(A, { name: nm("Mine"), type: "text" });
      const err = await mut.updateGlobalVariable(A, g.id, { name: taken.toLowerCase() }).catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect(err.fieldErrors?.name).toBeDefined();
      expect((await q(`SELECT name FROM global_variables WHERE id = $1`, [g.id]))[0].name).toBe(g.name);
    });

    it("lets a global keep its own name (no self-conflict)", async () => {
      const g = await mut.createGlobalVariable(A, { name: nm(), type: "text", value: "a" });
      expect((await mut.updateGlobalVariable(A, g.id, { name: g.name, value: "b" })).value).toBe("b");
    });

    it("serializes concurrent updates of one row without corrupting it", async () => {
      const g = await mut.createGlobalVariable(A, { name: nm(), type: "number", value: "0" });
      const res = await Promise.allSettled(
        Array.from({ length: 10 }, (_, i) => mut.updateGlobalVariable(A, g.id, { value: String(i + 1) })),
      );
      expect(res.every((r) => r.status === "fulfilled")).toBe(true);
      const [row] = await q<{ value: string }>(`SELECT value FROM global_variables WHERE id = $1`, [g.id]);
      expect(Number(row.value)).toBeGreaterThanOrEqual(1);
      expect(Number(row.value)).toBeLessThanOrEqual(10);
    });
  });

  describe("tenant isolation", () => {
    it("cannot update, delete or read another funnel's global — even in the same organization", async () => {
      const g = await mut.createGlobalVariable(A, { name: nm("Iso"), type: "text", value: "secret" });
      for (const other of [A2, B]) {
        const up = await mut.updateGlobalVariable(other, g.id, { value: "hacked" }).catch((e) => e);
        expect(up).toBeInstanceOf(NotFoundError);
        const del = await mut.deleteGlobalVariable(other, g.id).catch((e) => e);
        expect(del).toBeInstanceOf(NotFoundError);
        expect(await mut.requireGlobalInFunnel(other, g.id).catch((e) => e)).toBeInstanceOf(NotFoundError);
      }
      expect((await q(`SELECT value FROM global_variables WHERE id = $1`, [g.id]))[0]).toEqual({ value: "secret" });
    });

    it("gives a missing id, a non-uuid and a foreign id the same error", async () => {
      const g = await mut.createGlobalVariable(A, { name: nm(), type: "text" });
      const errs = await Promise.all([
        mut.updateGlobalVariable(B, g.id, { value: "x" }).catch((e) => e),
        mut.updateGlobalVariable(B, randomUUID(), { value: "x" }).catch((e) => e),
        mut.updateGlobalVariable(B, "not-a-uuid", { value: "x" }).catch((e) => e),
        mut.updateGlobalVariable(B, "1; DROP TABLE global_variables", { value: "x" }).catch((e) => e),
      ]);
      for (const e of errs) {
        expect(e).toBeInstanceOf(NotFoundError);
        expect(e.message).toBe("Global variable not found.");
      }
      expect(await q(`SELECT 1 FROM global_variables LIMIT 1`)).toHaveLength(1);
    });
  });

  describe("delete", () => {
    it("hard-deletes the row", async () => {
      const g = await mut.createGlobalVariable(A, { name: nm("Del"), type: "text" });
      await mut.deleteGlobalVariable(A, g.id);
      expect(await q(`SELECT 1 FROM global_variables WHERE id = $1`, [g.id])).toHaveLength(0);
      expect((await mut.listGlobalVariables(A)).some((x) => x.id === g.id)).toBe(false);
    });

    it("reports a repeated delete as not found", async () => {
      const g = await mut.createGlobalVariable(A, { name: nm(), type: "text" });
      await mut.deleteGlobalVariable(A, g.id);
      expect(await mut.deleteGlobalVariable(A, g.id).catch((e) => e)).toBeInstanceOf(NotFoundError);
    });

    it("frees the name for reuse", async () => {
      const name = nm("Reuse");
      const g = await mut.createGlobalVariable(A, { name, type: "text" });
      await mut.deleteGlobalVariable(A, g.id);
      expect((await mut.createGlobalVariable(A, { name, type: "text" })).name).toBe(name);
    });
  });

  describe("delete protection (usage)", () => {
    let u: typeof import("@/lib/global-usage-utils");
    beforeAll(async () => {
      u = await import("@/lib/global-usage-utils");
    });

    const binding = (id: string, source = "global") => ({
      type: "field",
      data: { field_id: id, field_type: "text", relationships: [], source, ...(source === "global" ? { global_id: id } : {}) },
    });
    const textLayer = (id: string) => ({ id: `l_${id.slice(0, 4)}`, name: "text", variables: { text: binding(id) } });

    const addPageWith = async (funnel: string, name: string, layers: unknown, settings: unknown = {}) => {
      const id = `pg_${randomUUID().slice(0, 8)}`;
      await pool.query(
        `INSERT INTO pages (id, funnel_id, slug, name, "order", page_type, layers, settings)
         VALUES ($1, $2, $3, $4, 0, 'normal_page', $5::jsonb, $6::jsonb)`,
        [id, funnel, `s_${randomUUID().slice(0, 6)}`, name, JSON.stringify(layers), JSON.stringify(settings)],
      );
      return id;
    };
    const addComponent = async (o: string, name: string, cols: { layers?: unknown; variants?: unknown; variables?: unknown }) => {
      const id = `cmp_${randomUUID().slice(0, 8)}`;
      await pool.query(
        `INSERT INTO component (id, organization_id, name, layers, variants, variables) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb)`,
        [id, o, name, JSON.stringify(cols.layers ?? []), cols.variants === undefined ? null : JSON.stringify(cols.variants), cols.variables === undefined ? null : JSON.stringify(cols.variables)],
      );
      return id;
    };
    const exists = async (id: string) => (await q(`SELECT 1 FROM global_variables WHERE id = $1`, [id])).length === 1;

    /** A funnel of its own, so bindings seeded here never leak into other tests. */
    async function freshFunnel() {
      const funnelId = `funU_${randomUUID().slice(0, 8)}`;
      await seedFunnel(org, funnelId);
      return { organizationId: org, funnelId };
    }

    it("refuses to delete a global a page layer binds to, and keeps the row", async () => {
      const f = await freshFunnel();
      const g = await mut.createGlobalVariable(f, { name: nm("Used"), type: "text", value: "Acme" });
      await addPageWith(f.funnelId, "Landing", [{ id: "root", children: [textLayer(g.id)] }]);

      const err = await mut.deleteGlobalVariable(f, g.id).catch((e) => e);

      expect(err).toBeInstanceOf(ValidationError);
      expect(err.message).toMatch(/still in use/);
      expect(await exists(g.id)).toBe(true);
    });

    it.each([
      ["a page's settings", async (f: { funnelId: string }, id: string) => void (await addPageWith(f.funnelId, "P", [], { seo: { title: binding(id) } }))],
      ["a visibility condition (stored under fieldId)", async (f: { funnelId: string }, id: string) =>
        void (await addPageWith(f.funnelId, "P", [{ id: "l", variables: { conditionalVisibility: { groups: [{ id: "g", conditions: [{ id: "c", source: "collection_field", fieldId: id, operator: "is_not_empty" }] }] } } }]))],
      ["an inline variable inside a serialized rich-text document", async (f: { funnelId: string }, id: string) =>
        void (await addPageWith(f.funnelId, "P", [{ id: "l", text: JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "dynamicVariable", attrs: { variable: binding(id) } }] }] }) }]))],
      ["a component's layers", async (f: { organizationId: string }, id: string) => void (await addComponent(f.organizationId, "Hero", { layers: [textLayer(id)] }))],
      ["a component's variants", async (f: { organizationId: string }, id: string) => void (await addComponent(f.organizationId, "Hero", { variants: [{ id: "v", layers: [textLayer(id)] }] }))],
      ["a component's variables", async (f: { organizationId: string }, id: string) => void (await addComponent(f.organizationId, "Hero", { variables: [{ id: "x", default_value: binding(id) }] }))],
    ])("refuses when %s binds the global", async (_label, seed) => {
      const f = await freshFunnel();
      const g = await mut.createGlobalVariable(f, { name: nm("U"), type: "text", value: "v" });
      await seed(f, g.id);
      expect(await mut.deleteGlobalVariable(f, g.id).catch((e) => e)).toBeInstanceOf(ValidationError);
      expect(await exists(g.id)).toBe(true);
      await pool.query(`DELETE FROM component WHERE organization_id = $1 AND name = 'Hero'`, [org]);
    });

    it("allows the delete once the last binding is removed", async () => {
      const f = await freshFunnel();
      const g = await mut.createGlobalVariable(f, { name: nm("Free"), type: "text", value: "v" });
      const pageId = await addPageWith(f.funnelId, "Landing", [textLayer(g.id)]);
      expect(await mut.deleteGlobalVariable(f, g.id).catch((e) => e)).toBeInstanceOf(ValidationError);

      await pool.query(`UPDATE pages SET layers = '[]'::jsonb WHERE id = $1`, [pageId]);
      await mut.deleteGlobalVariable(f, g.id);

      expect(await exists(g.id)).toBe(false);
    });

    it("only a binding to THIS global blocks it: other globals and mere text do not", async () => {
      const f = await freshFunnel();
      const used = await mut.createGlobalVariable(f, { name: nm("A"), type: "text", value: "v" });
      const free = await mut.createGlobalVariable(f, { name: nm("B"), type: "text", value: "v" });
      await addPageWith(f.funnelId, "P", [textLayer(used.id), { id: "t", name: `note ${free.id}`, text: `mentions ${free.id}` }]);

      await mut.deleteGlobalVariable(f, free.id); // not bound — only mentioned as plain text
      expect(await exists(free.id)).toBe(false);
      expect(await mut.deleteGlobalVariable(f, used.id).catch((e) => e)).toBeInstanceOf(ValidationError);
    });

    it("scopes the scan: pages of OTHER funnels and components of OTHER organizations do not block", async () => {
      const f = await freshFunnel();
      const other = await freshFunnel(); // same org, different funnel
      const g = await mut.createGlobalVariable(f, { name: nm("Scoped"), type: "text", value: "v" });
      await addPageWith(other.funnelId, "Elsewhere", [textLayer(g.id)]);
      await addComponent(orgOther, "TheirHero", { layers: [textLayer(g.id)] });

      expect((await u.getGlobalUsage(f, g.id)).total).toBe(0);
      await mut.deleteGlobalVariable(f, g.id);
      expect(await exists(g.id)).toBe(false);
      await pool.query(`DELETE FROM component WHERE organization_id = $1 AND name = 'TheirHero'`, [orgOther]);
    });

    it("never reveals or touches another funnel's global: NotFound, row intact", async () => {
      const f = await freshFunnel();
      const theirs = await mut.createGlobalVariable(B, { name: nm("Theirs"), type: "text", value: "v" });
      await addPageWith(f.funnelId, "Mine", [textLayer(theirs.id)]); // even if OUR page names their id

      expect(await mut.deleteGlobalVariable(f, theirs.id).catch((e) => e)).toBeInstanceOf(NotFoundError);
      expect(await mut.deleteGlobalVariable(f, "../etc").catch((e) => e)).toBeInstanceOf(NotFoundError);
      expect(await exists(theirs.id)).toBe(true);
    });

    describe("getGlobalUsage", () => {
      it("lists pages and components once each, sorted by name, with a total", async () => {
        const f = await freshFunnel();
        const g = await mut.createGlobalVariable(f, { name: nm("Listed"), type: "text", value: "v" });
        await addPageWith(f.funnelId, "Pricing", [textLayer(g.id), textLayer(g.id)]); // two bindings → one entry
        await addPageWith(f.funnelId, "Landing", [textLayer(g.id)]);
        await addPageWith(f.funnelId, "Unrelated", [{ id: "x" }]);
        await addComponent(org, "Footer", { layers: [textLayer(g.id)] });

        const usage = await u.getGlobalUsage(f, g.id);

        expect(usage.pages.map((p) => p.name)).toEqual(["Landing", "Pricing"]);
        expect(usage.components.map((c) => c.name)).toEqual(["Footer"]);
        expect(usage.total).toBe(3);
        await pool.query(`DELETE FROM component WHERE organization_id = $1 AND name = 'Footer'`, [org]);
      });

      it("reports zero for an unused global", async () => {
        const f = await freshFunnel();
        const g = await mut.createGlobalVariable(f, { name: nm("Idle"), type: "text" });
        expect(await u.getGlobalUsage(f, g.id)).toEqual({ pages: [], components: [], total: 0 });
      });
    });
  });

  describe("per-funnel cap", () => {
    it("refuses to create more than MAX_GLOBALS_PER_FUNNEL, and frees a slot on delete", async () => {
      const funnel = `funCap_${run}`;
      await seedFunnel(org, funnel);
      const f = { organizationId: org, funnelId: funnel };
      const cap = limits.MAX_GLOBALS_PER_FUNNEL;
      await pool.query(
        `INSERT INTO global_variables (funnel_id, name, type, "order")
         SELECT $1, 'bulk_' || g, 'text', g FROM generate_series(0, $2::int - 1) AS g`,
        [funnel, cap],
      );
      expect(await rowCount(funnel)).toBe(cap);
      const err = await mut.createGlobalVariable(f, { name: "one-too-many", type: "text" }).catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect(err.message).toContain(String(cap));
      expect(await rowCount(funnel)).toBe(cap);

      const [victim] = await mut.listGlobalVariables(f);
      await mut.deleteGlobalVariable(f, victim.id);
      expect((await mut.createGlobalVariable(f, { name: "fits-now", type: "text" })).name).toBe("fits-now");
    });
  });
});

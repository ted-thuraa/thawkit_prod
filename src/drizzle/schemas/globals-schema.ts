// path: src/drizzle/schemas/globals-schema.ts

/**
 * ─────────────────────────────────────────────────────────────────────────
 * CMS Global Variables: site-wide typed singletons (Name / Type / Value) that
 * layers bind to through the same `FieldVariable` rails as collection fields
 * (`source: "global"`, see types/funnel.ts → `GlobalVariable`).
 *
 *   funnels (id)
 *     └─< global_variables (funnel_id)   ON DELETE CASCADE
 *
 * OWNERSHIP: `global_variables.funnel_id` → `funnels.id` (CASCADE). Same
 * decision, and same reasoning, as `collections.funnel_id` in
 * collections-schema.ts: globals are *content that pages bind to* (their ids
 * live inside page layer JSON), so they belong to the funnel — the content and
 * publish unit — not to the organization-wide library. Funnel scope keeps
 * publish, rollback, duplication and deletion self-contained.
 *
 * TENANCY: no `organization_id` column, per funnel-content-schema.ts —
 * `funnels.organization_id` is the single source of truth and queries reach it
 * by joining through `funnels`. Every read/write path must therefore filter on
 * the `funnelId` derived from the authorized campaign (`requireCampaignScope`),
 * never on a client-supplied id.
 *
 * SINGLE ROW PER GLOBAL — deliberately NOT Ycode's dual-row model.
 *   Ycode stores a draft and a published copy per global under a composite
 *   PK `(id, is_published)`, plus soft delete and signature-based change
 *   detection. ThawKit's published state already lives in
 *   `funnel_versions.compiledSchema` (see design-system-schema.ts, which makes
 *   the same call for `component` / `layer_style`). A second, parallel
 *   published copy would be a second source of truth that nothing reads, and
 *   it drags in Ycode's publish bookkeeping (in its publish route the hard
 *   delete of soft-deleted drafts runs before `publishGlobalVariables()`,
 *   which appears to let a delete-only publish report zero changes and skip
 *   cache invalidation — read from source, not executed).
 *   When the public renderer exists, snapshot globals into the compiled
 *   schema at publish time.
 *   Consequences: no `is_published`, no `deleted_at` (deletes are hard, like
 *   collections), and `id` is the sole primary key.
 *
 * VALUES are stored as text and interpreted by `type`, exactly like
 * `collection_item_values.value`: an image global holds an asset id, a link
 * global the serialized collection-link value, a rich_text global serialized
 * TipTap JSON, a date global a UTC timestamp, number/text/color their text.
 *
 * INTEGRITY is enforced in the database as defence in depth (the Server
 * Actions validate with zod first, and share the bounds exported below):
 *   - `type` is one of the supported global types (text + CHECK rather than a
 *     pg enum, matching `collection_fields.type`; enum changes are painful to
 *     migrate),
 *   - `name` is non-empty, at most GLOBAL_NAME_MAX_LENGTH chars and has no
 *     leading/trailing spaces, so the case-insensitive unique index below
 *     compares canonical names,
 *   - names are unique per funnel, case-insensitively ("Company name" and
 *     "company name" cannot coexist), because the name is what a user
 *     recognises in the binding picker,
 *   - `key` (a stable slug, unused by the UI today) is unique per funnel when
 *     present,
 *   - `value` is bounded (the same 2 MB cap as collection item values),
 *   - `data` is always a JSON object,
 *   - `order` is non-negative.
 *
 * ROW LEVEL SECURITY is intentionally NOT enabled. Like `collections` and the
 * other funnel-content tables, access control is enforced server-side in the
 * Server Actions; the app reaches Postgres directly over `pg`, never through a
 * PostgREST-style API, so RLS adds no protection here — and an RLS-enabled
 * table with no policies silently returns zero rows to any non-owner role.
 *
 * Ported from Ycode's Knex migration `20260611000001_create_global_variables_table`.
 * Column-type rationale: see auth-schema.ts. Extra-config callbacks return
 * arrays (drizzle-orm v1).
 * ─────────────────────────────────────────────────────────────────────────
 */

import {
  pgTable,
  uuid,
  text,
  integer,
  jsonb,
  timestamp,
  index,
  uniqueIndex,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { funnel } from "./campaigns-schema";
import type {
  CollectionFieldData,
  GlobalVariableType,
} from "@/types/funnel";

// ─── Shared bounds (single source for the CHECK constraints and zod) ────────

/** Longest allowed global variable name, in characters. */
export const GLOBAL_NAME_MAX_LENGTH = 200;

/** Longest allowed `key` slug, in characters. */
export const GLOBAL_KEY_MAX_LENGTH = 200;

/**
 * Longest allowed stored value, in characters. Matches `MAX_VALUE_BYTES` in
 * lib/editor/write/schemas.ts (collection item values).
 */
export const GLOBAL_VALUE_MAX_LENGTH = 2_000_000;

/**
 * Types a global may have. MUST stay identical to `GLOBAL_VARIABLE_TYPES` in
 * types/funnel.ts — this list exists because drizzle-kit loads schema files
 * outside the Next.js bundler, so a runtime import of the `@/` alias is not
 * safe here (type-only imports are erased and are fine). The compile-time
 * assertion below fails the build if a type is added to or removed from
 * `GlobalVariableType` without updating this list, and
 * tests/globals/globals-schema.test.ts asserts runtime equality with
 * `GLOBAL_VARIABLE_TYPES`.
 */
export const GLOBAL_VARIABLE_DB_TYPES = [
  "text",
  "rich_text",
  "number",
  "date",
  "color",
  "image",
  "link",
] as const satisfies readonly GlobalVariableType[];

type AssertNever<T extends never> = T;
/** Compile-time exhaustiveness: every `GlobalVariableType` is listed above. */
export type GlobalVariableTypesCovered = AssertNever<
  Exclude<GlobalVariableType, (typeof GLOBAL_VARIABLE_DB_TYPES)[number]>
>;

const typeListSql = sql.raw(
  GLOBAL_VARIABLE_DB_TYPES.map((t) => `'${t}'`).join(", "),
);

// ─── Global variables ───────────────────────────────────────────────────────

export const globalVariable = pgTable(
  "global_variables",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    funnelId: text("funnel_id")
      .notNull()
      .references(() => funnel.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // Stable slug for resolution/imports; normal runtime binding uses `id`.
    key: text("key"),
    type: text("type").notNull().$type<GlobalVariableType>(),
    // Stored as text and cast based on `type` (see header).
    value: text("value"),
    // Type-specific configuration (format, options).
    data: jsonb("data").notNull().$type<CollectionFieldData>().default({}),
    order: integer("order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [
    // Names are unique per funnel, case-insensitively. Its leading column also
    // serves every "all globals of this funnel" lookup, so no separate
    // `funnel_id` index is needed.
    uniqueIndex("global_variables_funnel_name_unique_idx").on(
      t.funnelId,
      sql`lower(${t.name})`,
    ),
    // `key` is unique per funnel, but only when set.
    uniqueIndex("global_variables_funnel_key_unique_idx")
      .on(t.funnelId, t.key)
      .where(sql`${t.key} IS NOT NULL`),
    // Backs the ordered listing the editor loads (order, then creation time).
    index("global_variables_funnel_order_idx").on(
      t.funnelId,
      t.order,
      t.createdAt,
    ),
    check(
      "global_variables_type_check",
      sql`${t.type} IN (${typeListSql})`,
    ),
    check(
      "global_variables_name_check",
      sql`char_length(${t.name}) BETWEEN 1 AND ${sql.raw(String(GLOBAL_NAME_MAX_LENGTH))} AND ${t.name} = btrim(${t.name})`,
    ),
    check(
      "global_variables_key_check",
      sql`${t.key} IS NULL OR char_length(${t.key}) BETWEEN 1 AND ${sql.raw(String(GLOBAL_KEY_MAX_LENGTH))}`,
    ),
    check(
      "global_variables_value_check",
      sql`${t.value} IS NULL OR char_length(${t.value}) <= ${sql.raw(String(GLOBAL_VALUE_MAX_LENGTH))}`,
    ),
    check(
      "global_variables_data_check",
      sql`jsonb_typeof(${t.data}) = 'object'`,
    ),
    check("global_variables_order_check", sql`${t.order} >= 0`),
  ],
);

export type GlobalVariableRow = typeof globalVariable.$inferSelect;
export type NewGlobalVariableRow = typeof globalVariable.$inferInsert;

import { describe, expect, it } from "vitest";
import { getTableConfig } from "drizzle-orm/pg-core";
import * as schema from "@/drizzle/schema";
import {
  GLOBAL_KEY_MAX_LENGTH,
  GLOBAL_NAME_MAX_LENGTH,
  GLOBAL_VALUE_MAX_LENGTH,
  GLOBAL_VARIABLE_DB_TYPES,
  globalVariable,
} from "@/drizzle/schemas/globals-schema";
import { GLOBAL_VARIABLE_TYPES } from "@/types/funnel";

/**
 * Structural guarantees of the `global_variables` table definition. These run
 * without a database; the constraint behaviour itself is covered against real
 * Postgres in globals-db.integration.test.ts.
 */
const config = getTableConfig(globalVariable);
const col = (name: string) => config.columns.find((c) => c.name === name)!;

describe("global_variables schema definition", () => {
  it("is exported from the schema barrel under the db.query key", () => {
    expect(schema.globalVariable).toBe(globalVariable);
    expect(config.name).toBe("global_variables");
  });

  it("keeps the DB type list identical to GLOBAL_VARIABLE_TYPES", () => {
    expect([...GLOBAL_VARIABLE_DB_TYPES].sort()).toEqual(
      [...GLOBAL_VARIABLE_TYPES].sort(),
    );
  });

  it("is a single-row table: sole `id` PK, no draft/published or soft-delete columns", () => {
    expect(col("id").primary).toBe(true);
    expect(config.columns.filter((c) => c.primary).map((c) => c.name)).toEqual([
      "id",
    ]);
    expect(config.primaryKeys).toHaveLength(0);
    const names = config.columns.map((c) => c.name);
    expect(names).not.toContain("is_published");
    expect(names).not.toContain("deleted_at");
    expect(names).not.toContain("organization_id");
  });

  it("marks the required columns NOT NULL and the optional ones nullable", () => {
    for (const n of [
      "id",
      "funnel_id",
      "name",
      "type",
      "data",
      "order",
      "created_at",
      "updated_at",
    ]) {
      expect(col(n).notNull, n).toBe(true);
    }
    expect(col("key").notNull).toBe(false);
    expect(col("value").notNull).toBe(false);
  });

  it("is owned by a funnel and cascades on funnel delete", () => {
    expect(config.foreignKeys).toHaveLength(1);
    const fk = config.foreignKeys[0];
    const ref = fk.reference();
    expect(ref.columns.map((c) => c.name)).toEqual(["funnel_id"]);
    expect(getTableConfig(ref.foreignTable).name).toBe("funnels");
    expect(fk.onDelete).toBe("cascade");
  });

  it("declares the name/key uniqueness and ordered-listing indexes", () => {
    const byName = new Map(config.indexes.map((i) => [i.config.name, i]));
    expect(byName.get("global_variables_funnel_name_unique_idx")?.config.unique).toBe(true);
    expect(byName.get("global_variables_funnel_key_unique_idx")?.config.unique).toBe(true);
    expect(byName.get("global_variables_funnel_key_unique_idx")?.config.where).toBeDefined();
    expect(byName.get("global_variables_funnel_order_idx")?.config.unique).toBeFalsy();
  });

  it("declares every integrity CHECK constraint", () => {
    expect(config.checks.map((c) => c.name).sort()).toEqual([
      "global_variables_data_check",
      "global_variables_key_check",
      "global_variables_name_check",
      "global_variables_order_check",
      "global_variables_type_check",
      "global_variables_value_check",
    ]);
  });

  it("exports bounds matching the collection write limits", () => {
    expect(GLOBAL_NAME_MAX_LENGTH).toBe(200);
    expect(GLOBAL_KEY_MAX_LENGTH).toBe(200);
    expect(GLOBAL_VALUE_MAX_LENGTH).toBe(2_000_000);
  });
});

// path: src/lib/editor/bootstrap/load-globals.ts

import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { globalVariable } from "@/drizzle/schemas/globals-schema";
import type { GlobalVariable } from "@/types/funnel";
import { assertTenantId } from "./instrument";
import { globalVariableFromRow } from "./mappers";

/**
 * Global Variables bootstrap loader — the server-side replacement for the
 * editor's former client round-trip (`listGlobalVariablesAction` fired from
 * the Globals manager on first open). Loading them with the rest of the
 * bootstrap means the canvas resolves `source: "global"` bindings on the
 * very first paint instead of rendering empty values until the manager has
 * been opened.
 *
 * TENANCY: globals are scoped by `funnelId` (see globals-schema.ts). The id
 * always comes from the campaign's validated funnel row, never from client
 * input, and `assertTenantId` refuses an empty one — RQB/drizzle filters
 * built from `undefined` can silently widen a query.
 *
 * ORDER: identical to `listGlobalVariables` (order, created_at, id) so the
 * bootstrap and the on-demand reload can never disagree about the list.
 *
 * DRAFT ONLY: ThawKit keeps one row per global (published state lives in
 * `funnel_versions.compiledSchema`), so there is no `is_published` pin to
 * apply — and no soft-delete filter, because deletes are hard.
 */
export async function loadGlobalsBootstrap(
  funnelId: string,
): Promise<GlobalVariable[]> {
  const id = assertTenantId("funnelId", funnelId);

  const rows = await db
    .select()
    .from(globalVariable)
    .where(eq(globalVariable.funnelId, id))
    .orderBy(
      asc(globalVariable.order),
      asc(globalVariable.createdAt),
      asc(globalVariable.id),
    );

  return rows.map(globalVariableFromRow);
}

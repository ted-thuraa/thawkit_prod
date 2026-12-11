// path: src/lib/editor/write/global-mutations.ts

import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { page } from "@/drizzle/schemas/funnel-content-schema";
import {
  globalVariable,
  type GlobalVariableRow,
} from "@/drizzle/schemas/globals-schema";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { isValidAssetForField } from "@/lib/collection-field-utils";
import { getGlobalUsage } from "@/lib/global-usage-utils";
import { loadAssetsByIds } from "@/lib/editor/bootstrap/load-assets";
import { globalVariableFromRow } from "@/lib/editor/bootstrap/mappers";
import type { CampaignScope } from "@/lib/editor/read/guards";
import type {
  CollectionFieldData,
  GlobalVariable,
  GlobalVariableType,
} from "@/types/funnel";
import {
  extractGlobalValueRefs,
  isUuidString,
  validateGlobalValue,
} from "./global-values";
import {
  MAX_GLOBALS_PER_FUNNEL,
  type CreateGlobalVariableInput,
  type UpdateGlobalVariableInput,
} from "./global-schemas";

/**
 * ─────────────────────────────────────────────────────────────────────────
 * Global Variables write layer (Drizzle). The server-side counterpart of
 * Ycode's `/ycode/api/globals/*` routes + `globalVariableRepository`.
 *
 * INVARIANTS
 *  - Callers pass a `CampaignScope` from `requireCampaignScope` (auth +
 *    `editCampaignContent` gate; the funnel is derived server-side). EVERY
 *    statement here is filtered by `scope.funnelId`, so a valid campaign
 *    never reaches another funnel's globals by id. A non-UUID, a missing id
 *    and another funnel's id are indistinguishable to the caller.
 *  - One row per global (see globals-schema.ts). Deletes are HARD deletes.
 *  - A value is validated against the variable's EFFECTIVE type before it is
 *    stored, and anything it points at (image asset, asset link, page link)
 *    is proven to belong to the caller's organization / funnel.
 *  - Changing a variable's type without sending a new value clears the old
 *    value (and `data`) — a value is never kept under a type it doesn't fit.
 *  - Creates for one funnel are serialized with a transaction-scoped advisory
 *    lock, so the per-funnel cap and the assigned `order` are exact.
 *  - Name / key conflicts are reported as friendly `ValidationError`s; the
 *    unique indexes remain the authority (they close the race the pre-check
 *    would leave).
 *
 *  - A global that pages or components still bind to cannot be deleted
 *    (`getGlobalUsage`), so a delete never leaves silently-empty bindings.
 *    The check and the delete are not one atomic step (layer trees are jsonb
 *    saved by autosave and cannot be row-locked): a binding saved in the gap
 *    resolves to an empty value, which is the editor's existing behaviour for
 *    an unresolvable binding — never an error.
 * ─────────────────────────────────────────────────────────────────────────
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const NAME_INDEX = "global_variables_funnel_name_unique_idx";
const KEY_INDEX = "global_variables_funnel_key_unique_idx";

// ─── Helpers ────────────────────────────────────────────────────────────────

/** `""` and `null`/`undefined` mean "no value" (same convention as items). */
function normalizeValue(value: string | null | undefined): string | null {
  return value === undefined || value === null || value === "" ? null : value;
}

function notFound(globalId: string): NotFoundError {
  return new NotFoundError("Global variable not found.", { globalId });
}

/** Digs the Postgres error (SQLSTATE + constraint) out of a driver wrapper. */
function pgError(
  error: unknown,
): { code: string; constraint?: string } | null {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth++) {
    if (typeof current === "object") {
      const { code, constraint } = current as {
        code?: unknown;
        constraint?: unknown;
      };
      if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) {
        return {
          code,
          constraint: typeof constraint === "string" ? constraint : undefined,
        };
      }
      current = (current as { cause?: unknown }).cause;
    } else {
      break;
    }
  }
  return null;
}

/** Maps a unique-index violation to the message the user can act on. */
function translateWriteError(
  error: unknown,
  input: { name?: string },
): unknown {
  const pg = pgError(error);
  if (pg?.code === "23505") {
    if (pg.constraint === NAME_INDEX) {
      const message = input.name
        ? `A global variable named “${input.name}” already exists.`
        : "A global variable with this name already exists.";
      return new ValidationError(message, { name: [message] });
    }
    if (pg.constraint === KEY_INDEX) {
      const message = "A global variable with this key already exists.";
      return new ValidationError(message, { key: [message] });
    }
  }
  return error;
}

/**
 * Format + reference validation of a (non-null) value for `type`. Throws a
 * `ValidationError` keyed on `value`.
 */
async function assertValueValid(
  scope: CampaignScope,
  type: GlobalVariableType,
  value: string,
): Promise<void> {
  const formatIssue = validateGlobalValue(type, value);
  if (formatIssue) {
    throw new ValidationError(formatIssue, { value: [formatIssue] });
  }

  const refs = extractGlobalValueRefs(type, value);

  if (refs.assetIds.length > 0) {
    const found = new Map(
      (await loadAssetsByIds(scope.organizationId, refs.assetIds)).map((a) => [
        a.id,
        a,
      ]),
    );
    for (const id of refs.assetIds) {
      const asset = found.get(id);
      // An image global must hold an image; an asset link may point at any file.
      const ok = asset && (type !== "image" || isValidAssetForField(asset, "image"));
      if (!ok) {
        const message =
          type === "image"
            ? "The selected image was not found."
            : "The selected file was not found.";
        throw new ValidationError(message, { value: [message] });
      }
    }
  }

  for (const pageId of refs.pageIds) {
    const [row] = await db
      .select({ id: page.id })
      .from(page)
      .where(and(eq(page.id, pageId), eq(page.funnelId, scope.funnelId)))
      .limit(1);
    if (!row) {
      const message = "The selected page was not found.";
      throw new ValidationError(message, { value: [message] });
    }
  }
}

/** Loads one global of THIS funnel, or throws the uniform not-found error. */
export async function requireGlobalInFunnel(
  scope: CampaignScope,
  globalId: string,
): Promise<GlobalVariableRow> {
  if (!isUuidString(globalId)) throw notFound(globalId);
  const [row] = await db
    .select()
    .from(globalVariable)
    .where(
      and(
        eq(globalVariable.id, globalId),
        eq(globalVariable.funnelId, scope.funnelId),
      ),
    )
    .limit(1);
  if (!row) throw notFound(globalId);
  return row;
}

// ─── Reads ──────────────────────────────────────────────────────────────────

/** All globals of the funnel, in display order. */
export async function listGlobalVariables(
  scope: CampaignScope,
): Promise<GlobalVariable[]> {
  const rows = await db
    .select()
    .from(globalVariable)
    .where(eq(globalVariable.funnelId, scope.funnelId))
    .orderBy(
      asc(globalVariable.order),
      asc(globalVariable.createdAt),
      asc(globalVariable.id),
    );
  return rows.map(globalVariableFromRow);
}

// ─── Writes ─────────────────────────────────────────────────────────────────

export async function createGlobalVariable(
  scope: CampaignScope,
  input: CreateGlobalVariableInput,
): Promise<GlobalVariable> {
  const value = normalizeValue(input.value);
  if (value !== null) await assertValueValid(scope, input.type, value);

  try {
    const created = await db.transaction(async (tx: Tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`global_variables:${scope.funnelId}`}))`,
      );

      const [stats] = await tx
        .select({
          count: sql<number>`count(*)::int`,
          max: sql<number | null>`max(${globalVariable.order})`,
        })
        .from(globalVariable)
        .where(eq(globalVariable.funnelId, scope.funnelId));

      if ((stats?.count ?? 0) >= MAX_GLOBALS_PER_FUNNEL) {
        throw new ValidationError(
          `A funnel can have at most ${MAX_GLOBALS_PER_FUNNEL} global variables.`,
        );
      }

      const [row] = await tx
        .insert(globalVariable)
        .values({
          funnelId: scope.funnelId,
          name: input.name,
          key: input.key ?? null,
          type: input.type,
          value,
          data: (input.data ?? {}) as CollectionFieldData,
          order: input.order ?? (stats?.max ?? -1) + 1,
        })
        .returning();
      return row;
    });
    return globalVariableFromRow(created);
  } catch (error) {
    throw translateWriteError(error, input);
  }
}

export async function updateGlobalVariable(
  scope: CampaignScope,
  globalId: string,
  input: UpdateGlobalVariableInput,
): Promise<GlobalVariable> {
  if (!isUuidString(globalId)) throw notFound(globalId);

  try {
    const updated = await db.transaction(async (tx: Tx) => {
      // Lock the row so a concurrent type/value change can't interleave
      // between the read below and the write.
      const [existing] = await tx
        .select()
        .from(globalVariable)
        .where(
          and(
            eq(globalVariable.id, globalId),
            eq(globalVariable.funnelId, scope.funnelId),
          ),
        )
        .for("update")
        .limit(1);
      if (!existing) throw notFound(globalId);

      const type = input.type ?? existing.type;
      const typeChanged = type !== existing.type;

      // A type change with no new value clears the old one rather than
      // carrying a value the new type may not accept.
      const value =
        input.value !== undefined
          ? normalizeValue(input.value)
          : typeChanged
            ? null
            : existing.value;
      const data =
        input.data !== undefined
          ? (input.data as CollectionFieldData)
          : typeChanged
            ? ({} as CollectionFieldData)
            : existing.data;

      if (value !== null && (typeChanged || value !== existing.value)) {
        await assertValueValid(scope, type, value);
      }

      const [row] = await tx
        .update(globalVariable)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.key !== undefined ? { key: input.key } : {}),
          ...(input.order !== undefined ? { order: input.order } : {}),
          type,
          value,
          data,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(globalVariable.id, globalId),
            eq(globalVariable.funnelId, scope.funnelId),
          ),
        )
        .returning();
      if (!row) throw notFound(globalId);
      return row;
    });
    return globalVariableFromRow(updated);
  } catch (error) {
    throw translateWriteError(error, input);
  }
}

export async function deleteGlobalVariable(
  scope: CampaignScope,
  globalId: string,
): Promise<void> {
  // Existence + ownership first, so a foreign / unknown id gets the same
  // NotFound as before and never reveals usage information.
  const row = await requireGlobalInFunnel(scope, globalId);

  const usage = await getGlobalUsage(scope, row.id);
  if (usage.total > 0) {
    throw new ValidationError(
      "This global variable is still in use. Remove its usages before deleting it.",
      undefined,
      { globalId: row.id, total: usage.total },
    );
  }

  const deleted = await db
    .delete(globalVariable)
    .where(
      and(
        eq(globalVariable.id, globalId),
        eq(globalVariable.funnelId, scope.funnelId),
      ),
    )
    .returning({ id: globalVariable.id });
  if (deleted.length === 0) throw notFound(globalId);
}

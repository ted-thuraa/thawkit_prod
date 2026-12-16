// path: src/lib/editor/write/score-tier-mutations.ts

import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { funnel } from "@/drizzle/schemas/campaigns-schema";
import type { CampaignScope } from "@/lib/editor/read/guards";
import { NotFoundError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import {
  areScoreTiersEqual,
  readStoredScoreTiers,
  type ScoreTier,
} from "@/lib/scoring";

/**
 * Reads and writes a funnel's score tiers (`funnels.score_tiers`). The funnel
 * id always comes from the server-derived `CampaignScope`, never the client.
 */

/** Stored tiers, normalized. An unreadable stored value reads as the defaults (and is logged). */
export function scoreTiersFromRow(
  raw: unknown,
  context: Record<string, unknown>,
): ScoreTier[] {
  const { tiers, isFallback } = readStoredScoreTiers(raw);
  if (isFallback) {
    logger.warn("Stored score tiers are invalid; using the defaults", context);
  }
  return tiers;
}

export type UpdateScoreTiersResult =
  | { status: "saved"; tiers: ScoreTier[] }
  /**
   * The stored tiers no longer match the ones the editor started from —
   * another session saved in between. Nothing was written; `tiers` is what
   * is stored now, so the client can show it and let the user decide.
   */
  | { status: "conflict"; tiers: ScoreTier[] };

/**
 * Replaces the funnel's tiers with `tiers` (already validated and normalized
 * by `scoreTiersSchema`) — but only if the stored tiers still equal
 * `expected`, the list the user's edit was based on. The row is locked for
 * the compare-and-write, so two concurrent saves cannot both win.
 *
 * Comparison happens on the NORMALIZED stored value (same reader the editor
 * bootstrap uses), so a stored value that reads as the defaults compares
 * equal to the defaults the editor was shown.
 */
export async function updateScoreTiers(
  scope: CampaignScope,
  tiers: ScoreTier[],
  expected: ScoreTier[],
): Promise<UpdateScoreTiersResult> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ scoreTiers: funnel.scoreTiers })
      .from(funnel)
      .where(eq(funnel.id, scope.funnelId))
      .for("update");

    if (!row) {
      throw new NotFoundError("Campaign not found.", {
        funnelId: scope.funnelId,
      });
    }

    const current = scoreTiersFromRow(row.scoreTiers, {
      funnelId: scope.funnelId,
    });
    if (!areScoreTiersEqual(current, expected)) {
      return { status: "conflict", tiers: current };
    }

    await tx
      .update(funnel)
      .set({ scoreTiers: tiers })
      .where(eq(funnel.id, scope.funnelId));

    return { status: "saved", tiers };
  });
}

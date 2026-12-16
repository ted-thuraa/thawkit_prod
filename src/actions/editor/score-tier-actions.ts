// path: src/actions/editor/score-tier-actions.ts

"use server";

import { z } from "zod";
import { toErrorResult } from "@/lib/editor/read/action-result";
import { requireCampaignScope } from "@/lib/editor/read/guards";
import type { ActionResult } from "@/lib/editor/read/types";
import {
  updateScoreTiers,
  type UpdateScoreTiersResult,
} from "@/lib/editor/write/score-tier-mutations";
import { ValidationError } from "@/lib/errors";
import {
  SCORE_TIER_LIMITS,
  scoreTierSchema,
  scoreTiersSchema,
} from "@/lib/scoring";

/**
 * Score tiers (Settings → Score tiers). Same contract as the other editor
 * actions (see global-actions.ts):
 *   1. authenticate + authorize (`editCampaignContent`) and derive the funnel
 *      from the campaign — never from client input,
 *   2. validate the payload (Server Actions are public endpoints),
 *   3. write.
 * Reads need no action: the tiers arrive with the editor bootstrap.
 */

const campaignIdSchema = z.string().min(1).max(64);

const updateInputSchema = z
  .object({
    tiers: z.unknown(),
    // What the editor's edit was based on — compared, never stored.
    expected: z.array(scoreTierSchema).max(SCORE_TIER_LIMITS.maxTiers),
  })
  .strict();

export async function updateScoreTiersAction(
  campaignId: string,
  input: unknown,
): Promise<ActionResult<UpdateScoreTiersResult>> {
  try {
    const scope = await requireCampaignScope(campaignIdSchema.parse(campaignId));
    const { tiers, expected } = updateInputSchema.parse(input);

    const parsed = scoreTiersSchema.safeParse(tiers);
    if (!parsed.success) {
      // The editor validates with the same rules before saving, so this is
      // a stale or hand-crafted request — still worth a readable reason.
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "These score tiers are not valid.",
      );
    }

    return {
      success: true,
      data: await updateScoreTiers(scope, parsed.data, expected),
    };
  } catch (error) {
    return toErrorResult(error, "Failed to save the score tiers.");
  }
}

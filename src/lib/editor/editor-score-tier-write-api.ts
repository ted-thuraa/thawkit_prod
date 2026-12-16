// path: src/lib/editor/editor-score-tier-write-api.ts

import { updateScoreTiersAction } from "@/actions/editor/score-tier-actions";
import { callEditorAction } from "@/lib/editor/editor-read-api";
import type { ScoreTier } from "@/lib/scoring";

/**
 * Client adapter for the score-tier server action. Like the other editor
 * adapters it never throws and drops a result that arrives after the editor
 * moved to another campaign (see `callEditorAction`).
 */
export const scoreTiersActionsApi = {
  /** `expected`: the saved tiers the edit was based on (optimistic concurrency). */
  update: (tiers: ScoreTier[], expected: ScoreTier[]) =>
    callEditorAction((campaignId) =>
      updateScoreTiersAction(campaignId, { tiers, expected }),
    ),
};

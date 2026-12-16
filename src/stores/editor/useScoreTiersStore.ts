// path: src/stores/editor/useScoreTiersStore.ts

/**
 * Score Tiers Store
 *
 * The funnel's saved score tiers (`tiers`) plus the user's unsaved edits
 * (`draft`). Settings → Score tiers edits the draft and saves it explicitly;
 * everything else that needs tiers (later: tier selectors, score display)
 * reads `tiers`, the saved list.
 *
 * THE DRAFT LIVES HERE, NOT IN THE COMPONENT, so switching settings tabs or
 * editor areas never silently drops unsaved edits; the settings sidebar marks
 * the tab and the editor asks before the browser tab closes
 * (`useUnsavedSettingsGuard`). `draft` is null whenever it would equal the
 * saved list, so `draft !== null` means "there are unsaved changes".
 *
 * SAVES ARE SERVER-CONFIRMED and carry the saved list the edit was based on.
 * If another session saved in between, the server writes nothing and returns
 * what is stored now: `tiers` becomes that list, the user's draft is kept,
 * and `conflict` is set so the UI can explain — saving again then
 * deliberately overwrites, discarding takes the other session's version.
 *
 * Campaign-switch safety follows the globals store: `reset()` /
 * `hydrateFromBootstrap()` bump an epoch, and a response from an older epoch
 * is ignored.
 */

import { create } from "zustand";
import { scoreTiersActionsApi } from "@/lib/editor/editor-score-tier-write-api";
import {
  areScoreTiersEqual,
  normalizeScoreTiers,
  validateScoreTiers,
  type ScoreTier,
} from "@/lib/scoring";

export type SaveScoreTiersResult =
  | { ok: true }
  | { ok: false; reason: "invalid" | "conflict" | "error"; error: string };

export const SCORE_TIERS_CONFLICT_MESSAGE =
  "These score tiers were changed in another session. Review your changes, then save to overwrite them, or discard yours to keep theirs.";

interface ScoreTiersState {
  /** The saved tiers (server-confirmed). */
  tiers: ScoreTier[];
  /** Unsaved edits, or null when there are none. */
  draft: ScoreTier[] | null;
  hasLoaded: boolean;
  isSaving: boolean;
  /** Why the last save failed; cleared by the next successful save or a discard. */
  saveError: string | null;
  /** The last save hit a conflict and `tiers` now holds the other session's version. */
  conflict: boolean;
}

interface ScoreTiersActions {
  /** Applies an edit to the draft (starting from the saved tiers if there is no draft). */
  editDraft: (update: (tiers: ScoreTier[]) => ScoreTier[]) => void;
  discardDraft: () => void;
  saveDraft: () => Promise<SaveScoreTiersResult>;
  hydrateFromBootstrap: (tiers: ScoreTier[]) => void;
  reset: () => void;
}

type ScoreTiersStore = ScoreTiersState & ScoreTiersActions;

const INITIAL_STATE: ScoreTiersState = {
  tiers: [],
  draft: null,
  hasLoaded: false,
  isSaving: false,
  saveError: null,
  conflict: false,
};

/** A draft equal to the saved list is no draft at all. */
function toDraft(next: ScoreTier[], saved: ScoreTier[]): ScoreTier[] | null {
  return areScoreTiersEqual(next, saved) ? null : next;
}

export const useScoreTiersStore = create<ScoreTiersStore>((set, get) => {
  let epoch = 0;
  let inFlightSave: Promise<SaveScoreTiersResult> | null = null;

  const save = async (): Promise<SaveScoreTiersResult> => {
    const { draft, tiers: base } = get();
    if (!draft) return { ok: true };

    const issues = validateScoreTiers(draft);
    if (issues.length > 0) {
      return { ok: false, reason: "invalid", error: issues[0].message };
    }

    const requestEpoch = epoch;
    const sent = draft;
    set({ isSaving: true });

    let response: Awaited<ReturnType<typeof scoreTiersActionsApi.update>>;
    try {
      response = await scoreTiersActionsApi.update(
        normalizeScoreTiers(sent),
        base,
      );
    } catch (error) {
      response = {
        error: error instanceof Error ? error.message : "Request failed.",
      };
    }
    if (requestEpoch !== epoch) {
      return { ok: false, reason: "error", error: "The editor moved on." };
    }

    if (response.error || !response.data) {
      const error = response.error ?? "Failed to save the score tiers.";
      set({ isSaving: false, saveError: error });
      return { ok: false, reason: "error", error };
    }

    const result = response.data;
    if (result.status === "conflict") {
      set((state) => ({
        isSaving: false,
        tiers: result.tiers,
        draft: state.draft ? toDraft(state.draft, result.tiers) : null,
        conflict: true,
        saveError: SCORE_TIERS_CONFLICT_MESSAGE,
      }));
      return {
        ok: false,
        reason: "conflict",
        error: SCORE_TIERS_CONFLICT_MESSAGE,
      };
    }

    set((state) => ({
      isSaving: false,
      tiers: result.tiers,
      // Edits made while the request was in flight stay unsaved.
      draft:
        state.draft === null || state.draft === sent
          ? null
          : toDraft(state.draft, result.tiers),
      saveError: null,
      conflict: false,
    }));
    return { ok: true };
  };

  return {
    ...INITIAL_STATE,

    editDraft: (update) => {
      set((state) => {
        const next = update(state.draft ?? state.tiers);
        return {
          draft: toDraft(next, state.tiers),
          // A plain save failure is stale once the user edits again; a
          // conflict notice stays until they save or discard.
          saveError: state.conflict ? state.saveError : null,
        };
      });
    },

    discardDraft: () => {
      set({ draft: null, saveError: null, conflict: false });
    },

    saveDraft: () => {
      if (inFlightSave) return inFlightSave;
      const promise = save().finally(() => {
        if (inFlightSave === promise) inFlightSave = null;
      });
      inFlightSave = promise;
      return promise;
    },

    hydrateFromBootstrap: (tiers) => {
      epoch += 1;
      inFlightSave = null;
      set({ ...INITIAL_STATE, tiers, hasLoaded: true });
    },

    reset: () => {
      epoch += 1;
      inFlightSave = null;
      set({ ...INITIAL_STATE });
    },
  };
});

/** What the editor shows: the draft if there is one, else the saved tiers. */
export const selectEditableScoreTiers = (state: ScoreTiersState): ScoreTier[] =>
  state.draft ?? state.tiers;

export const selectHasUnsavedScoreTiers = (state: ScoreTiersState): boolean =>
  state.draft !== null;

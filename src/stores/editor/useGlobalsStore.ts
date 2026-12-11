// path: src/stores/editor/useGlobalsStore.ts

/**
 * Globals Store
 *
 * Client state for a campaign's global variables (typed Name / Type / Value
 * singletons). Provides loading and CRUD for the CMS Globals manager, and the
 * `globals` array the editor resolves bindings from (canvas, right panel, text
 * toolbar).
 *
 * Writes are SERVER-CONFIRMED, not optimistic: the store changes only after
 * the Server Action succeeds, because the server owns validation (name
 * uniqueness, per-type value checks, asset/page ownership) and any of it can
 * reject. Every write returns a `GlobalsResult` so the caller can show the
 * real reason; `loadError` is reserved for a failed LOAD so a failed save
 * never blanks the list.
 *
 * STALE-RESPONSE SAFETY. The store is a module singleton that outlives a
 * campaign, so it follows the same lifecycle as the assets / collections
 * stores: `reset()` on campaign entry, `hydrateFromBootstrap()` when the
 * server hands over the data. Each of those bumps an internal `epoch`; a
 * response that was requested under an older epoch is ignored, so a slow
 * request can never write the previous campaign's globals into the next one.
 */

import { create } from "zustand";
import { globalVariablesActionsApi } from "@/lib/editor/editor-global-write-api";
import type {
  CreateGlobalVariableData,
  GlobalVariable,
  UpdateGlobalVariableData,
} from "@/types/funnel";

/** Outcome of a write: the confirmed value, or a message safe to show. */
export type GlobalsResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string };

interface GlobalsState {
  globals: GlobalVariable[];
  /** True while a load is in flight. */
  isLoading: boolean;
  /** True once globals are known (hydrated, or a load succeeded). */
  hasLoaded: boolean;
  /** Why the last LOAD failed; cleared by the next load / hydrate / reset. */
  loadError: string | null;
}

interface GlobalsActions {
  /** Fetches the campaign's globals. Concurrent calls share one request. */
  loadGlobals: () => Promise<void>;
  createGlobal: (
    data: CreateGlobalVariableData,
  ) => Promise<GlobalsResult<GlobalVariable>>;
  updateGlobal: (
    id: string,
    data: UpdateGlobalVariableData,
  ) => Promise<GlobalsResult<GlobalVariable>>;
  deleteGlobal: (id: string) => Promise<GlobalsResult>;
  getGlobalById: (id: string) => GlobalVariable | undefined;
  /** Replaces the state with server-provided globals (editor bootstrap). */
  hydrateFromBootstrap: (globals: GlobalVariable[]) => void;
  /**
   * Records that the bootstrap could not load globals. The store stays in the
   * not-loaded state (empty list, `hasLoaded: false`) so the manager's
   * on-open `loadGlobals()` retries; `loadError` carries the reason.
   */
  setLoadError: (message: string) => void;
  /** Back to the initial state; abandons any in-flight request. */
  reset: () => void;
}

type GlobalsStore = GlobalsState & GlobalsActions;

const INITIAL_STATE: GlobalsState = {
  globals: [],
  isLoading: false,
  hasLoaded: false,
  loadError: null,
};

/** Same ordering the server lists in: order, then creation time, then id. */
function sortGlobals(globals: GlobalVariable[]): GlobalVariable[] {
  return [...globals].sort(
    (a, b) =>
      a.order - b.order ||
      a.created_at.localeCompare(b.created_at) ||
      a.id.localeCompare(b.id),
  );
}

/** Inserts or replaces by id, keeping the list in server order. */
function upsertGlobal(
  globals: GlobalVariable[],
  next: GlobalVariable,
): GlobalVariable[] {
  return sortGlobals([...globals.filter((g) => g.id !== next.id), next]);
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export const useGlobalsStore = create<GlobalsStore>((set, get) => {
  // Bumped by reset() and hydrateFromBootstrap(); a request that started under
  // an older value must not touch the store when it settles.
  let epoch = 0;
  let inFlightLoad: { epoch: number; promise: Promise<void> } | null = null;

  return {
    ...INITIAL_STATE,

    loadGlobals: () => {
      if (inFlightLoad && inFlightLoad.epoch === epoch) {
        return inFlightLoad.promise;
      }

      const requestEpoch = epoch;
      set({ isLoading: true, loadError: null });

      const run = async (): Promise<void> => {
        try {
          const response = await globalVariablesActionsApi.getAll();
          if (requestEpoch !== epoch) return;

          if (response.error) {
            set({ loadError: response.error, isLoading: false });
            return;
          }
          set({
            globals: sortGlobals(response.data ?? []),
            isLoading: false,
            hasLoaded: true,
            loadError: null,
          });
        } catch (error) {
          if (requestEpoch !== epoch) return;
          set({
            loadError: messageOf(error, "Failed to load global variables."),
            isLoading: false,
          });
        }
      };

      const promise: Promise<void> = run().finally(() => {
        if (inFlightLoad?.promise === promise) inFlightLoad = null;
      });
      inFlightLoad = { epoch: requestEpoch, promise };
      return promise;
    },

    createGlobal: async (data) => {
      const requestEpoch = epoch;
      try {
        const response = await globalVariablesActionsApi.create(data);
        if (response.error || !response.data) {
          return {
            ok: false,
            error: response.error ?? "Failed to create the global variable.",
          };
        }
        const created = response.data;
        // The write succeeded server-side either way; only touch the store
        // if it still belongs to the campaign the request was made for.
        if (requestEpoch === epoch) {
          set((state) => ({ globals: upsertGlobal(state.globals, created) }));
        }
        return { ok: true, data: created };
      } catch (error) {
        return {
          ok: false,
          error: messageOf(error, "Failed to create the global variable."),
        };
      }
    },

    updateGlobal: async (id, data) => {
      const requestEpoch = epoch;
      try {
        const response = await globalVariablesActionsApi.update(id, data);
        if (response.error || !response.data) {
          return {
            ok: false,
            error: response.error ?? "Failed to update the global variable.",
          };
        }
        const updated = response.data;
        if (requestEpoch === epoch) {
          set((state) => ({ globals: upsertGlobal(state.globals, updated) }));
        }
        return { ok: true, data: updated };
      } catch (error) {
        return {
          ok: false,
          error: messageOf(error, "Failed to update the global variable."),
        };
      }
    },

    deleteGlobal: async (id) => {
      const requestEpoch = epoch;
      try {
        const response = await globalVariablesActionsApi.delete(id);
        if (response.error) {
          return { ok: false, error: response.error };
        }
        if (requestEpoch === epoch) {
          set((state) => ({
            globals: state.globals.filter((g) => g.id !== id),
          }));
        }
        return { ok: true, data: undefined };
      } catch (error) {
        return {
          ok: false,
          error: messageOf(error, "Failed to delete the global variable."),
        };
      }
    },

    getGlobalById: (id) => get().globals.find((g) => g.id === id),

    hydrateFromBootstrap: (globals) => {
      epoch += 1;
      inFlightLoad = null;
      set({
        globals: sortGlobals(globals),
        isLoading: false,
        hasLoaded: true,
        loadError: null,
      });
    },

    setLoadError: (message) => {
      // Invalidate anything in flight: it began before this authoritative
      // "the bootstrap failed" and must not repopulate the store out of order.
      epoch += 1;
      inFlightLoad = null;
      set({ ...INITIAL_STATE, loadError: message });
    },

    reset: () => {
      epoch += 1;
      inFlightLoad = null;
      set({ ...INITIAL_STATE });
    },
  };
});

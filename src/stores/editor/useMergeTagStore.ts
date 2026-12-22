// path: src/stores/editor/useMergeTagStore.ts

import { create } from "zustand";
import type { MergeTagCatalog } from "@/lib/merge-tags/catalog";

/**
 * Result-page merge tags in the editor: the catalog of insertable tags with
 * their sample values, and whether the `{ }` picker is open (and where it
 * hangs from).
 *
 * `useMergeTagCatalogSync` (mounted by the canvas on result pages) keeps the
 * catalog current: it follows the funnel's questions, categories, tiers and
 * pages, and the simulated scores. Off a result page the catalog is null,
 * so nothing offers merge tags.
 *
 * The canvas reads `values` per layer, and only layers whose text uses a
 * merge tag subscribe to it, so a simulator tick re-renders just those.
 * Editor-only; never saved.
 */

export const EMPTY_MERGE_TAG_VALUES: Readonly<Record<string, string>> =
  Object.freeze({});

interface MergeTagState {
  /** Null when merge tags aren't offered (not a result page). */
  catalog: MergeTagCatalog | null;
  /** Merge-tag key → what the canvas shows for it. */
  values: Readonly<Record<string, string>>;
  /** The `{ }` merge-tag picker is open. */
  pickerOpen: boolean;
  /**
   * What the open picker hangs from: its `{ }` button in the text-formatting
   * toolbar, or the caret (opened from the slash menu, when that toolbar is
   * hidden because nothing is highlighted).
   */
  pickerAnchor: MergeTagPickerAnchor;
}

export type MergeTagPickerAnchor = "toolbar" | "caret";

interface MergeTagActions {
  setCatalog: (catalog: MergeTagCatalog | null) => void;
  setPickerOpen: (open: boolean, anchor?: MergeTagPickerAnchor) => void;
  reset: () => void;
}

export type MergeTagStore = MergeTagState & MergeTagActions;

const INITIAL_STATE: MergeTagState = {
  catalog: null,
  values: EMPTY_MERGE_TAG_VALUES,
  pickerOpen: false,
  pickerAnchor: "toolbar",
};

function sameValues(
  a: Readonly<Record<string, string>>,
  b: Readonly<Record<string, string>>,
): boolean {
  if (a === b) return true;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => a[key] === b[key]);
}

export const useMergeTagStore = create<MergeTagStore>((set, get) => ({
  ...INITIAL_STATE,

  setCatalog: (catalog) => {
    if (!catalog) {
      set({ catalog: null, values: EMPTY_MERGE_TAG_VALUES, pickerOpen: false });
      return;
    }
    // Keep the old values object when nothing changed, so layers using merge
    // tags don't re-render for an unrelated catalog rebuild.
    const current = get().values;
    set({
      catalog,
      values: sameValues(current, catalog.values) ? current : catalog.values,
    });
  },

  setPickerOpen: (open, anchor = "toolbar") => {
    const current = get();
    if (!open) {
      if (current.pickerOpen) set({ pickerOpen: false });
      return;
    }
    if (!current.pickerOpen || current.pickerAnchor !== anchor) {
      set({ pickerOpen: true, pickerAnchor: anchor });
    }
  },

  reset: () => set(INITIAL_STATE),
}));

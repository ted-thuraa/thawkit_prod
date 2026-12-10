// path: src/stores/editor/useQuizPreviewStore.ts

import { create } from "zustand";

/**
 * Editor-only: which question each quiz layer's canvas preview shows. Not
 * saved with the page — it only decides what the canvas displays so every part
 * can be reached and styled.
 */
interface QuizPreviewState {
  /** quiz layer id → question (collection item) id */
  byLayer: Record<string, string>;
  setPreview: (layerId: string, questionId: string) => void;
}

export const useQuizPreviewStore = create<QuizPreviewState>((set) => ({
  byLayer: {},
  setPreview: (layerId, questionId) =>
    set((state) =>
      state.byLayer[layerId] === questionId
        ? state
        : { byLayer: { ...state.byLayer, [layerId]: questionId } },
    ),
}));

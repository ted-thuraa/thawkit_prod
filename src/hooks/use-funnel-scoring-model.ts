// path: src/hooks/use-funnel-scoring-model.ts
"use client";

import { useEffect, useMemo } from "react";

import type { QuizItemInput } from "@/lib/quiz/normalize";
import {
  buildFunnelScoringModel,
  collectQuizPlacements,
  type FunnelScoringModel,
  type QuizPlacement,
} from "@/lib/scoring/funnel-model";
import { QUIZ_FETCH_LIMIT } from "@/hooks/use-quiz-layer-data";
import { useCollectionLayerStore } from "@/stores/editor/useCollectionLayerStore";
import { useCollectionsStore } from "@/stores/editor/useCollectionsStore";
import { EMPTY_LAYERS, usePagesStore } from "@/stores/editor/usePagesStore";

/**
 * The funnel's scoring model (questions, categories, max points) for editor
 * UI that isn't on a quiz page: the result page's simulator, "Based on"
 * pickers and, later, score merge tags.
 *
 * LOADING. Quiz data is normally loaded per rendered quiz layer. Here every
 * collection the model reads is loaded through the same collection-layer
 * store, under a per-collection key and with the same request parameters a
 * quiz layer uses, so requests are shared with any quiz on screen and CMS
 * edits (which bump `invalidationKey`) refetch them.
 *
 * COST. The page walk that finds the quiz layers runs on page edits, but
 * returns a string key: unrelated edits never rebuild the model.
 */

const LAYER_KEY_PREFIX = "funnel-scoring:";

const NO_FIELDS: ReturnType<typeof useCollectionsStore.getState>["fields"] = {};
const NO_LAYER_DATA: ReturnType<
  typeof useCollectionLayerStore.getState
>["layerData"] = {};

const layerKeyFor = (collectionId: string) => `${LAYER_KEY_PREFIX}${collectionId}`;

export type FunnelScoringModelStatus = "ready" | "loading" | "error";

export interface FunnelScoringModelState extends FunnelScoringModel {
  status: FunnelScoringModelStatus;
}

/** Pass `enabled: false` to subscribe to nothing and load nothing. */
export function useFunnelScoringModel(enabled = true): FunnelScoringModelState {
  // 1. Where the quizzes are, as a stable string key.
  const placementsKey = usePagesStore((state) => {
    if (!enabled) return "[]";
    const pages = state.pages.map((page) => ({
      id: page.id,
      pageType: page.pageType,
      order: page.order,
      layers: state.pagesByPageId[page.id]?.layers ?? EMPTY_LAYERS,
    }));
    return JSON.stringify(collectQuizPlacements(pages));
  });
  const placements = useMemo<QuizPlacement[]>(
    () => JSON.parse(placementsKey) as QuizPlacement[],
    [placementsKey],
  );

  // 2. The model, from whatever is loaded. Disabled: constant inputs, so the
  // caller never re-renders for collection loads it doesn't use.
  const fields = useCollectionsStore((state) =>
    enabled ? state.fields : NO_FIELDS,
  );
  const layerData = useCollectionLayerStore((state) =>
    enabled ? state.layerData : NO_LAYER_DATA,
  );
  const model = useMemo(() => {
    const items: Record<string, QuizItemInput[]> = {};
    for (const [key, value] of Object.entries(layerData)) {
      if (key.startsWith(LAYER_KEY_PREFIX)) {
        items[key.slice(LAYER_KEY_PREFIX.length)] = value;
      }
    }
    return buildFunnelScoringModel(placements, { fields, items });
  }, [placements, fields, layerData]);

  // 3. Load every collection it reads; refetch after CMS edits.
  const collectionsKey = model.collectionIds.join("\n");
  const invalidationKey = useCollectionLayerStore((state) =>
    enabled ? state.invalidationKey : 0,
  );
  useEffect(() => {
    if (!enabled || !collectionsKey) return;
    const { fields: loadedFields, loadFields } = useCollectionsStore.getState();
    const { fetchLayerData } = useCollectionLayerStore.getState();
    for (const collectionId of collectionsKey.split("\n")) {
      if (!loadedFields[collectionId]) void loadFields(collectionId);
      // A no-op when already fetched with these parameters (and not invalidated).
      void fetchLayerData(
        layerKeyFor(collectionId),
        collectionId,
        undefined,
        "asc",
        QUIZ_FETCH_LIMIT,
        0,
      );
    }
  }, [enabled, collectionsKey, invalidationKey]);

  const missingKey = model.missingCollectionIds.join("\n");
  const failed = useCollectionLayerStore((state) =>
    missingKey
      ? missingKey.split("\n").some((id) => Boolean(state.error[layerKeyFor(id)]))
      : false,
  );

  return useMemo(
    () => ({
      ...model,
      status: !missingKey ? "ready" : failed ? "error" : "loading",
    }),
    [model, missingKey, failed],
  );
}

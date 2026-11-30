// path: src/hooks/use-quiz-layer-data.ts
"use client";

import { useEffect, useMemo } from "react";

import type { QuizAssetLookup } from "@/lib/quiz";
import { useAssetsStore } from "@/stores/editor/useAssetsStore";
import { useCollectionLayerStore } from "@/stores/editor/useCollectionLayerStore";
import { useCollectionsStore } from "@/stores/editor/useCollectionsStore";

/**
 * A quiz layer must see EVERY question, so it asks for the largest page the
 * read API allows (its default is 25, which would silently truncate a quiz).
 */
export const QUIZ_FETCH_LIMIT = 200;

/**
 * Editor-side data for a `quiz` layer: the quiz collection's fields, its items
 * (through the same per-layer store collection layers use, so CMS edits
 * refresh the canvas) and an asset lookup for question/option media.
 *
 * Safe to call from several components for the same layer (canvas + settings
 * panel): the store de-duplicates identical requests.
 */
export function useQuizLayerData(
  layerId: string,
  collectionId: string | undefined,
) {
  const fields = useCollectionsStore((s) =>
    collectionId ? s.fields[collectionId] : undefined,
  );
  const loadFields = useCollectionsStore((s) => s.loadFields);

  const items = useCollectionLayerStore((s) => s.layerData[layerId]);
  const isLoading = useCollectionLayerStore((s) => !!s.loading[layerId]);
  const error = useCollectionLayerStore((s) => s.error[layerId] ?? null);
  // Bumped when CMS edits invalidate layer data, so the effect below refetches.
  const invalidationKey = useCollectionLayerStore((s) => s.invalidationKey);
  const fetchLayerData = useCollectionLayerStore((s) => s.fetchLayerData);

  const assetsById = useAssetsStore((s) => s.assetsById);
  const getAsset = useAssetsStore((s) => s.getAsset);

  useEffect(() => {
    if (collectionId && !fields) void loadFields(collectionId);
  }, [collectionId, fields, loadFields]);

  useEffect(() => {
    if (!layerId || !collectionId) return;
    void fetchLayerData(
      layerId,
      collectionId,
      undefined,
      "asc",
      QUIZ_FETCH_LIMIT,
      0,
    );
  }, [layerId, collectionId, invalidationKey, fetchLayerData]);

  // `getAsset` queues a batched lookup on a cache miss and returns null; the
  // store then updates `assetsById`, which re-creates this lookup and so
  // re-resolves the questions with the URL filled in.
  const assets = useMemo<QuizAssetLookup>(
    () => (id) => assetsById[id] ?? getAsset(id),
    [assetsById, getAsset],
  );

  return { fields, items, isLoading, error, assets };
}

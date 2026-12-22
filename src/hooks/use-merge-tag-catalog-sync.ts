// path: src/hooks/use-merge-tag-catalog-sync.ts
"use client";

import { useEffect, useMemo } from "react";
import {
  buildMergeTagCatalog,
  buildSampleFunnelUrl,
  type MergeTagPage,
} from "@/lib/merge-tags/catalog";
import type { PageType } from "@/types/funnel";
import { useFunnelScoringModel } from "@/hooks/use-funnel-scoring-model";
import { useEditorBootstrapStore } from "@/stores/editor/useEditorBootstrapStore";
import { useMergeTagStore } from "@/stores/editor/useMergeTagStore";
import { usePagesStore } from "@/stores/editor/usePagesStore";
import { useResultPreviewStore } from "@/stores/editor/useResultPreviewStore";
import { useScoreTiersStore } from "@/stores/editor/useScoreTiersStore";
import { useSettingsStore } from "@/stores/editor/useSettingsStore";

/**
 * Keeps `useMergeTagStore` filled while a result page is on the canvas: the
 * merge-tag catalog for this funnel, with samples that follow the simulated
 * scores. Disabled (any other page, or a component being edited): the
 * catalog is cleared, so nothing offers merge tags.
 */

/** The sample respondent finished "now": fixed for the session so dates don't tick. */
const SAMPLE_COMPLETED_AT = new Date();

/** Where the funnel would be served; the public URL scheme isn't defined yet. */
const PUBLIC_DOMAIN = process.env.NEXT_PUBLIC_DOMAIN || "thawkit.com";

type PageTuple = [string, string, string, PageType, number];

export function useMergeTagCatalogSync(enabled: boolean): void {
  const model = useFunnelScoringModel(enabled);
  const tiers = useScoreTiersStore((state) => state.tiers);
  const overall = useResultPreviewStore((state) => state.overall);
  const categoryScores = useResultPreviewStore((state) => state.categories);
  const funnelName = useEditorBootstrapStore((state) => state.funnelName) ?? "";
  const timezone = useSettingsStore(
    (state) => (state.settingsByKey.timezone as string | null) ?? "UTC",
  );
  // Page metadata as a string key: layer edits don't rebuild the catalog.
  const pagesKey = usePagesStore((state) =>
    enabled
      ? JSON.stringify(
          state.pages.map(
            (page): PageTuple => [page.id, page.name, page.slug, page.pageType, page.order],
          ),
        )
      : "[]",
  );
  const pages = useMemo<MergeTagPage[]>(
    () =>
      (JSON.parse(pagesKey) as PageTuple[]).map(([id, name, slug, pageType, order]) => ({
        id,
        name,
        slug,
        pageType,
        order,
      })),
    [pagesKey],
  );

  const { questions, categories, maxPoints } = model;
  useEffect(() => {
    if (!enabled) return;
    useMergeTagStore.getState().setCatalog(
      buildMergeTagCatalog({
        questions,
        categories,
        maxPoints,
        tiers,
        scores: { overall, categories: categoryScores },
        funnelName,
        pages,
        baseUrl: buildSampleFunnelUrl(funnelName, PUBLIC_DOMAIN),
        completedAt: SAMPLE_COMPLETED_AT,
        timezone,
      }),
    );
  }, [
    enabled,
    questions,
    categories,
    maxPoints,
    tiers,
    overall,
    categoryScores,
    funnelName,
    pages,
    timezone,
  ]);

  // Leaving the result page (or the canvas) withdraws the tags.
  useEffect(() => {
    if (!enabled) return;
    return () => useMergeTagStore.getState().setCatalog(null);
  }, [enabled]);
}

/**
 * Mount point for `useMergeTagCatalogSync`. The hook follows the simulated
 * scores, so whatever calls it re-renders on every slider tick: keep that to
 * this empty component instead of the (large) canvas around it.
 */
export function MergeTagCatalogSync({ enabled }: { enabled: boolean }): null {
  useMergeTagCatalogSync(enabled);
  return null;
}

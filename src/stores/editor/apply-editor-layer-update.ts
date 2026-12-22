// path: src/stores/editor/apply-editor-layer-update.ts

import {
  locateInSection,
  resolveEditTarget,
  routeLayerUpdate,
  type EditTarget,
} from "@/lib/personalization";
import type { Layer } from "@/types/funnel";
import { useEditorStore } from "./useEditorStore";
import { usePagesStore } from "./usePagesStore";
import {
  selectPersonalizationContext,
  useResultPreviewStore,
} from "./useResultPreviewStore";
import { useScoreTiersStore } from "./useScoreTiersStore";

/**
 * The one way the editor writes a layer edit to a page: the canvas (inline
 * text, text toolbar) and the right panel both call it, with
 * `usePagesStore.updateLayer` semantics (a shallow merge; `updates.variables`
 * replaces the whole variables object).
 *
 * On a result page an edit goes where the creator sees it (spec §7 step 6,
 * §9): a block whose section shows a tier version for the previewed scores
 * writes its text, link and image to that version, while styles, settings
 * and structure stay shared. A section being peeked at (version pill) is
 * read-only. The routing rules are the pure `resolveEditTarget` /
 * `routeLayerUpdate`.
 *
 * Every other page, and any component being edited, takes the plain
 * `updateLayer` path exactly as before.
 */

/** Where an edit of `layerId` on `pageId` goes for the current preview. */
function editTargetFor(
  pageId: string,
  layers: readonly Layer[],
  layerId: string,
): EditTarget | null {
  if (useEditorStore.getState().editingComponentId) return null;
  const page = usePagesStore.getState().pages.find((p) => p.id === pageId);
  if (page?.pageType !== "result_page") return null;
  return resolveEditTarget(
    layers,
    layerId,
    selectPersonalizationContext(
      useResultPreviewStore.getState(),
      useScoreTiersStore.getState().tiers,
    ),
  );
}

export function applyEditorLayerUpdate(
  pageId: string,
  layerId: string,
  updates: Partial<Layer>,
): void {
  const pages = usePagesStore.getState();
  const layers = pages.pagesByPageId[pageId]?.layers;
  if (!layers) return;

  const target = editTargetFor(pageId, layers, layerId);
  if (!target || target.kind === "base") {
    pages.updateLayer(pageId, layerId, updates);
    return;
  }
  if (target.kind === "blocked") return;
  // Same tree back when nothing changed: `setLayers` then leaves the page clean.
  pages.setLayers(pageId, routeLayerUpdate(layers, layerId, updates, target));
}

/**
 * True when `layerId` sits in a result-page section that is being peeked at,
 * so inline text editing must not start there. Read at event time only.
 */
export function isLayerEditBlocked(layerId: string): boolean {
  const peek = useResultPreviewStore.getState().peek;
  if (!peek) return false;
  const pageId = useEditorStore.getState().currentPageId;
  if (!pageId || useEditorStore.getState().editingComponentId) return false;
  const layers = usePagesStore.getState().pagesByPageId[pageId]?.layers;
  if (!layers) return false;
  return locateInSection(layers, layerId)?.section.id === peek.sectionId;
}

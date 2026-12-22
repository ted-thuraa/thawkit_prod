// path: src/hooks/use-result-personalization.ts
"use client";

import { useMemo } from "react";

import {
  applyPersonalizationPlan,
  planResultPersonalization,
} from "@/lib/personalization";
import { useResultPreviewStore, selectPersonalizationContext } from "@/stores/editor/useResultPreviewStore";
import { useScoreTiersStore } from "@/stores/editor/useScoreTiersStore";
import type { Layer } from "@/types/funnel";

/**
 * The canvas step that shows a result page as the previewed respondent would
 * see it: each personalized section in the version its scores pick, and the
 * sections they can't see reported (the canvas hides them, but keeps them
 * selectable from Layers). The right panel uses the same hook, so the
 * inspector always shows the content that is on the canvas.
 *
 * PERFORMANCE. The canvas subscribes to the plan's KEY, not to the scores, so
 * dragging a slider re-renders it only when some section actually changes
 * version or visibility. Applied sections are cached by identity, so even
 * then only the sections that changed re-render inside the iframe.
 *
 * Disabled (any page that isn't a result page): the layers pass through
 * untouched and nothing is subscribed to.
 */

export interface ResultPersonalization {
  layers: Layer[];
  hiddenSectionIds: ReadonlySet<string>;
}

const NO_HIDDEN_SECTIONS: ReadonlySet<string> = new Set();

export function useResultPersonalization(
  layers: Layer[],
  enabled: boolean,
): ResultPersonalization {
  const tiers = useScoreTiersStore((state) => state.tiers);

  const planKey = useResultPreviewStore((state) =>
    enabled
      ? planResultPersonalization(layers, selectPersonalizationContext(state, tiers)).key
      : null,
  );

  // Rebuilt only when the plan (or the tree it applies to) changes. The store
  // is read directly: `planKey` already reflects the state being read.
  const plan = useMemo(
    () =>
      planKey === null
        ? null
        : planResultPersonalization(
            layers,
            selectPersonalizationContext(useResultPreviewStore.getState(), tiers),
          ),
    [planKey, layers, tiers],
  );

  return useMemo(
    () =>
      plan
        ? {
            layers: applyPersonalizationPlan(layers, plan, "editor"),
            hiddenSectionIds: plan.hiddenSectionIds,
          }
        : { layers, hiddenSectionIds: NO_HIDDEN_SECTIONS },
    [plan, layers],
  );
}

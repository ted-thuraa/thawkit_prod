// path: src/hooks/use-personalize-toggle.ts
"use client";

import { useCallback } from "react";

import { findSection } from "@/lib/personalization/model";
import { useEditorStore } from "@/stores/editor/useEditorStore";
import { usePagesStore } from "@/stores/editor/usePagesStore";
import { useResultPreviewStore } from "@/stores/editor/useResultPreviewStore";

/**
 * State for the selection toolbar's personalize (◇) button on result pages.
 * Every subscription returns a boolean, so the button re-renders only when
 * its own pressed or filled state flips.
 */
export interface PersonalizeToggle {
  /** This section's Personalize popover is open. */
  open: boolean;
  /** The section already has a visibility rule or versions. */
  personalized: boolean;
  /** Opens the popover for this section, or closes it when it's open. */
  toggle: () => void;
}

export function usePersonalizeToggle(sectionId: string): PersonalizeToggle {
  const pageId = useEditorStore((state) => state.currentPageId);
  const open = useResultPreviewStore(
    (state) => state.personalizeSectionId === sectionId,
  );
  const personalized = usePagesStore((state) =>
    pageId
      ? Boolean(
          findSection(state.pagesByPageId[pageId]?.layers, sectionId)
            ?.personalization,
        )
      : false,
  );

  const toggle = useCallback(() => {
    // Read at click time: the popover may have just closed itself.
    const preview = useResultPreviewStore.getState();
    preview.setPersonalizeSectionId(
      preview.personalizeSectionId === sectionId ? null : sectionId,
    );
  }, [sectionId]);

  return { open, personalized, toggle };
}

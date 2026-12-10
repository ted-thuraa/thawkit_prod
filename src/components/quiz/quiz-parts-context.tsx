// path: src/components/quiz/quiz-parts-context.tsx
"use client";

import * as React from "react";

import { cn } from "@/lib/utils";
import {
  getQuizPartDefaultClasses,
  type QuizPartKey,
  type QuizParts,
} from "@/lib/quiz";

/**
 * Editor-canvas hooks into the quiz's parts. Absent on published pages.
 * Selection in the canvas is per-layer click/hover handlers (not DOM
 * delegation), so each part element needs them just as `LayerRenderer` gives
 * every other layer.
 */
export interface QuizEditorBridge {
  onSelect: (layerId: string, event: React.MouseEvent) => void;
  onHover: (layerId: string | null) => void;
  /** An answer part is selected with the "Current" UI state active. */
  previewCurrent: boolean;
  /** The error part is selected: show a sample message. */
  previewError: boolean;
}

export interface QuizPartsValue {
  parts: QuizParts;
  /** False for quiz layers created before parts existed: defaults apply. */
  hasParts: boolean;
  editor: QuizEditorBridge | null;
}

export const QuizPartsContext = React.createContext<QuizPartsValue>({
  parts: {},
  hasParts: false,
  editor: null,
});

/** Whether the current answer card is selected (drives `aria-current`). */
export const ChoiceCheckedContext = React.createContext(false);

interface PartOptions {
  /** Classes the primitive needs to work; never user-editable. */
  structural?: string;
  /** Classes that must win over the part's own (e.g. textarea sizing). */
  after?: string;
  /** Marks the element `aria-current`, which the "Current" state styles. */
  current?: boolean;
}

/**
 * Returns props for an element that represents `key`: the part layer's classes
 * (or the defaults), plus — in the editor — the layer id and the handlers that
 * make it selectable. Not a hook itself: call it as often as needed after one
 * `usePartProps()`.
 */
export function usePartProps() {
  const { parts, editor } = React.useContext(QuizPartsContext);

  return React.useCallback(
    (key: QuizPartKey, options: PartOptions = {}) => {
      const part = parts[key];
      const layerClasses = part
        ? part.className
        : getQuizPartDefaultClasses(key);

      // Layer classes are applied as authored (no merging between them); only
      // an explicit `after` override goes through the Tailwind-aware merge.
      const base = [options.structural, layerClasses].filter(Boolean).join(" ");
      const className = cn(
        options.after ? cn(base, options.after) : base,
        part?.hidden && "hidden",
      );

      const props: Record<string, unknown> = { className };
      if (options.current) props["aria-current"] = "true";

      if (part) {
        props["data-layer-id"] = part.layerId;
        props["data-layer-type"] = "quizPart";
        if (editor) {
          const layerId = part.layerId;
          props.onClick = (e: React.MouseEvent) => {
            if (e.button === 2) return;
            // Selecting, not answering: block the native behaviour and the
            // primitive's own handler (a prevented click skips it).
            e.stopPropagation();
            e.preventDefault();
            editor.onSelect(layerId, e);
          };
          // Enter events run outer → inner, so the innermost part ends up the
          // hover target without any propagation handling.
          props.onMouseEnter = () => editor.onHover(layerId);
          props.onMouseLeave = (e: React.MouseEvent) => {
            // Moving onto a parent/sibling part doesn't fire its mouseenter, so
            // resolve what is under the pointer, as `LayerRenderer` does.
            const doc = (e.currentTarget as HTMLElement).ownerDocument;
            const under = doc
              ?.elementFromPoint?.(e.clientX, e.clientY)
              ?.closest("[data-layer-id]");
            const id = under?.getAttribute("data-layer-id");
            editor.onHover(id && id !== layerId && id !== "body" ? id : null);
          };
        }
      }
      return props;
    },
    [parts, editor],
  );
}

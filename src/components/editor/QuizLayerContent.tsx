// path: src/components/editor/QuizLayerContent.tsx
"use client";

/**
 * Editor-side content of a `quiz` layer: resolves the layer's settings against
 * the CMS stores and renders the quiz, or a placeholder explaining why not.
 *
 * Kept out of `LayerRenderer` (which is already huge, and where hooks can't sit
 * behind a layer-type branch). When a layer arrives with `_quizQuestions`
 * already resolved — the public renderer's path — `LayerRenderer` skips this.
 */

import * as React from "react";

import { QuizRenderer } from "@/components/quiz/QuizRenderer";
import type { QuizEditorBridge } from "@/components/quiz/quiz-parts-context";
import { useQuizLayerData } from "@/hooks/use-quiz-layer-data";
import {
  describeQuizStatus,
  extractQuizParts,
  findQuestionForPart,
  resolveQuizQuestions,
  type QuizPartKey,
} from "@/lib/quiz";
import { useEditorStore } from "@/stores/editor/useEditorStore";
import { useQuizPreviewStore } from "@/stores/editor/useQuizPreviewStore";
import type { Layer } from "@/types/funnel";

function Placeholder({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-center rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
      {children}
    </div>
  );
}

const ANSWER_PARTS: ReadonlySet<QuizPartKey> = new Set([
  "answer",
  "answerIndicator",
  "answerTitle",
  "answerDescription",
]);

export function QuizLayerContent({
  layer,
  preview,
  onLayerClick,
  onLayerHover,
}: {
  layer: Layer;
  /** Canvas edit mode: nothing is answered; parts are selectable instead. */
  preview: boolean;
  onLayerClick?: (layerId: string, event?: React.MouseEvent) => void;
  onLayerHover?: (layerId: string | null) => void;
}) {
  const settings = layer.settings?.quiz;
  const { fields, items, isLoading, error, assets } = useQuizLayerData(
    layer.id,
    settings?.collectionId,
  );

  const resolved = React.useMemo(
    () =>
      fields && items
        ? resolveQuizQuestions({
            fields,
            items,
            mode: settings?.mode,
            itemId: settings?.itemId,
            assets,
          })
        : null,
    [fields, items, settings?.mode, settings?.itemId, assets],
  );

  const parts = React.useMemo(() => extractQuizParts(layer), [layer]);

  // ── Editor preview: which question, and which state, the canvas shows ──────
  const selectedLayerId = useEditorStore((s) => s.selectedLayerId);
  const activeUIState = useEditorStore((s) => s.activeUIState);
  const previewId = useQuizPreviewStore((s) => s.byLayer[layer.id]);
  const setPreview = useQuizPreviewStore((s) => s.setPreview);

  const questions = resolved?.questions;
  const activeQuestionId =
    questions?.find((q) => q.id === previewId)?.id ??
    questions?.[0]?.id ??
    null;

  const selectedPartKey = React.useMemo(() => {
    if (!selectedLayerId) return null;
    const entry = (
      Object.entries(parts) as Array<[QuizPartKey, { layerId: string }]>
    ).find(([, p]) => p.layerId === selectedLayerId);
    return entry ? entry[0] : null;
  }, [parts, selectedLayerId]);

  // Selecting a part that isn't on the current question (the slider while a
  // text question shows, Submit while on the first step…) jumps the preview to
  // one where it is. Only on selection change, so a manual pick isn't fought.
  const latest = React.useRef({ questions, activeQuestionId });
  React.useEffect(() => {
    latest.current = { questions, activeQuestionId };
  });
  React.useEffect(() => {
    if (!preview || !selectedPartKey) return;
    const { questions: qs, activeQuestionId: current } = latest.current;
    if (!qs) return;
    const target = findQuestionForPart(selectedPartKey, qs, current);
    if (target && target !== current) setPreview(layer.id, target);
  }, [preview, selectedPartKey, layer.id, setPreview]);

  const editor = React.useMemo<QuizEditorBridge | null>(
    () =>
      preview && onLayerClick
        ? {
            onSelect: (id, e) => onLayerClick(id, e),
            onHover: (id) => onLayerHover?.(id),
            previewCurrent:
              activeUIState === "current" &&
              !!selectedPartKey &&
              ANSWER_PARTS.has(selectedPartKey),
            previewError: selectedPartKey === "error",
          }
        : null,
    [preview, onLayerClick, onLayerHover, activeUIState, selectedPartKey],
  );

  if (!settings?.collectionId) {
    return (
      <Placeholder>Choose a quiz collection in the settings panel.</Placeholder>
    );
  }
  if (error) {
    return <Placeholder>Couldn&apos;t load the quiz questions.</Placeholder>;
  }
  if (!resolved) {
    return (
      <Placeholder>
        {isLoading ? "Loading quiz…" : "Quiz questions will appear here."}
      </Placeholder>
    );
  }
  if (resolved.status !== "ok") {
    return <Placeholder>{describeQuizStatus(resolved.status)}</Placeholder>;
  }

  return (
    <>
      <QuizRenderer
        questions={resolved.questions}
        preview={preview}
        autoAdvance={settings.autoAdvance}
        parts={parts}
        labels={settings.labels}
        editor={editor}
        activeQuestionId={preview ? activeQuestionId : null}
      />
      {preview && resolved.invalid.length > 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">
          {resolved.invalid.length === 1
            ? "1 question is hidden because it is incomplete."
            : `${resolved.invalid.length} questions are hidden because they are incomplete.`}
        </p>
      ) : null}
    </>
  );
}

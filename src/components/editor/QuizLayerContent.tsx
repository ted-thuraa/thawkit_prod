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
import { useQuizLayerData } from "@/hooks/use-quiz-layer-data";
import { describeQuizStatus, resolveQuizQuestions } from "@/lib/quiz";
import type { Layer } from "@/types/funnel";

function Placeholder({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-center rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
      {children}
    </div>
  );
}

export function QuizLayerContent({
  layer,
  preview,
}: {
  layer: Layer;
  /** Canvas edit mode: render inert so clicks select the layer. */
  preview: boolean;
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

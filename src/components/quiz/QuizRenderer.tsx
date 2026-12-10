// path: src/components/quiz/QuizRenderer.tsx
"use client";

import * as React from "react";
import { Questionnaire } from "@shadcn/react/questionnaire";

import { cn } from "@/lib/utils";
import {
  formatQuizProgress,
  readQuizAnswers,
  resolveQuizLabels,
  type QuizAnswers,
  type QuizParts,
  type QuizQuestion,
} from "@/lib/quiz";
import type { QuizLabels } from "@/types/funnel";
import {
  QuizFlowContext,
  QuizInput,
  QuizMediaView,
  quizErrorText,
} from "./quiz-inputs";
import {
  QuizPartsContext,
  usePartProps,
  type QuizEditorBridge,
} from "./quiz-parts-context";

export interface QuizRendererProps {
  /**
   * Normalised questions, already ordered. One question renders as a single
   * question (no progress, no Previous/Next); several render as steps.
   */
  questions: readonly QuizQuestion[];
  /** Called with the answers once every question passes the form's checks. */
  onSubmit?: (answers: QuizAnswers) => void | Promise<void>;
  /**
   * Editor canvas: nothing is answered or submitted. With `parts` and an
   * `editor` bridge the parts stay clickable (to select their layers); without
   * them the whole quiz is inert.
   */
  preview?: boolean;
  /**
   * Steps: advance as soon as a single-choice option is picked. Never on the
   * last question (the respondent submits explicitly) and never for multiple
   * choice, text, numeric or slider questions.
   */
  autoAdvance?: boolean;
  /** Style anchors read from the quiz layer's part layers. */
  parts?: QuizParts;
  /** The quiz's own UI strings; unset ones use the defaults. */
  labels?: QuizLabels;
  /** Editor canvas only: makes parts selectable. */
  editor?: QuizEditorBridge | null;
  /** Preview only: the question to show (controls the step). */
  activeQuestionId?: string | null;
  className?: string;
}

function QuizQuestionItem({
  question,
  showSampleError,
}: {
  question: QuizQuestion;
  showSampleError: boolean;
}) {
  const part = usePartProps();

  return (
    <Questionnaire.Item
      data-slot="quiz-question"
      name={question.id}
      required={question.required}
      multiple={question.type === "multiple_choice"}
      {...part("question", {
        structural: "min-w-0 m-0 border-0 p-0 outline-none",
      })}
    >
      <Questionnaire.Title data-slot="quiz-title" {...part("title")}>
        {question.title}
      </Questionnaire.Title>
      {question.showDescription && question.description ? (
        <Questionnaire.Description
          data-slot="quiz-description"
          {...part("description")}
        >
          {question.description}
        </Questionnaire.Description>
      ) : null}
      {question.media ? (
        <div {...part("media")}>
          <QuizMediaView media={question.media} />
        </div>
      ) : null}
      <QuizInput question={question} />
      {showSampleError ? (
        <p {...part("error")}>Choose an answer to continue.</p>
      ) : (
        <Questionnaire.Error data-slot="quiz-error" {...part("error")}>
          {quizErrorText(question)}
        </Questionnaire.Error>
      )}
    </Questionnaire.Item>
  );
}

/**
 * Renders quiz questions with the shadcn Questionnaire primitive. Fully driven
 * by `question.type`: the input for each question is picked from the question
 * itself, so changing a question's type in the CMS changes its input here.
 *
 * Every visible part takes its look from the matching part layer (see
 * `lib/quiz/parts`), falling back to the defaults for layers created before
 * parts existed.
 *
 * Controlled from the outside only through `onSubmit`; it persists nothing.
 */
export function QuizRenderer(props: QuizRendererProps) {
  const { questions, autoAdvance = false, parts, editor = null } = props;

  const flow = React.useMemo(
    () => ({
      autoAdvance,
      lastQuestionId: questions[questions.length - 1]?.id ?? null,
    }),
    [autoAdvance, questions],
  );

  const partsValue = React.useMemo(
    () => ({
      parts: parts ?? {},
      hasParts: !!parts && Object.keys(parts).length > 0,
      editor,
    }),
    [parts, editor],
  );

  if (questions.length === 0) return null;

  return (
    <QuizPartsContext.Provider value={partsValue}>
      <QuizFlowContext.Provider value={flow}>
        <QuizForm {...props} />
      </QuizFlowContext.Provider>
    </QuizPartsContext.Provider>
  );
}

/** The form itself. Lives inside the providers so it can read the parts. */
function QuizForm({
  questions,
  onSubmit,
  preview = false,
  labels,
  editor = null,
  activeQuestionId,
  className,
}: QuizRendererProps) {
  const part = usePartProps();
  const { hasParts } = React.useContext(QuizPartsContext);
  const text = React.useMemo(() => resolveQuizLabels(labels), [labels]);

  // Mirrors the rendered items so the primitive can assign shortcuts/order and
  // warn (in dev) when the two drift apart. `required` MUST match each Item.
  const items = React.useMemo(
    () =>
      questions.map((q) => ({
        name: q.id,
        required: q.required,
        choices:
          q.type === "single_choice" || q.type === "multiple_choice"
            ? q.options.map((o) => ({ value: o.id }))
            : undefined,
      })),
    [questions],
  );

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preview) return;
    const answers = readQuizAnswers(
      questions,
      new FormData(event.currentTarget),
    );
    void onSubmit?.(answers);
  }

  // Without parts nothing is selectable, so a preview stays fully inert.
  const inert = preview && !(hasParts && editor);
  const controlled =
    preview &&
    activeQuestionId &&
    questions.some((q) => q.id === activeQuestionId)
      ? { item: activeQuestionId }
      : {};

  return (
    <Questionnaire.Root
      data-slot="quiz"
      items={items}
      // Enables native constraint checks (numeric min/max, text maxLength) on
      // answered controls; "required"/"skipped" is the primitive's own logic.
      noValidate={false}
      onSubmit={handleSubmit}
      inert={inert || undefined}
      // With part layers the quiz layer's own element carries the layout, so
      // the form steps out of the way; without them it lays itself out.
      className={cn(
        hasParts ? "contents" : "flex w-full min-w-0 flex-col gap-6",
        inert && "pointer-events-none",
        className,
      )}
      {...controlled}
    >
      {questions.length > 1 ? (
        <Questionnaire.Progress
          data-slot="quiz-progress"
          {...part("progress")}
          render={(props, state) => (
            <div {...(props as React.HTMLAttributes<HTMLDivElement>)}>
              {formatQuizProgress(text.progress, state.current, state.total)}
            </div>
          )}
        />
      ) : null}

      {questions.map((question) => (
        <QuizQuestionItem
          key={question.id}
          question={question}
          showSampleError={
            !!editor?.previewError && activeQuestionId === question.id
          }
        />
      ))}

      <div {...part("actions")}>
        <Questionnaire.Previous data-slot="quiz-previous" {...part("previous")}>
          <span {...part("previousText")}>{text.previous}</span>
        </Questionnaire.Previous>
        <Questionnaire.Skip data-slot="quiz-skip" {...part("skip")}>
          <span {...part("skipText")}>{text.skip}</span>
        </Questionnaire.Skip>
        <Questionnaire.Next data-slot="quiz-next" {...part("next")}>
          <span {...part("nextText")}>{text.next}</span>
        </Questionnaire.Next>
        <Questionnaire.Submit data-slot="quiz-submit" {...part("submit")}>
          <span {...part("submitText")}>{text.submit}</span>
        </Questionnaire.Submit>
      </div>
    </Questionnaire.Root>
  );
}

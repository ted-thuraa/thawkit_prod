// path: src/components/quiz/QuizRenderer.tsx
"use client";

import * as React from "react";

import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireDescription,
  QuestionnaireError,
  QuestionnaireItem,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireProgress,
  QuestionnaireSkip,
  QuestionnaireSubmit,
  QuestionnaireTitle,
} from "@/components/ui/questionnaire";
import { cn } from "@/lib/utils";
import {
  readQuizAnswers,
  type QuizAnswers,
  type QuizQuestion,
} from "@/lib/quiz";
import { QuizInput, QuizMediaView, quizErrorText } from "./quiz-inputs";

export interface QuizRendererProps {
  /**
   * Normalised questions, already ordered. One question renders as a single
   * question (no progress, no Previous/Next); several render as steps.
   */
  questions: readonly QuizQuestion[];
  /** Called with the answers once every question passes the form's checks. */
  onSubmit?: (answers: QuizAnswers) => void | Promise<void>;
  /**
   * Editor canvas: renders the real UI but blocks all interaction, so clicks
   * select the layer instead of answering.
   */
  preview?: boolean;
  className?: string;
}

/**
 * Renders quiz questions with the shadcn Questionnaire primitive. Fully driven
 * by `question.type`: the input for each question is picked from the question
 * itself, so changing a question's type in the CMS changes its input here.
 *
 * Controlled from the outside only through `onSubmit`; it persists nothing.
 */
export function QuizRenderer({
  questions,
  onSubmit,
  preview = false,
  className,
}: QuizRendererProps) {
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
    const answers = readQuizAnswers(questions, new FormData(event.currentTarget));
    void onSubmit?.(answers);
  }

  if (questions.length === 0) return null;

  return (
    <Questionnaire
      items={items}
      // Enables native constraint checks (numeric min/max, text maxLength) on
      // answered controls; "required"/"skipped" is the primitive's own logic.
      noValidate={false}
      onSubmit={handleSubmit}
      inert={preview || undefined}
      className={cn(preview && "pointer-events-none", className)}
    >
      {questions.length > 1 ? <QuestionnaireProgress /> : null}

      {questions.map((question) => (
        <QuestionnaireItem
          key={question.id}
          name={question.id}
          required={question.required}
          multiple={question.type === "multiple_choice"}
        >
          <QuestionnaireTitle className="text-xl">
            {question.title}
          </QuestionnaireTitle>
          {question.showDescription && question.description ? (
            <QuestionnaireDescription className="text-sm">
              {question.description}
            </QuestionnaireDescription>
          ) : null}
          <QuizMediaView media={question.media} />
          <QuizInput question={question} />
          <QuestionnaireError>{quizErrorText(question)}</QuestionnaireError>
        </QuestionnaireItem>
      ))}

      <QuestionnaireActions>
        <QuestionnairePrevious />
        <QuestionnaireSkip />
        <QuestionnaireNext />
        <QuestionnaireSubmit />
      </QuestionnaireActions>
    </Questionnaire>
  );
}

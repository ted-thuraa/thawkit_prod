// path: src/components/quiz/quiz-inputs.tsx
"use client";

import * as React from "react";

import {
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireInput,
  QuestionnaireRange,
} from "@/components/ui/questionnaire";
import type { QuizMedia, QuizQuestion } from "@/lib/quiz";

/** The question variant for a given `type`. */
type QuestionOf<T extends QuizQuestion["type"]> = Extract<
  QuizQuestion,
  { type: T }
>;

type InputProps<T extends QuizQuestion["type"]> = { question: QuestionOf<T> };

// ─── Media ───────────────────────────────────────────────────────────────────

export function QuizMediaView({ media }: { media: QuizMedia | null }) {
  if (!media) return null;

  if (media.type === "image") {
    if (!media.url) return null;
    return (
      // eslint-disable-next-line @next/next/no-img-element -- CMS asset URL, dimensions unknown
      <img
        src={media.url}
        alt={media.alt ?? ""}
        loading="lazy"
        className="max-h-80 w-full rounded-xl object-cover"
      />
    );
  }

  if (media.source === "upload") {
    if (!media.url) return null;
    return (
      <video
        src={media.url}
        controls
        playsInline
        preload="metadata"
        className="w-full rounded-xl"
      />
    );
  }

  return (
    <iframe
      src={media.embedUrl}
      title="Question video"
      loading="lazy"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      className="aspect-video w-full rounded-xl border-0"
    />
  );
}

// ─── Flow context ────────────────────────────────────────────────────────────

/**
 * What an input may ask of the surrounding flow. Kept as context (rather than
 * props) so the dispatch table stays a plain `question → input` mapping.
 */
export interface QuizFlow {
  /** Move on as soon as a single-choice option is picked (not on the last question). */
  autoAdvance: boolean;
  lastQuestionId: string | null;
}

export const QuizFlowContext = React.createContext<QuizFlow>({
  autoAdvance: false,
  lastQuestionId: null,
});

/** Brief pause so the selection is visible before the step changes. */
const AUTO_ADVANCE_DELAY_MS = 150;

function advanceFrom(element: HTMLElement) {
  const form = element.closest("form");
  window.setTimeout(() => {
    form
      ?.querySelector<HTMLButtonElement>('[data-slot="questionnaire-next"]')
      ?.click();
  }, AUTO_ADVANCE_DELAY_MS);
}

// ─── Choice (single + multiple) ──────────────────────────────────────────────

/**
 * Radio vs. checkbox behaviour comes from `<QuestionnaireItem multiple>` in the
 * parent, so one component serves both question types.
 */
function ChoiceInput({
  question,
}: {
  question: QuestionOf<"single_choice" | "multiple_choice">;
}) {
  const flow = React.useContext(QuizFlowContext);
  const advances =
    flow.autoAdvance &&
    question.type === "single_choice" &&
    question.id !== flow.lastQuestionId;

  return (
    <QuestionnaireChoices
      onChange={advances ? (e) => advanceFrom(e.currentTarget) : undefined}
    >
      {question.options.map((option) => (
        <QuestionnaireChoice
          key={option.id}
          value={option.id}
          className="text-sm"
        >
          {option.image?.url ? (
            // eslint-disable-next-line @next/next/no-img-element -- CMS asset URL
            <img
              src={option.image.url}
              alt=""
              loading="lazy"
              className="mb-1 max-h-32 w-full rounded-lg object-cover"
            />
          ) : null}
          <span className="font-medium">
            {option.icon ? (
              <span aria-hidden="true">{option.icon} </span>
            ) : null}
            {option.title}
          </span>
          {option.description ? (
            <QuestionnaireChoiceDescription>
              {option.description}
            </QuestionnaireChoiceDescription>
          ) : null}
        </QuestionnaireChoice>
      ))}
    </QuestionnaireChoices>
  );
}

// ─── Text ────────────────────────────────────────────────────────────────────

/**
 * The questionnaire treats a bare Enter in a registered control as "advance".
 * That is right for a single-line input but would make newlines impossible in
 * a textarea, so plain Enter is kept local there (Cmd/Ctrl+Enter still
 * advances, as the primitive handles that before it looks at the target).
 */
function keepPlainEnterLocal(event: React.KeyboardEvent) {
  if (event.key === "Enter" && !event.metaKey && !event.ctrlKey) {
    event.stopPropagation();
  }
}

function TextInput({ question }: InputProps<"text">) {
  const multiline = question.inputType === "multi_line";
  const [length, setLength] = React.useState(0);

  if (!multiline) {
    return (
      <QuestionnaireInput
        type="text"
        maxLength={question.characterLimit}
        autoComplete="off"
      />
    );
  }

  return (
    <div className="grid gap-1">
      <QuestionnaireInput
        maxLength={question.characterLimit}
        onChange={(e) => setLength(e.target.value.length)}
        onKeyDown={keepPlainEnterLocal}
        // The wrapper's fixed single-line height is overridden through `cn`.
        className="h-auto min-h-28 resize-y py-2 sm:min-h-28"
        render={<textarea rows={4} />}
      />
      <span
        aria-hidden="true"
        className="text-end text-[0.6875rem] text-muted-foreground tabular-nums"
      >
        {length} / {question.characterLimit}
      </span>
    </div>
  );
}

// ─── Numeric ─────────────────────────────────────────────────────────────────

function NumericInput({ question }: InputProps<"numeric">) {
  return (
    <QuestionnaireInput
      type="number"
      inputMode={question.allowDecimals ? "decimal" : "numeric"}
      min={question.min ?? undefined}
      max={question.max ?? undefined}
      step={question.allowDecimals ? "any" : 1}
    />
  );
}

// ─── Sliding scale ───────────────────────────────────────────────────────────

function formatScaleValue(
  value: number,
  question: QuestionOf<"sliding_scale">,
): string {
  if (question.tooltip.format === "percent") {
    const span = question.max - question.min;
    const pct = span === 0 ? 0 : ((value - question.min) / span) * 100;
    return `${Math.round(pct)}%`;
  }
  return String(value);
}

function SlidingScaleInput({ question }: InputProps<"sliding_scale">) {
  // `null` until the respondent moves the slider: the start position is shown
  // but is not an answer (see QuestionnaireRange).
  const [value, setValue] = React.useState<number | null>(null);
  const { labels } = question;
  const hasLabels = labels.left || labels.center || labels.right;
  const whole =
    Number.isInteger(question.min) &&
    Number.isInteger(question.max) &&
    Number.isInteger(question.start);

  return (
    <div className="grid gap-2">
      {question.tooltip.show ? (
        <output
          aria-live="polite"
          data-answered={value !== null ? "" : undefined}
          className="justify-self-center rounded-md bg-muted px-2 py-0.5 text-sm font-medium tabular-nums text-muted-foreground data-answered:bg-primary/10 data-answered:text-foreground"
        >
          {formatScaleValue(value ?? question.start, question)}
        </output>
      ) : null}
      <QuestionnaireRange
        min={question.min}
        max={question.max}
        start={question.start}
        step={whole ? 1 : "any"}
        onChange={(e) => setValue(Number(e.target.value))}
      />
      {hasLabels ? (
        <div
          aria-hidden="true"
          className="grid grid-cols-3 gap-2 text-xs text-muted-foreground"
        >
          <span className="text-start">{labels.left}</span>
          <span className="text-center">{labels.center}</span>
          <span className="text-end">{labels.right}</span>
        </div>
      ) : null}
    </div>
  );
}

// ─── Dispatch ────────────────────────────────────────────────────────────────

type InputComponents = {
  [T in QuizQuestion["type"]]: (props: InputProps<T>) => React.ReactNode;
};

/**
 * One input per question type. Typed as a full mapped type so adding a type to
 * `QuizQuestion` fails to compile here until it has an input.
 */
const INPUTS: InputComponents = {
  single_choice: ChoiceInput,
  multiple_choice: ChoiceInput,
  text: TextInput,
  numeric: NumericInput,
  sliding_scale: SlidingScaleInput,
};

export function QuizInput({ question }: { question: QuizQuestion }) {
  // TypeScript can't correlate `question.type` with its component through the
  // index access; the mapped type above is what guarantees they line up.
  const Input = INPUTS[question.type] as (props: {
    question: QuizQuestion;
  }) => React.ReactNode;
  return <Input question={question} />;
}

/** Error copy for the questionnaire's `Error` slot, where the default misleads. */
export function quizErrorText(question: QuizQuestion): string | undefined {
  if (question.type !== "sliding_scale") return undefined;
  return question.required
    ? "Move the slider to choose a value."
    : "Move the slider or skip this question.";
}

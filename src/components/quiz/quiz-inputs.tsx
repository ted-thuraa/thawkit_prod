// path: src/components/quiz/quiz-inputs.tsx
"use client";

import * as React from "react";
import { Questionnaire } from "@shadcn/react/questionnaire";
import { CheckIcon } from "lucide-react";

import type { QuizMedia, QuizQuestion } from "@/lib/quiz";
import {
  ChoiceCheckedContext,
  QuizPartsContext,
  usePartProps,
} from "./quiz-parts-context";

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
        className="max-h-80 w-full object-cover"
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
        className="w-full"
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
      className="aspect-video w-full border-0"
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
    form?.querySelector<HTMLButtonElement>('[data-slot="quiz-next"]')?.click();
  }, AUTO_ADVANCE_DELAY_MS);
}

// ─── Choice (single + multiple) ──────────────────────────────────────────────

/**
 * The answer card. The primitive renders a <label>; its own state tells us
 * whether it is checked, which we expose as `aria-current` so the "Current"
 * UI state styles the card and every part inside it.
 */
function AnswerShell({
  props,
  checked,
}: {
  props: Record<string, unknown>;
  checked: boolean;
}) {
  const { editor } = React.useContext(QuizPartsContext);
  const current = checked || !!editor?.previewCurrent;
  return (
    <ChoiceCheckedContext.Provider value={current}>
      <label
        {...(props as React.LabelHTMLAttributes<HTMLLabelElement>)}
        aria-current={current ? "true" : undefined}
      />
    </ChoiceCheckedContext.Provider>
  );
}

function AnswerIndicator() {
  const part = usePartProps();
  const current = React.useContext(ChoiceCheckedContext);
  return (
    <span aria-hidden="true" {...part("answerIndicator", { current })}>
      <span className="hidden size-2 rounded-full bg-current group-data-checked/quiz-choice:block group-aria-[current]/quiz-choice:block group-data-[type=checkbox]/quiz-choice:hidden" />
      <CheckIcon className="hidden size-3.5 group-data-[type=radio]/quiz-choice:hidden group-data-checked/quiz-choice:block group-aria-[current]/quiz-choice:block" />
    </span>
  );
}

function AnswerText({
  partKey,
  children,
}: {
  partKey: "answerTitle" | "answerDescription";
  children: React.ReactNode;
}) {
  const part = usePartProps();
  const current = React.useContext(ChoiceCheckedContext);
  return <span {...part(partKey, { current })}>{children}</span>;
}

/**
 * Radio vs. checkbox behaviour comes from `<Questionnaire.Item multiple>` in the
 * parent, so one component serves both question types.
 */
function ChoiceInput({
  question,
}: {
  question: QuestionOf<"single_choice" | "multiple_choice">;
}) {
  const part = usePartProps();
  const flow = React.useContext(QuizFlowContext);
  const { editor } = React.useContext(QuizPartsContext);
  const advances =
    flow.autoAdvance &&
    question.type === "single_choice" &&
    question.id !== flow.lastQuestionId;

  return (
    <Questionnaire.Choices
      data-slot="quiz-answers"
      {...part("answers")}
      onChange={advances ? (e) => advanceFrom(e.currentTarget) : undefined}
    >
      {question.options.map((option) => (
        <Questionnaire.Choice
          key={option.id}
          value={option.id}
          data-slot="quiz-answer"
          {...part("answer", {
            structural:
              "group/quiz-choice relative min-w-0 cursor-pointer select-none has-[>input:focus-visible]:outline-2 has-[>input:focus-visible]:outline-offset-2 has-[>input:focus-visible]:outline-[#171717] data-disabled:pointer-events-none data-disabled:opacity-50",
          })}
          render={(props, state) => (
            <AnswerShell props={props} checked={!!state.checked} />
          )}
        >
          <Questionnaire.ChoiceInput
            className={
              // In the editor the whole card must be clickable as a layer, so
              // the invisible overlay input steps aside.
              editor
                ? "pointer-events-none absolute inset-0 size-full opacity-0"
                : "absolute inset-0 z-10 size-full cursor-pointer opacity-0"
            }
          />
          <AnswerIndicator />
          <Questionnaire.ChoiceLabel className="flex min-w-0 flex-1 flex-col gap-0.5 leading-snug">
            {option.image?.url ? (
              // eslint-disable-next-line @next/next/no-img-element -- CMS asset URL
              <img
                src={option.image.url}
                alt=""
                loading="lazy"
                className="mb-1 max-h-32 w-full rounded-lg object-cover"
              />
            ) : null}
            <AnswerText partKey="answerTitle">
              {option.icon ? (
                <span aria-hidden="true">{option.icon} </span>
              ) : null}
              {option.title}
            </AnswerText>
            {option.description ? (
              <AnswerText partKey="answerDescription">
                {option.description}
              </AnswerText>
            ) : null}
          </Questionnaire.ChoiceLabel>
        </Questionnaire.Choice>
      ))}
    </Questionnaire.Choices>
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
  const part = usePartProps();
  const multiline = question.inputType === "multi_line";
  const [length, setLength] = React.useState(0);

  if (!multiline) {
    return (
      <Questionnaire.Input
        data-slot="quiz-input"
        type="text"
        maxLength={question.characterLimit}
        autoComplete="off"
        {...part("input", { structural: "min-w-0" })}
      />
    );
  }

  return (
    <div className="grid gap-1">
      <Questionnaire.Input
        data-slot="quiz-input"
        maxLength={question.characterLimit}
        onChange={(e) => setLength(e.target.value.length)}
        onKeyDown={keepPlainEnterLocal}
        render={<textarea rows={4} />}
        // A textarea keeps its own height whatever the single-line input uses.
        {...part("input", {
          structural: "min-w-0",
          after: "h-auto min-h-28 resize-y py-2",
        })}
      />
      <span
        aria-hidden="true"
        className="text-end text-[11px] text-[#737373] tabular-nums"
      >
        {length} / {question.characterLimit}
      </span>
    </div>
  );
}

// ─── Numeric ─────────────────────────────────────────────────────────────────

function NumericInput({ question }: InputProps<"numeric">) {
  const part = usePartProps();
  return (
    <Questionnaire.Input
      data-slot="quiz-input"
      type="number"
      inputMode={question.allowDecimals ? "decimal" : "numeric"}
      min={question.min ?? undefined}
      max={question.max ?? undefined}
      step={question.allowDecimals ? "any" : 1}
      {...part("input", { structural: "min-w-0" })}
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
  const part = usePartProps();
  // `null` until the respondent moves the slider: the start position is shown
  // but is not an answer.
  const [value, setValue] = React.useState<number | null>(null);
  const { labels } = question;
  const hasLabels = labels.left || labels.center || labels.right;
  const whole =
    Number.isInteger(question.min) &&
    Number.isInteger(question.max) &&
    Number.isInteger(question.start);

  return (
    <>
      {question.tooltip.show ? (
        <output
          aria-live="polite"
          {...part("sliderValue", { current: value !== null })}
        >
          {formatScaleValue(value ?? question.start, question)}
        </output>
      ) : null}
      {/*
        The primitive has no range input, so one is swapped in. `start` is the
        DOM default rather than the primitive's `defaultValue`, so the thumb sits
        at `start` without counting as an answer until it is moved.
      */}
      <Questionnaire.Input
        data-slot="quiz-slider"
        onChange={(e) => setValue(Number(e.target.value))}
        render={
          <input
            type="range"
            min={question.min}
            max={question.max}
            step={whole ? 1 : "any"}
            defaultValue={question.start}
          />
        }
        {...part("slider")}
      />
      {hasLabels ? (
        <div aria-hidden="true" {...part("sliderLabels")}>
          <span className="text-start">{labels.left}</span>
          <span className="text-center">{labels.center}</span>
          <span className="text-end">{labels.right}</span>
        </div>
      ) : null}
    </>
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

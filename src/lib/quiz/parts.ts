// path: src/lib/quiz/parts.ts

import { buildDesign } from "@/lib/import/design";
import type { Layer } from "@/types/funnel";
import type { QuizQuestion } from "./types";

/**
 * The styleable parts of a quiz, modelled as locked child layers of the `quiz`
 * layer so they show up in the Layers tab and the right panel like the parts of
 * a form do.
 *
 * Unlike a form, these layers are NOT the DOM: the markup comes from the
 * questionnaire primitive and the content from the CMS. A part layer is a
 * style anchor — the renderer applies its classes to the matching element and
 * tags that element with the layer's id so canvas selection works.
 *
 * Pure and isomorphic (no React, no stores): the editor and the public
 * renderer read parts the same way.
 */

export const QUIZ_PART_LAYER_NAME = "quizPart";
const KEY_PREFIX = "quiz.";

/** What a part is, which decides the right-panel controls it offers. */
export type QuizPartKind = "text" | "box" | "button" | "input";

type QuestionType = QuizQuestion["type"];

/** When a part is on screen, so the editor preview can show it on selection. */
interface Appears {
  types?: readonly QuestionType[];
  /** Positional rules: previous needs a question before it, and so on. */
  when?:
    | "notFirst"
    | "notLast"
    | "last"
    | "optional"
    | "hasDescription"
    | "hasMedia";
}

interface PartSpec {
  key: string;
  label: string;
  kind: QuizPartKind;
  /** Visual defaults. The single source for both the template and the fallback. */
  classes: string;
  appears?: Appears;
  children?: readonly PartSpec[];
}

const CHOICE: readonly QuestionType[] = ["single_choice", "multiple_choice"];

const BUTTON_BASE =
  "flex flex-row items-center justify-center pl-[16px] pr-[16px] h-[40px] text-[14px] font-medium leading-[20px] rounded-[12px] cursor-pointer transition-colors disabled:opacity-50";

/** The default structure, in DOM order. */
const SPECS = [
  {
    key: "progress",
    label: "Progress text",
    kind: "text",
    classes: "text-[14px] leading-[20px] text-[#737373] tabular-nums",
  },
  {
    key: "question",
    label: "Question",
    kind: "box",
    classes: "flex flex-col gap-[16px]",
    children: [
      {
        key: "title",
        label: "Question title",
        kind: "text",
        classes:
          "mb-[8px] text-[24px] font-semibold leading-[32px] text-[#171717]",
      },
      {
        key: "description",
        label: "Question description",
        kind: "text",
        classes: "text-[14px] leading-[20px] text-[#737373]",
        appears: { when: "hasDescription" },
      },
      {
        key: "media",
        label: "Question media",
        kind: "box",
        classes: "w-[100%] overflow-hidden rounded-[12px]",
        appears: { when: "hasMedia" },
      },
      {
        key: "answers",
        label: "Answers",
        kind: "box",
        classes: "grid gap-[8px]",
        appears: { types: CHOICE },
        children: [
          {
            key: "answer",
            label: "Answer",
            kind: "box",
            classes:
              "flex items-start gap-[12px] pl-[16px] pr-[16px] pt-[12px] pb-[12px] border-[1px] border-solid border-[#d4d4d4] rounded-[12px] transition-colors hover:bg-[#f5f5f5] current:border-[#171717] current:bg-[#f5f5f5]",
            appears: { types: CHOICE },
            children: [
              {
                key: "answerIndicator",
                label: "Answer indicator",
                kind: "box",
                classes:
                  "mt-[2px] flex items-center justify-center w-[16px] h-[16px] shrink-0 border-[1px] border-solid border-[#a3a3a3] rounded-[999px] text-transparent group-data-[type=checkbox]/quiz-choice:rounded-[4px] current:border-[#171717] current:bg-[#171717] current:text-[#FFFFFF]",
                appears: { types: CHOICE },
              },
              {
                key: "answerTitle",
                label: "Answer title",
                kind: "text",
                classes:
                  "text-[14px] font-medium leading-[20px] text-[#171717]",
                appears: { types: CHOICE },
              },
              {
                key: "answerDescription",
                label: "Answer description",
                kind: "text",
                classes: "text-[12px] leading-[16px] text-[#737373]",
                appears: { types: CHOICE },
              },
            ],
          },
        ],
      },
      {
        key: "input",
        label: "Input",
        kind: "input",
        classes:
          "w-[100%] h-[44px] pl-[16px] pr-[16px] text-[14px] leading-[24px] text-[#171717] bg-[#FFFFFF] border-[1px] border-solid border-[#d4d4d4] rounded-[12px] placeholder:text-[#a8a8a8] focus:outline-none focus:border-[#737373] disabled:opacity-50",
        appears: { types: ["text", "numeric"] },
      },
      {
        key: "sliderValue",
        label: "Slider value",
        kind: "text",
        classes:
          "justify-self-center pl-[8px] pr-[8px] pt-[2px] pb-[2px] text-[14px] font-medium leading-[20px] tabular-nums text-[#737373] bg-[#f5f5f5] rounded-[6px] current:bg-[#171717] current:text-[#FFFFFF]",
        appears: { types: ["sliding_scale"] },
      },
      {
        key: "slider",
        label: "Slider",
        kind: "input",
        classes: "w-[100%] h-[24px] cursor-pointer accent-[#171717]",
        appears: { types: ["sliding_scale"] },
      },
      {
        key: "sliderLabels",
        label: "Slider labels",
        kind: "text",
        classes:
          "grid grid-cols-3 gap-[8px] text-[12px] leading-[16px] text-[#737373]",
        appears: { types: ["sliding_scale"] },
      },
      {
        key: "error",
        label: "Error message",
        kind: "text",
        classes: "text-[14px] leading-[20px] text-[#dc2626]",
      },
    ],
  },
  {
    key: "actions",
    label: "Buttons",
    kind: "box",
    classes: "flex flex-row items-center justify-end gap-[8px] pt-[8px]",
    children: [
      {
        key: "previous",
        label: "Previous button",
        kind: "button",
        classes: `${BUTTON_BASE} mr-auto text-[#171717] border-[1px] border-solid border-[#d4d4d4] hover:bg-[#f5f5f5]`,
        appears: { when: "notFirst" },
        children: [
          {
            key: "previousText",
            label: "Previous text",
            kind: "text",
            classes: "",
            appears: { when: "notFirst" },
          },
        ],
      },
      {
        key: "skip",
        label: "Skip button",
        kind: "button",
        classes: `${BUTTON_BASE} text-[#737373] hover:text-[#171717]`,
        appears: { when: "optional" },
        children: [
          {
            key: "skipText",
            label: "Skip text",
            kind: "text",
            classes: "",
            appears: { when: "optional" },
          },
        ],
      },
      {
        key: "next",
        label: "Next button",
        kind: "button",
        classes: `${BUTTON_BASE} text-[#FFFFFF] bg-[#171717] hover:bg-[#262626]`,
        appears: { when: "notLast" },
        children: [
          {
            key: "nextText",
            label: "Next text",
            kind: "text",
            classes: "",
            appears: { when: "notLast" },
          },
        ],
      },
      {
        key: "submit",
        label: "Submit button",
        kind: "button",
        classes: `${BUTTON_BASE} text-[#FFFFFF] bg-[#171717] hover:bg-[#262626]`,
        appears: { when: "last" },
        children: [
          {
            key: "submitText",
            label: "Submit text",
            kind: "text",
            classes: "",
            appears: { when: "last" },
          },
        ],
      },
    ],
  },
] as const satisfies readonly PartSpec[];

// ─── Derived key type and flat lookup ────────────────────────────────────────

type SpecKeys<T extends readonly PartSpec[]> = T[number] extends infer S
  ? S extends PartSpec
    ? | S["key"]
      | (S["children"] extends readonly PartSpec[]
          ? SpecKeys<S["children"]>
          : never)
    : never
  : never;

export type QuizPartKey = SpecKeys<typeof SPECS>;

const FLAT: PartSpec[] = [];
(function walk(list: readonly PartSpec[]) {
  for (const spec of list) {
    FLAT.push(spec);
    if (spec.children) walk(spec.children);
  }
})(SPECS);

const BY_KEY = new Map<string, PartSpec>(FLAT.map((s) => [s.key, s]));

export const QUIZ_PART_KEYS = FLAT.map((s) => s.key) as QuizPartKey[];

/** Default Tailwind classes for a part; the fallback when its layer is missing. */
export function getQuizPartDefaultClasses(key: QuizPartKey): string {
  return BY_KEY.get(key)?.classes ?? "";
}

// ─── Layer <-> part ──────────────────────────────────────────────────────────

export function isQuizPartLayer(layer: Layer | null | undefined): boolean {
  return layer?.name === QUIZ_PART_LAYER_NAME;
}

/** The part a layer represents, or null when it isn't a (known) quiz part. */
export function getQuizPartKey(
  layer: Layer | null | undefined,
): QuizPartKey | null {
  if (!layer || layer.name !== QUIZ_PART_LAYER_NAME) return null;
  const raw = layer.key?.startsWith(KEY_PREFIX)
    ? layer.key.slice(KEY_PREFIX.length)
    : null;
  return raw && BY_KEY.has(raw) ? (raw as QuizPartKey) : null;
}

export function getQuizPartKind(
  layer: Layer | null | undefined,
): QuizPartKind | null {
  const key = getQuizPartKey(layer);
  return key ? (BY_KEY.get(key)?.kind ?? null) : null;
}

const toClassList = (classes: string) => classes.split(/\s+/).filter(Boolean);

function buildLayer(spec: PartSpec, newId: () => string): Layer {
  const design = buildDesign(spec.classes);
  return {
    id: newId(),
    name: QUIZ_PART_LAYER_NAME,
    key: `${KEY_PREFIX}${spec.key}`,
    customName: spec.label,
    classes: toClassList(spec.classes),
    // Same as the HTML importer: the right panel reads `design`, so seed it
    // from the classes or its controls would look empty.
    ...(design ? { design } : {}),
    // Structure is fixed and content comes from the CMS: style only.
    restrictions: { copy: false, delete: false, move: false, editText: false },
    ...(spec.children
      ? { children: spec.children.map((c) => buildLayer(c, newId)) }
      : {}),
  };
}

/** The default part tree, with ids from `newId`. */
export function createQuizPartLayers(newId: () => string): Layer[] {
  return SPECS.map((spec) => buildLayer(spec, newId));
}

/** The part tree as template children (ids are assigned on insert). */
export function createQuizPartTemplates(): Array<Omit<Layer, "id">> {
  let n = 0;
  const strip = (layer: Layer): Omit<Layer, "id"> => {
    const copy: Partial<Layer> = { ...layer };
    delete copy.id;
    if (layer.children) copy.children = layer.children.map(strip) as Layer[];
    return copy as Omit<Layer, "id">;
  };
  return createQuizPartLayers(() => `tpl-${n++}`).map(strip);
}

// ─── Reading parts back out of a quiz layer ─────────────────────────────────

export interface QuizPartStyle {
  layerId: string;
  /** Resolved class string of the part layer. */
  className: string;
  /** The user hid the part (Layers tab visibility). */
  hidden: boolean;
}

export type QuizParts = Partial<Record<QuizPartKey, QuizPartStyle>>;

function classString(layer: Layer): string {
  return Array.isArray(layer.classes)
    ? layer.classes.join(" ")
    : (layer.classes ?? "");
}

/** Collects the quiz layer's part layers by key. Unknown layers are ignored. */
export function extractQuizParts(quizLayer: Layer): QuizParts {
  const parts: QuizParts = {};
  (function walk(children: Layer[] | undefined) {
    for (const child of children ?? []) {
      const key = getQuizPartKey(child);
      if (key && !parts[key]) {
        parts[key] = {
          layerId: child.id,
          className: classString(child),
          hidden: !!child.hidden,
        };
      }
      walk(child.children);
    }
  })(quizLayer.children);
  return parts;
}

/** Part keys with no layer under this quiz layer. */
export function getMissingQuizPartKeys(quizLayer: Layer): QuizPartKey[] {
  const present = extractQuizParts(quizLayer);
  return QUIZ_PART_KEYS.filter((k) => !present[k]);
}

/**
 * Adds any missing part layers (in their default position) without touching
 * existing ones, so styling already done is kept. Returns the new children.
 */
export function ensureQuizParts(
  quizLayer: Layer,
  newId: () => string,
): Layer[] {
  const present = extractQuizParts(quizLayer);

  const merge = (specs: readonly PartSpec[], existing: Layer[]): Layer[] => {
    const out: Layer[] = [];
    // Keep non-part layers and any parts we don't know, in place.
    const known = new Map<string, Layer>();
    for (const layer of existing) {
      const key = getQuizPartKey(layer);
      if (key) known.set(key, layer);
      else out.push(layer);
    }
    const ordered: Layer[] = [];
    for (const spec of specs) {
      const current = known.get(spec.key);
      if (!current) {
        ordered.push(buildLayer(spec, newId));
      } else if (spec.children) {
        ordered.push({
          ...current,
          children: merge(spec.children, current.children ?? []),
        });
      } else {
        ordered.push(current);
      }
    }
    return [...ordered, ...out];
  };

  // `present` is only used to short-circuit when nothing is missing.
  if (QUIZ_PART_KEYS.every((k) => present[k])) return quizLayer.children ?? [];
  return merge(SPECS, quizLayer.children ?? []);
}

// ─── Right-panel controls ────────────────────────────────────────────────────

const CONTROLS: Record<QuizPartKind, ReadonlySet<string>> = {
  text: new Set(["spacing", "sizing", "typography", "effects"]),
  box: new Set([
    "layout",
    "spacing",
    "sizing",
    "typography",
    "backgrounds",
    "borders",
    "effects",
    "transitions",
  ]),
  button: new Set([
    "layout",
    "spacing",
    "sizing",
    "typography",
    "backgrounds",
    "borders",
    "effects",
    "transitions",
  ]),
  input: new Set([
    "spacing",
    "sizing",
    "typography",
    "backgrounds",
    "borders",
    "effects",
    "transitions",
  ]),
};

/** Whether the right panel should offer `controlName` for a part of this kind. */
export function quizPartShowsControl(
  kind: QuizPartKind,
  controlName: string,
): boolean {
  return CONTROLS[kind].has(controlName);
}

// ─── Editor preview: where is this part visible? ────────────────────────────

function appearsOnQuestion(
  spec: PartSpec,
  question: QuizQuestion,
  index: number,
  total: number,
): boolean {
  const a = spec.appears;
  if (!a) return true;
  if (a.types && !a.types.includes(question.type)) return false;
  switch (a.when) {
    case "notFirst":
      return index > 0;
    case "notLast":
      return index < total - 1;
    case "last":
      return index === total - 1;
    case "optional":
      return !question.required;
    case "hasDescription":
      return question.showDescription && !!question.description;
    case "hasMedia":
      return question.media !== null;
    default:
      return true;
  }
}

/**
 * The question the editor preview should show so that `key` is visible: the
 * current one if the part appears there, else the first question where it does.
 * Null when it appears on none (the preview then stays where it is).
 */
export function findQuestionForPart(
  key: QuizPartKey,
  questions: readonly QuizQuestion[],
  currentId: string | null,
): string | null {
  const spec = BY_KEY.get(key);
  if (!spec) return null;
  const total = questions.length;
  const ok = (q: QuizQuestion, i: number) =>
    appearsOnQuestion(spec, q, i, total);

  const currentIndex = questions.findIndex((q) => q.id === currentId);
  const current = questions[currentIndex];
  if (current && ok(current, currentIndex)) return current.id;
  const found = questions.findIndex(ok);
  return found >= 0 ? questions[found]!.id : null;
}

// ─── UI strings ──────────────────────────────────────────────────────────────

export interface QuizLabelsResolved {
  progress: string;
  previous: string;
  skip: string;
  next: string;
  submit: string;
}

export const DEFAULT_QUIZ_LABELS: QuizLabelsResolved = {
  progress: "Question {current} of {total}",
  previous: "Previous",
  skip: "Skip",
  next: "Next",
  submit: "Submit",
};

/** Fills unset (or blank) labels from the defaults. */
export function resolveQuizLabels(
  labels?: Partial<Record<keyof QuizLabelsResolved, string | undefined>> | null,
): QuizLabelsResolved {
  const out = { ...DEFAULT_QUIZ_LABELS };
  for (const key of Object.keys(out) as Array<keyof QuizLabelsResolved>) {
    const value = labels?.[key];
    if (typeof value === "string" && value.trim() !== "") out[key] = value;
  }
  return out;
}

/** `{current}` / `{total}` substitution for the progress text. */
export function formatQuizProgress(
  template: string,
  current: number,
  total: number,
): string {
  return template
    .replaceAll("{current}", String(current))
    .replaceAll("{total}", String(total));
}

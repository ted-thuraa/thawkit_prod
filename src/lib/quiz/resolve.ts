// path: src/lib/quiz/resolve.ts

import {
  normalizeQuizQuestions,
  type NormalizedQuestions,
  type QuizAssetLookup,
  type QuizItemInput,
} from "./normalize";
import type { QuizQuestion } from "./types";
import {
  resolveQuizSchema,
  type QuizSchema,
  type QuizSchemaField,
} from "./validate";

/**
 * Turns a collection's fields + items into the ordered questions a `quiz`
 * layer renders. Pure and isomorphic on purpose: the editor canvas feeds it
 * from its stores today, and the public funnel renderer will feed it from the
 * server (as `Layer._quizQuestions`) without a second implementation.
 */

/** Matches `QuizSettings["mode"]`: one question, or every question as steps. */
export type QuizRenderMode = "single" | "steps";

export type QuizResolveStatus =
  | "ok"
  /** The collection is missing the structural quiz fields. */
  | "not_a_quiz"
  /** Quiz-shaped, but it has no items. */
  | "empty"
  /** `single` mode with no question chosen yet. */
  | "no_item_selected"
  /** `single` mode, but the chosen item no longer exists. */
  | "item_not_found"
  /** There are items, but every one failed normalisation. */
  | "none_valid";

export interface ResolveQuizInput {
  fields: ReadonlyArray<QuizSchemaField>;
  items: ReadonlyArray<QuizItemInput>;
  /** Defaults to "steps". */
  mode?: QuizRenderMode;
  /** `single` mode: the CMS item to render. */
  itemId?: string;
  assets?: QuizAssetLookup;
}

export interface ResolvedQuiz {
  status: QuizResolveStatus;
  /** Valid questions to render, in order. Empty unless `status` is "ok". */
  questions: QuizQuestion[];
  /** Items (within the selection) that failed normalisation, with why. */
  invalid: NormalizedQuestions["invalid"];
  /** Null when the collection isn't quiz-shaped. */
  schema: QuizSchema | null;
  /** ALL of the collection's items in display order, regardless of mode. */
  items: QuizItemInput[];
}

export function resolveQuizQuestions(input: ResolveQuizInput): ResolvedQuiz {
  const { fields, mode = "steps", itemId, assets } = input;

  const schema = resolveQuizSchema(fields);
  // Stable display order: manual order, then id so ties never reshuffle.
  const items = [...input.items].sort(
    (a, b) => a.manual_order - b.manual_order || a.id.localeCompare(b.id),
  );

  const result = (
    status: QuizResolveStatus,
    questions: QuizQuestion[] = [],
    invalid: NormalizedQuestions["invalid"] = [],
  ): ResolvedQuiz => ({ status, questions, invalid, schema, items });

  if (!schema) return result("not_a_quiz");
  if (items.length === 0) return result("empty");

  let selected = items;
  if (mode === "single") {
    if (!itemId) return result("no_item_selected");
    const found = items.find((item) => item.id === itemId);
    if (!found) return result("item_not_found");
    selected = [found];
  }

  const { questions, invalid } = normalizeQuizQuestions(
    selected,
    schema,
    assets,
  );
  return result(questions.length > 0 ? "ok" : "none_valid", questions, invalid);
}

/** The question's title as stored, for pickers and diagnostics (even if invalid). */
export function quizItemTitle(
  schema: QuizSchema | null,
  item: QuizItemInput,
): string {
  const fieldId = schema?.fieldIdByRole.title;
  const title = fieldId ? item.values[fieldId]?.trim() : "";
  return title || "Untitled question";
}

/** Editor-facing explanation for a non-"ok" status. */
export function describeQuizStatus(status: QuizResolveStatus): string {
  switch (status) {
    case "ok":
      return "";
    case "not_a_quiz":
      return "This collection isn't a quiz. Choose a quiz collection.";
    case "empty":
      return "This quiz has no questions yet. Add some in the CMS.";
    case "no_item_selected":
      return "Choose which question to show.";
    case "item_not_found":
      return "The chosen question no longer exists. Choose another.";
    case "none_valid":
      return "None of the questions are complete enough to show. Check them in the CMS.";
  }
}

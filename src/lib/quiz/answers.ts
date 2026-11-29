// path: src/lib/quiz/answers.ts

import type { QuizQuestion } from "./types";

/**
 * Respondent answers — the runtime counterpart of the normalised question
 * contract in `./types` (kept separate on purpose; see the note there).
 *
 * Pure module: no React, no DOM beyond the `FormData` type. The same
 * `validateQuizAnswers` runs in the renderer's host (for feedback) and at the
 * server write boundary (for trust) — never trust client-side validation alone.
 *
 * Scores are deliberately absent: they live on the CMS options and are looked
 * up server-side from `optionId`s, never sent by the client.
 */

export type QuizAnswer =
  | { type: "single_choice"; optionId: string }
  | { type: "multiple_choice"; optionIds: string[] }
  | { type: "text"; value: string }
  | { type: "numeric"; value: number }
  | { type: "sliding_scale"; value: number };

/** Keyed by question id. A missing key means unanswered (or skipped). */
export type QuizAnswers = Record<string, QuizAnswer>;

export interface QuizAnswerIssue {
  questionId: string;
  code:
    | "required"
    | "invalid"
    | "out_of_range"
    | "too_long"
    | "unknown_option"
    | "duplicate";
  message: string;
}

export type QuizAnswersResult =
  | { ok: true; answers: QuizAnswers }
  | { ok: false; issues: QuizAnswerIssue[] };

// ─── DOM → answers ───────────────────────────────────────────────────────────

/**
 * Reads the answers out of the renderer's `<form>` data. Each question's
 * controls are named by the question id; controls that were never answered or
 * were skipped carry no `name` and so are absent from `formData`.
 *
 * This is an adapter, not a validator: blank / unparsable values simply yield
 * no answer. Run `validateQuizAnswers` on the result.
 */
export function readQuizAnswers(
  questions: readonly QuizQuestion[],
  formData: FormData,
): QuizAnswers {
  const answers: QuizAnswers = {};

  for (const q of questions) {
    switch (q.type) {
      case "single_choice": {
        const v = formData.get(q.id);
        if (typeof v === "string" && v !== "") {
          answers[q.id] = { type: "single_choice", optionId: v };
        }
        break;
      }
      case "multiple_choice": {
        const ids = formData
          .getAll(q.id)
          .filter((v): v is string => typeof v === "string" && v !== "");
        if (ids.length > 0) {
          answers[q.id] = { type: "multiple_choice", optionIds: ids };
        }
        break;
      }
      case "text": {
        const v = formData.get(q.id);
        if (typeof v === "string" && v.trim() !== "") {
          answers[q.id] = { type: "text", value: v.trim() };
        }
        break;
      }
      case "numeric":
      case "sliding_scale": {
        const v = formData.get(q.id);
        if (typeof v === "string" && v.trim() !== "") {
          const n = Number(v);
          if (Number.isFinite(n)) answers[q.id] = { type: q.type, value: n };
        }
        break;
      }
    }
  }

  return answers;
}

// ─── Validation ──────────────────────────────────────────────────────────────

function issue(
  questionId: string,
  code: QuizAnswerIssue["code"],
  message: string,
): QuizAnswerIssue[] {
  return [{ questionId, code, message }];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Validates one answer against its question. `answer` is `unknown` on purpose:
 * at the server boundary it is untrusted JSON, so the shape is checked too.
 * `undefined` / `null` means "no answer" and is only an issue when required.
 */
export function validateQuizAnswer(
  question: QuizQuestion,
  answer: unknown,
): QuizAnswerIssue[] {
  const id = question.id;

  if (answer === undefined || answer === null) {
    return question.required
      ? issue(id, "required", "This question is required.")
      : [];
  }
  if (!isRecord(answer) || answer.type !== question.type) {
    return issue(id, "invalid", "The answer does not match the question type.");
  }

  switch (question.type) {
    case "single_choice": {
      const optionId = answer.optionId;
      if (typeof optionId !== "string") {
        return issue(id, "invalid", "Choose one option.");
      }
      return question.options.some((o) => o.id === optionId)
        ? []
        : issue(id, "unknown_option", "That option does not exist.");
    }

    case "multiple_choice": {
      const optionIds = answer.optionIds;
      if (
        !Array.isArray(optionIds) ||
        !optionIds.every((v) => typeof v === "string")
      ) {
        return issue(id, "invalid", "Choose one or more options.");
      }
      if (optionIds.length === 0) {
        return question.required
          ? issue(id, "required", "This question is required.")
          : [];
      }
      if (new Set(optionIds).size !== optionIds.length) {
        return issue(id, "duplicate", "An option was chosen more than once.");
      }
      const known = new Set(question.options.map((o) => o.id));
      return optionIds.every((v) => known.has(v))
        ? []
        : issue(id, "unknown_option", "An option does not exist.");
    }

    case "text": {
      const value = answer.value;
      if (typeof value !== "string") {
        return issue(id, "invalid", "Enter some text.");
      }
      if (value.trim() === "") {
        return question.required
          ? issue(id, "required", "This question is required.")
          : [];
      }
      return value.length > question.characterLimit
        ? issue(
            id,
            "too_long",
            `Use at most ${question.characterLimit} characters.`,
          )
        : [];
    }

    case "numeric": {
      const value = answer.value;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return issue(id, "invalid", "Enter a number.");
      }
      if (!question.allowDecimals && !Number.isInteger(value)) {
        return issue(id, "invalid", "Enter a whole number.");
      }
      if (
        (question.min !== null && value < question.min) ||
        (question.max !== null && value > question.max)
      ) {
        return issue(id, "out_of_range", "That number is out of range.");
      }
      return [];
    }

    case "sliding_scale": {
      const value = answer.value;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return issue(id, "invalid", "Choose a value.");
      }
      return value < question.min || value > question.max
        ? issue(id, "out_of_range", "That value is out of range.")
        : [];
    }
  }
}

/**
 * Validates a whole submission. On success the returned `answers` are rebuilt
 * from the known questions only (unknown keys are dropped, never persisted).
 */
export function validateQuizAnswers(
  questions: readonly QuizQuestion[],
  answers: unknown,
): QuizAnswersResult {
  const input = isRecord(answers) ? answers : {};
  const issues: QuizAnswerIssue[] = [];
  const clean: QuizAnswers = {};

  for (const q of questions) {
    const raw = input[q.id];
    const found = validateQuizAnswer(q, raw);
    if (found.length > 0) {
      issues.push(...found);
    } else if (raw !== undefined && raw !== null) {
      // A valid-but-empty answer (e.g. `optionIds: []` on an optional
      // question) is treated as unanswered rather than stored.
      const empty =
        (q.type === "multiple_choice" &&
          (raw as { optionIds: string[] }).optionIds.length === 0) ||
        (q.type === "text" && (raw as { value: string }).value.trim() === "");
      if (!empty) clean[q.id] = raw as QuizAnswer;
    }
  }

  return issues.length > 0 ? { ok: false, issues } : { ok: true, answers: clean };
}

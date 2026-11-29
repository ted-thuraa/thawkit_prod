import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { QuizRenderer } from "@/components/quiz/QuizRenderer";
import type { QuizQuestion } from "@/lib/quiz";

const base = {
  collectionId: "c1",
  order: 0,
  description: null,
  showDescription: true,
  required: true,
  media: null,
} as const;

const opt = (id: string) => ({ id, title: `Option ${id}`, description: null, score: 1, icon: null, image: null });

const questions: QuizQuestion[] = [
  { ...base, id: "q1", title: "Pick one", type: "single_choice", allowMultiple: false, options: [opt("a"), opt("b")] },
  { ...base, id: "q2", title: "Pick some", type: "multiple_choice", allowMultiple: true, options: [opt("a"), opt("b")] },
  { ...base, id: "q3", title: "Tell us", type: "text", inputType: "multi_line", characterLimit: 200 },
  { ...base, id: "q4", title: "How many", type: "numeric", min: 1, max: 9, allowDecimals: false },
  {
    ...base,
    id: "q5",
    title: "How much",
    type: "sliding_scale",
    min: 0,
    max: 10,
    start: 5,
    labels: { left: "Low", center: null, right: "High" },
    tooltip: { show: true, format: "percent" },
  },
];

const html = (qs: QuizQuestion[], props: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(QuizRenderer, { questions: qs, ...props }));

describe("QuizRenderer", () => {
  it("renders nothing without questions", () => {
    expect(html([])).toBe("");
  });

  it("picks the input from each question's type", () => {
    const out = html(questions);
    expect(out).toContain('type="radio"');
    expect(out).toContain('type="checkbox"');
    expect(out).toContain("<textarea");
    expect(out).toMatch(/<input[^>]*type="number"[^>]*min="1"[^>]*max="9"|<input[^>]*min="1"[^>]*max="9"[^>]*type="number"/);
    expect(out).toMatch(/type="range"/);
  });

  it("shows progress only for several questions", () => {
    expect(html(questions)).toContain("Question 1 of 5");
    expect(html(questions.slice(0, 1))).not.toContain("Question 1 of");
  });

  it("keys controls by question id and choices by option id", () => {
    const out = html(questions);
    expect(out).toContain('name="q1"');
    expect(out).toContain('value="a"');
  });

  it("does not submit an untouched slider start value as an answer", () => {
    // Un-answered controls carry no `name`, so FormData omits them.
    const out = html([questions[4]]);
    expect(out).toMatch(/<input(?![^>]*name=)[^>]*type="range"|<input(?![^>]*name=)[^>]*min="0"/);
  });

  it("is inert in preview mode", () => {
    const out = html(questions, { preview: true });
    expect(out).toContain("inert");
    expect(out).toContain("pointer-events-none");
  });
});

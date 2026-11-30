// @vitest-environment jsdom
import "../file-manager/jsdom-polyfills";
import { createElement as h } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { QuizRenderer } from "@/components/quiz/QuizRenderer";
import type { QuizQuestion } from "@/lib/quiz";

afterEach(cleanup);

const base = {
  collectionId: "c1",
  order: 0,
  description: null,
  showDescription: true,
  media: null,
} as const;

const opt = (id: string, title = `Option ${id}`) => ({ id, title, description: null, score: 1, icon: null, image: null });

const single = (required = true): QuizQuestion => ({
  ...base,
  id: "q-single",
  title: "Pick one",
  required,
  type: "single_choice",
  allowMultiple: false,
  options: [opt("a"), opt("b")],
});
const multi: QuizQuestion = {
  ...base,
  id: "q-multi",
  title: "Pick some",
  required: true,
  type: "multiple_choice",
  allowMultiple: true,
  options: [opt("x"), opt("y"), opt("z")],
};
const multiline: QuizQuestion = {
  ...base,
  id: "q-text",
  title: "Tell us",
  required: true,
  type: "text",
  inputType: "multi_line",
  characterLimit: 100,
};
const numeric: QuizQuestion = {
  ...base,
  id: "q-num",
  title: "How many",
  required: true,
  type: "numeric",
  min: 1,
  max: 9,
  allowDecimals: false,
};
const slider = (required = true): QuizQuestion => ({
  ...base,
  id: "q-slider",
  title: "How much",
  required,
  type: "sliding_scale",
  min: 0,
  max: 10,
  start: 5,
  labels: { left: null, center: null, right: null },
  tooltip: { show: true, format: "actual" },
});

describe("QuizRenderer interaction", () => {
  it("walks all five question types and submits typed answers", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(h(QuizRenderer, { questions: [single(), multi, multiline, numeric, slider()], onSubmit }));

    await user.click(screen.getByLabelText("Option b"));
    await user.click(screen.getByRole("button", { name: "Next" }));

    await user.click(screen.getByLabelText("Option x"));
    await user.click(screen.getByLabelText("Option z"));
    await user.click(screen.getByRole("button", { name: "Next" }));

    // Plain Enter inside the textarea must insert a newline, not advance.
    const textarea = screen.getByRole("textbox");
    await user.type(textarea, "line one{Enter}line two");
    expect((textarea as HTMLTextAreaElement).value).toBe("line one\nline two");
    expect(onSubmit).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Next" }));

    await user.type(screen.getByRole("spinbutton"), "7");
    await user.click(screen.getByRole("button", { name: "Next" }));

    fireEvent.change(screen.getByRole("slider"), { target: { value: "8" } });
    await user.click(screen.getByRole("button", { name: "Submit" }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({
      "q-single": { type: "single_choice", optionId: "b" },
      "q-multi": { type: "multiple_choice", optionIds: ["x", "z"] },
      "q-text": { type: "text", value: "line one\nline two" },
      "q-num": { type: "numeric", value: 7 },
      "q-slider": { type: "sliding_scale", value: 8 },
    });
  });

  it("blocks Next on an unanswered required question", async () => {
    const user = userEvent.setup();
    render(h(QuizRenderer, { questions: [single(), multi] }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("alert").textContent).toBe("Choose an answer to continue.");
    expect(screen.getByText("Question 1 of 2")).toBeTruthy();
  });

  it("does not count an untouched slider as an answer", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(h(QuizRenderer, { questions: [slider()], onSubmit }));
    await user.click(screen.getByRole("button", { name: "Submit" }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("Move the slider to choose a value.");
  });

  it("lets an optional question be skipped and omits it from the answers", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(h(QuizRenderer, { questions: [single(false), slider(false)], onSubmit }));
    await user.click(screen.getByRole("button", { name: "Skip" }));
    await user.click(screen.getByRole("button", { name: "Skip" }));
    expect(onSubmit).toHaveBeenCalledWith({});
  });

  it("ignores submit in preview mode", async () => {
    const onSubmit = vi.fn();
    const { container } = render(h(QuizRenderer, { questions: [single()], onSubmit, preview: true }));
    fireEvent.submit(container.querySelector("form")!);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("QuizRenderer auto-advance", () => {
  const second = (): QuizQuestion => ({ ...single(), id: "q-second", title: "Second" });

  it("advances after a single-choice pick, but never on the last question", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(h(QuizRenderer, { questions: [single(), second()], onSubmit, autoAdvance: true }));

    expect(screen.getByText("Question 1 of 2")).toBeTruthy();
    await user.click(screen.getAllByLabelText("Option a")[0]!);
    expect(await screen.findByText("Question 2 of 2")).toBeTruthy();

    // Last question: picking an option must NOT submit; Submit stays explicit.
    await user.click(screen.getAllByLabelText("Option b")[1]!);
    await new Promise((r) => setTimeout(r, 300));
    expect(onSubmit).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Submit" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("does not advance when the setting is off, or for multiple choice", async () => {
    const user = userEvent.setup();
    render(h(QuizRenderer, { questions: [single(), second()] }));
    await user.click(screen.getAllByLabelText("Option a")[0]!);
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.getByText("Question 1 of 2")).toBeTruthy();

    cleanup();
    render(h(QuizRenderer, { questions: [multi, second()], autoAdvance: true }));
    await user.click(screen.getByLabelText("Option x"));
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.getByText("Question 1 of 2")).toBeTruthy();
  });
});

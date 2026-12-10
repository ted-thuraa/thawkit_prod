// @vitest-environment jsdom
import "../file-manager/jsdom-polyfills";
import { createElement as h } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { QuizRenderer } from "@/components/quiz/QuizRenderer";
import type { QuizEditorBridge } from "@/components/quiz/quiz-parts-context";
import type { QuizParts, QuizQuestion } from "@/lib/quiz";

afterEach(cleanup);

const base = { collectionId: "c", order: 0, description: "Why we ask", showDescription: true, required: true, media: null } as const;
const opt = (id: string, title: string) => ({ id, title, description: `About ${title}`, score: 1, icon: null, image: null });

const q = (id: string, title: string): QuizQuestion => ({
  ...base,
  id,
  title,
  type: "single_choice",
  allowMultiple: false,
  options: [opt("opt_aaa", "Alpha"), opt("opt_bbb", "Beta")],
});
const questions = [q("q1", "First?"), q("q2", "Second?"), q("q3", "Third?")];

const part = (key: string, className: string, hidden = false) => ({ layerId: `L-${key}`, className, hidden });
const parts: QuizParts = {
  progress: part("progress", "progress-custom"),
  question: part("question", "flex flex-col gap-9"),
  title: part("title", "text-3xl title-custom"),
  description: part("description", "desc-custom"),
  answers: part("answers", "answers-custom"),
  answer: part("answer", "card-custom"),
  answerIndicator: part("answerIndicator", "indicator-custom"),
  answerTitle: part("answerTitle", "atitle-custom"),
  answerDescription: part("answerDescription", "adesc-custom"),
  error: part("error", "error-custom"),
  actions: part("actions", "actions-custom"),
  previous: part("previous", "prev-custom"),
  previousText: part("previousText", "prevtext-custom"),
  skip: part("skip", "skip-custom"),
  skipText: part("skipText", "skiptext-custom"),
  next: part("next", "next-custom"),
  nextText: part("nextText", "nexttext-custom"),
  submit: part("submit", "submit-custom"),
  submitText: part("submitText", "submittext-custom"),
};

const byId = (c: HTMLElement, key: string) => c.querySelector<HTMLElement>(`[data-layer-id="L-${key}"]`);
const bridge = (over: Partial<QuizEditorBridge> = {}): QuizEditorBridge => ({
  onSelect: vi.fn(),
  onHover: vi.fn(),
  previewCurrent: false,
  previewError: false,
  ...over,
});

describe("QuizRenderer parts: styling from layers", () => {
  it("applies each part layer's classes and tags the element with the layer id", () => {
    const { container } = render(h(QuizRenderer, { questions, parts }));
    expect(byId(container, "progress")?.className).toContain("progress-custom");
    expect(byId(container, "title")?.className).toContain("title-custom");
    expect(byId(container, "description")?.className).toContain("desc-custom");
    expect(byId(container, "answers")?.className).toContain("answers-custom");
    expect(byId(container, "next")?.className).toContain("next-custom");
    expect(byId(container, "nextText")?.textContent).toBe("Next");
    // One card per option, each tagged.
    const cards = container.querySelectorAll('[data-layer-id="L-answer"]');
    expect(cards).toHaveLength(2 * questions.length);
    expect(cards[0]?.className).toContain("card-custom");
    expect(cards[0]?.tagName).toBe("LABEL");
    expect(container.querySelector('[data-layer-id="L-answerTitle"]')?.textContent).toBe("Alpha");
  });

  it("applies the layer's classes alone, not stacked on hidden defaults", () => {
    const { container } = render(h(QuizRenderer, { questions, parts }));
    // The default title class must not leak in once the layer defines its own.
    expect(byId(container, "title")?.className).not.toContain("text-[24px]");
  });

  it("lets the form step aside so the quiz layer's own element does the layout", () => {
    const { container } = render(h(QuizRenderer, { questions, parts }));
    expect(container.querySelector("form")?.className).toContain("contents");
  });

  it("falls back to the defaults, with its own layout, for quizzes without part layers", () => {
    const { container } = render(h(QuizRenderer, { questions }));
    const form = container.querySelector("form")!;
    expect(form.className).toContain("flex");
    expect(form.className).not.toContain("contents");
    expect(container.querySelector("legend")?.className).toContain("text-[24px]");
    expect(container.querySelector("[data-layer-id]")).toBeNull();
  });

  it("falls back per part when a single part layer is missing", () => {
    const { title: _omit, ...withoutTitle } = parts;
    void _omit;
    const { container } = render(h(QuizRenderer, { questions, parts: withoutTitle }));
    expect(container.querySelector("legend")?.className).toContain("text-[24px]");
    expect(byId(container, "next")?.className).toContain("next-custom");
  });

  it("hides a part the user hid", () => {
    const { container } = render(
      h(QuizRenderer, { questions, parts: { ...parts, progress: part("progress", "progress-custom", true) } }),
    );
    expect(byId(container, "progress")?.className).toContain("hidden");
  });
});

describe("QuizRenderer parts: labels", () => {
  it("uses the defaults, then the layer's own labels", () => {
    const { rerender } = render(h(QuizRenderer, { questions, parts }));
    expect(screen.getByText("Question 1 of 3")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next" })).toBeTruthy();

    rerender(
      h(QuizRenderer, {
        questions,
        parts,
        labels: { progress: "Step {current} / {total}", next: "Continue", previous: "Back", submit: "Finish" },
      }),
    );
    expect(screen.getByText("Step 1 / 3")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continue" })).toBeTruthy();
  });
});

describe("QuizRenderer parts: selected answer = the Current state", () => {
  it("marks the picked card and everything inside it aria-current, and only those", async () => {
    const user = userEvent.setup();
    const { container } = render(h(QuizRenderer, { questions: [questions[0]!], parts }));
    const cards = [...container.querySelectorAll<HTMLElement>('[data-layer-id="L-answer"]')];
    expect(cards.every((c) => !c.hasAttribute("aria-current"))).toBe(true);

    await user.click(screen.getByLabelText(/Alpha/));
    expect(cards[0]!.getAttribute("aria-current")).toBe("true");
    expect(cards[0]!.querySelector('[data-layer-id="L-answerTitle"]')?.getAttribute("aria-current")).toBe("true");
    expect(cards[0]!.querySelector('[data-layer-id="L-answerIndicator"]')?.getAttribute("aria-current")).toBe("true");
    expect(cards[1]!.hasAttribute("aria-current")).toBe(false);
    expect(cards[1]!.querySelector('[data-layer-id="L-answerTitle"]')?.hasAttribute("aria-current")).toBe(false);
  });
});

describe("QuizRenderer parts: editor canvas", () => {
  it("selects the part's layer on click instead of answering or navigating", async () => {
    const user = userEvent.setup();
    const editor = bridge();
    const { container } = render(
      h(QuizRenderer, { questions, parts, preview: true, editor, activeQuestionId: "q1" }),
    );

    await user.click(byId(container, "title")!);
    expect(editor.onSelect).toHaveBeenLastCalledWith("L-title", expect.anything());

    // An answer card selects its layer and is NOT checked.
    await user.click(container.querySelector('[data-layer-id="L-answer"]')!);
    expect(editor.onSelect).toHaveBeenLastCalledWith("L-answer", expect.anything());
    expect(container.querySelectorAll("input:checked")).toHaveLength(0);

    // The text inside an answer is its own target.
    await user.click(container.querySelector('[data-layer-id="L-answerTitle"]')!);
    expect(editor.onSelect).toHaveBeenLastCalledWith("L-answerTitle", expect.anything());

    // A button selects its layer and the step does not change.
    await user.click(byId(container, "next")!);
    expect(editor.onSelect).toHaveBeenLastCalledWith("L-next", expect.anything());
    expect(screen.getByText("Question 1 of 3")).toBeTruthy();
  });

  it("reports hover over a part", async () => {
    const user = userEvent.setup();
    const editor = bridge();
    const { container } = render(
      h(QuizRenderer, { questions, parts, preview: true, editor, activeQuestionId: "q1" }),
    );
    await user.hover(byId(container, "title")!);
    expect(editor.onHover).toHaveBeenCalledWith("L-title");
  });

  it("shows the question chosen for the preview", () => {
    render(h(QuizRenderer, { questions, parts, preview: true, editor: bridge(), activeQuestionId: "q2" }));
    expect(screen.getByText("Question 2 of 3")).toBeTruthy();
  });

  it("previews the Current state on every answer when asked", () => {
    const { container } = render(
      h(QuizRenderer, {
        questions: [questions[0]!],
        parts,
        preview: true,
        editor: bridge({ previewCurrent: true }),
        activeQuestionId: "q1",
      }),
    );
    const cards = [...container.querySelectorAll('[data-layer-id="L-answer"]')];
    expect(cards.every((c) => c.getAttribute("aria-current") === "true")).toBe(true);
  });

  it("shows a sample error, styled by the error part, on the previewed question only", () => {
    const { container } = render(
      h(QuizRenderer, {
        questions,
        parts,
        preview: true,
        editor: bridge({ previewError: true }),
        activeQuestionId: "q2",
      }),
    );
    // Hidden items keep their own (hidden) error element, so look at the item
    // that is actually showing.
    const shown = container.querySelectorAll('fieldset:not([hidden]) [data-layer-id="L-error"]');
    expect(shown).toHaveLength(1);
    expect(shown[0]?.tagName).toBe("P");
    expect(shown[0]?.textContent).toBe("Choose an answer to continue.");
    expect(shown[0]?.className).toContain("error-custom");
  });

  it("stays fully inert (nothing selectable) for quizzes without part layers", () => {
    const { container } = render(
      h(QuizRenderer, { questions, preview: true, editor: bridge(), activeQuestionId: "q1" }),
    );
    expect(container.querySelector("form")?.hasAttribute("inert")).toBe(true);
  });
});

// @vitest-environment jsdom
/**
 * The merge-tag picker (spec §5) and its store: groups, drill-down and back,
 * bold names with sample values, search across groups, and inserting into
 * the inline editor. Positioning (it hangs off the toolbar's `{ }` button)
 * needs real layout and is checked in the browser.
 */
import "../file-manager/jsdom-polyfills";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/auth", () => ({ auth: {}, getServerSession: vi.fn() }));
vi.mock("@/actions/editor/editor-actions", () => ({
  createPageAction: vi.fn(),
  deletePageAction: vi.fn(),
  duplicatePageAction: vi.fn(),
  savePageLayersAction: vi.fn(),
}));
vi.mock("@/lib/editor/editor-read-api", () => ({ pagesReadApi: {} }));

import {
  MergeTagPickerButton,
  MergeTagPickerPanel,
} from "@/app/(main)/campaign/[campaignId]/edit/_components/result/MergeTagPicker";
import { Editor } from "@tiptap/core";
import Document from "@tiptap/extension-document";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import { DynamicVariable } from "@/lib/tiptap-extensions/dynamic-variable";
import {
  buildMergeTagCatalog,
  createMergeTagVariable,
} from "@/lib/merge-tags/catalog";
import type { QuizQuestion } from "@/lib/quiz/types";
import { useCanvasTextEditorStore } from "@/stores/editor/useCanvasTextEditorStore";
import { useMergeTagStore } from "@/stores/editor/useMergeTagStore";

const QUESTION = {
  id: "q1",
  collectionId: "quiz",
  order: 0,
  title: "Budget?",
  description: null,
  showDescription: false,
  required: true,
  media: null,
  scored: true,
  categoryIds: [],
  type: "single_choice",
  allowMultiple: false,
  options: [
    { id: "o1", title: "Small", description: null, score: 1, categoryPoints: {}, icon: null, image: null },
  ],
} as unknown as QuizQuestion;

const catalogFor = (overall: number) =>
  buildMergeTagCatalog({
    questions: [QUESTION],
    categories: [{ id: "cat-a", name: "Marketing", excluded: false }],
    maxPoints: { overall: 10, categories: { "cat-a": 10 } },
    tiers: [
      { id: "tier_low", label: "Low", color: "#ef4444", from: 0, to: 39 },
      { id: "tier_mid", label: "Medium", color: "#f97316", from: 40, to: 79 },
      { id: "tier_high", label: "High", color: "#22c55e", from: 80, to: 100 },
    ],
    scores: { overall, categories: {} },
    funnelName: "Scorecard",
    pages: [],
    baseUrl: "https://scorecard.thawkit.com",
    completedAt: new Date("2026-03-26T09:38:00Z"),
  });

/** The host toolbar supplies its own button. */
const BUTTON_PROPS = {
  iframeElement: null,
  zoom: 100,
  renderTrigger: (pressed: boolean) =>
    h(
      "button",
      { type: "button", "aria-label": "Insert merge tag", "aria-pressed": pressed },
      "{ }",
    ),
};

const realAddFieldVariable = useCanvasTextEditorStore.getState().addFieldVariable;

beforeEach(() => {
  useMergeTagStore.getState().reset();
});
afterEach(() => {
  cleanup();
  useCanvasTextEditorStore.setState({
    editor: null,
    isEditing: false,
    addFieldVariable: realAddFieldVariable,
  });
});

describe("MergeTagPickerPanel", () => {
  it("lists the groups, drills in, shows samples and goes back", () => {
    const onPick = vi.fn();
    render(h(MergeTagPickerPanel, { catalog: catalogFor(60), onPick }));

    for (const group of ["Quiz answers", "Scores", "Lead", "Scorecard", "Links", "Other"]) {
      expect(screen.getByText(group)).toBeTruthy();
    }

    fireEvent.click(screen.getByText("Lead"));
    expect(screen.getByText("First name")).toBeTruthy();
    expect(screen.getByText("John")).toBeTruthy();
    expect(screen.queryByText("Scores")).toBeNull();

    // "‹ Lead" goes back up.
    fireEvent.click(screen.getByRole("button", { name: "Back to all groups" }));
    expect(screen.getByText("Scores")).toBeTruthy();
  });

  it("score samples follow the simulated score", () => {
    const { rerender } = render(
      h(MergeTagPickerPanel, { catalog: catalogFor(60), onPick: vi.fn() }),
    );
    fireEvent.click(screen.getByText("Scores"));
    fireEvent.click(screen.getByText("Overall"));
    expect(screen.getByText("Medium")).toBeTruthy();
    expect(screen.getByText("60%")).toBeTruthy();

    rerender(h(MergeTagPickerPanel, { catalog: catalogFor(90), onPick: vi.fn() }));
    expect(screen.getByText("High")).toBeTruthy();
    expect(screen.getByText("90%")).toBeTruthy();
  });

  it("picking a tag reports it", () => {
    const onPick = vi.fn();
    render(h(MergeTagPickerPanel, { catalog: catalogFor(60), onPick }));
    fireEvent.click(screen.getByText("Quiz answers"));
    fireEvent.click(screen.getByText("Budget?"));
    fireEvent.click(screen.getByText("Answer"));
    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ key: "answer.q1.answer", label: "Budget? · Answer" }),
    );
  });

  it("search lists matches from every group, with where they live", () => {
    render(h(MergeTagPickerPanel, { catalog: catalogFor(60), onPick: vi.fn() }));
    fireEvent.change(screen.getByPlaceholderText("Search merge tags"), {
      target: { value: "tier" },
    });
    expect(screen.getByText("Overall · Tier")).toBeTruthy();
    expect(screen.getByText("Marketing · Tier")).toBeTruthy();
    expect(screen.getByText(/Scores › Overall/)).toBeTruthy();
  });

  it("keyboard: → opens the highlighted group, ← goes back", () => {
    render(h(MergeTagPickerPanel, { catalog: catalogFor(60), onPick: vi.fn() }));
    const input = screen.getByPlaceholderText("Search merge tags");
    // The first group is highlighted; move to Scores and open it.
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowRight" });
    expect(screen.getByText("Highest category name")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Back to all groups" })).toBeTruthy();
    expect(input.getAttribute("aria-label")).toBe("Search merge tags (in Scores)");
    fireEvent.keyDown(input, { key: "ArrowLeft" });
    expect(screen.getByText("Quiz answers")).toBeTruthy();
  });

  it("Backspace in an empty search goes up a level", () => {
    render(h(MergeTagPickerPanel, { catalog: catalogFor(60), onPick: vi.fn() }));
    fireEvent.click(screen.getByText("Other"));
    expect(screen.getByText("UTM source")).toBeTruthy();
    fireEvent.keyDown(screen.getByPlaceholderText("Search merge tags"), { key: "Backspace" });
    expect(screen.getByText("Quiz answers")).toBeTruthy();
  });
});

describe("MergeTagPickerButton", () => {
  it("renders nothing off a result page (no catalog)", () => {
    const { container } = render(
      h(MergeTagPickerButton, BUTTON_PROPS),
    );
    expect(container.innerHTML).toBe("");
  });

  it("opens, inserts the tag at the caret with its label, and closes", () => {
    const addFieldVariable = vi.fn();
    const focus = vi.fn();
    useCanvasTextEditorStore.setState({
      editor: { isDestroyed: false, commands: { focus } } as never,
      isEditing: true,
      addFieldVariable,
    });
    act(() => useMergeTagStore.getState().setCatalog(catalogFor(60)));
    render(h(MergeTagPickerButton, BUTTON_PROPS));

    fireEvent.click(screen.getByRole("button", { name: "Insert merge tag" }));
    expect(useMergeTagStore.getState().pickerOpen).toBe(true);
    expect(
      screen.getByRole("button", { name: "Insert merge tag" }).getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(screen.getByText("Lead"));
    fireEvent.click(screen.getByText("Email"));

    expect(addFieldVariable).toHaveBeenCalledWith(
      {
        type: "field",
        data: {
          field_id: "lead.email",
          field_type: "text",
          relationships: [],
          source: "result",
        },
      },
      undefined,
      undefined,
      "Email",
    );
    expect(useMergeTagStore.getState().pickerOpen).toBe(false);
  });

  it("the slash menu opens it at the caret (the button isn't pressed)", () => {
    useCanvasTextEditorStore.setState({
      editor: { isDestroyed: false, commands: { focus: vi.fn() } } as never,
      isEditing: true,
    });
    act(() => useMergeTagStore.getState().setCatalog(catalogFor(60)));
    render(h(MergeTagPickerButton, BUTTON_PROPS));
    act(() => useMergeTagStore.getState().setPickerOpen(true, "caret"));
    expect(useMergeTagStore.getState().pickerAnchor).toBe("caret");
    expect(screen.getByPlaceholderText("Search merge tags")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Insert merge tag" }).getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("closes when inline editing ends", () => {
    useCanvasTextEditorStore.setState({
      editor: { isDestroyed: false, commands: { focus: vi.fn() } } as never,
      isEditing: true,
    });
    act(() => useMergeTagStore.getState().setCatalog(catalogFor(60)));
    render(h(MergeTagPickerButton, BUTTON_PROPS));
    act(() => useMergeTagStore.getState().setPickerOpen(true));
    act(() => useCanvasTextEditorStore.setState({ isEditing: false }));
    expect(useMergeTagStore.getState().pickerOpen).toBe(false);
  });

  it("closing returns focus to the editor, not the button", async () => {
    const focus = vi.fn();
    useCanvasTextEditorStore.setState({
      editor: { isDestroyed: false, commands: { focus } } as never,
      isEditing: true,
    });
    act(() => useMergeTagStore.getState().setCatalog(catalogFor(60)));
    render(h(MergeTagPickerButton, BUTTON_PROPS));
    act(() => useMergeTagStore.getState().setPickerOpen(true));
    fireEvent.keyDown(screen.getByPlaceholderText("Search merge tags"), { key: "Escape" });
    expect(useMergeTagStore.getState().pickerOpen).toBe(false);
    // Radix restores focus a tick after the content unmounts.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(focus).toHaveBeenCalled();
    expect(document.activeElement).not.toBe(
      screen.queryByRole("button", { name: "Insert merge tag" }),
    );
  });
});

describe("inserting into the inline editor (real addFieldVariable)", () => {
  const editors: Editor[] = [];
  afterEach(() => {
    editors.splice(0).forEach((editor) => editor.destroy());
  });

  function insertOver(html: string, from: number, to: number) {
    const editor = new Editor({
      element: document.createElement("div"),
      extensions: [Document, Paragraph, Text, DynamicVariable],
      content: html,
    });
    editors.push(editor);
    editor.commands.setTextSelection({ from, to });
    useCanvasTextEditorStore.setState({ editor: editor as never });
    const tag = catalogFor(60).tags.find((t) => t.key === "lead.first_name")!;
    useCanvasTextEditorStore
      .getState()
      .addFieldVariable(createMergeTagVariable(tag), undefined, undefined, tag.label);
    return editor
      .getJSON()
      .content![0].content!.map((n) => (n.type === "text" ? n.text : `{${n.attrs!.label}}`))
      .join("");
  }

  it("replaces the highlighted word; punctuation and spaces stay flush", () => {
    // "Hello world, hi": highlight "world" (positions 7–12).
    expect(insertOver("<p>Hello world, hi</p>", 7, 12)).toBe("Hello {First name}, hi");
    // "Dear John and": highlight "John" (6–10); a space already follows.
    expect(insertOver("<p>Dear John and</p>", 6, 10)).toBe("Dear {First name} and");
  });

  it("only separates it from a word it would run into", () => {
    expect(insertOver("<p>HiThere</p>", 3, 3)).toBe("Hi {First name} There");
    expect(insertOver("<p>(x)</p>", 2, 3)).toBe("({First name})");
  });
});

describe("useMergeTagStore", () => {
  it("keeps the values object when a rebuild changes nothing (no canvas re-render)", () => {
    const store = useMergeTagStore.getState();
    store.setCatalog(catalogFor(60));
    const first = useMergeTagStore.getState().values;
    store.setCatalog(catalogFor(60));
    expect(useMergeTagStore.getState().values).toBe(first);
    store.setCatalog(catalogFor(61));
    expect(useMergeTagStore.getState().values).not.toBe(first);
  });

  it("clearing the catalog closes the picker and empties the values", () => {
    const store = useMergeTagStore.getState();
    store.setCatalog(catalogFor(60));
    store.setPickerOpen(true);
    store.setCatalog(null);
    expect(useMergeTagStore.getState()).toMatchObject({
      catalog: null,
      values: {},
      pickerOpen: false,
    });
  });
});

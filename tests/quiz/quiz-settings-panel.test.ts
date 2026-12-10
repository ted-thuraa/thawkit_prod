// @vitest-environment jsdom
import "../file-manager/jsdom-polyfills";
import { createElement as h } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/auth", () => ({ auth: {}, getServerSession: vi.fn() }));
vi.mock("@/lib/editor/editor-read-api", () => ({
  collectionsReadApi: { getItems: vi.fn(), getFields: vi.fn(), getAllFields: vi.fn() },
  assetsReadApi: { fetchPage: vi.fn(), getByIds: vi.fn(), getFolders: vi.fn() },
  pagesReadApi: { getLayers: vi.fn() },
}));
vi.mock("@/lib/editor/editor-collection-write-api", () => ({ collectionsWriteApi: {} }));
vi.mock("@/lib/editor/editor-asset-write-api", () => ({ assetsWriteApi: {}, assetFoldersApi: {}, assetsApi: {} }));

import QuizSettingsPanel from "@/app/(main)/campaign/[campaignId]/edit/_components/editorRightPanel/QuizSettings";
import { QUIZ_FETCH_LIMIT } from "@/hooks/use-quiz-layer-data";
import { createQuizPartLayers, getMissingQuizPartKeys } from "@/lib/quiz";
import { useQuizPreviewStore } from "@/stores/editor/useQuizPreviewStore";
import { useCollectionLayerStore } from "@/stores/editor/useCollectionLayerStore";
import { useCollectionsStore } from "@/stores/editor/useCollectionsStore";
import type { Collection, CollectionItemWithValues, Layer } from "@/types/funnel";
import { sampleFields, sampleSchema } from "./helpers";

const QUIZ = "col-quiz";
const BLOG = "col-blog";
const LAYER = "layer-quiz";
const f = sampleSchema().fieldIdByRole;
const OPTIONS = JSON.stringify([
  { id: "opt_aaa", title: "Alpha", score: 1 },
  { id: "opt_bbb", title: "Beta", score: 2 },
]);

const collection = (id: string, name: string): Collection =>
  ({ id, name, uuid: id, order: 0, created_at: "", updated_at: "", deleted_at: null, sorting: null, is_published: false }) as Collection;

function item(id: string, order: number, title: string, valid = true): CollectionItemWithValues {
  return {
    id,
    collection_id: QUIZ,
    manual_order: order,
    created_at: "",
    updated_at: "",
    deleted_at: null,
    is_published: false,
    is_publishable: true,
    content_hash: null,
    values: {
      [f.title!]: title,
      [f.questionType!]: "Single choice",
      ...(valid ? { [f.options!]: OPTIONS } : {}),
    },
  };
}

function seed(items: CollectionItemWithValues[] = []) {
  useCollectionsStore.setState({
    collections: [collection(QUIZ, "Onboarding quiz"), collection(BLOG, "Blog posts")],
    fields: {
      [QUIZ]: sampleFields() as never,
      [BLOG]: [{ id: "t", key: "name", type: "text", data: null }] as never,
    },
  });
  useCollectionLayerStore.setState({
    layerData: { [LAYER]: items },
    layerConfig: {
      [LAYER]: { collectionId: QUIZ, sortBy: undefined, sortOrder: "asc", limit: QUIZ_FETCH_LIMIT, offset: 0, filters: undefined },
    },
    loading: {},
    error: {},
  });
}

const quizLayer = (quiz?: Record<string, unknown>): Layer =>
  ({ id: LAYER, name: "quiz", settings: { other: 1, quiz } }) as unknown as Layer;

beforeEach(() => {
  useQuizPreviewStore.setState({ byLayer: {} });
  seed();
});
afterEach(cleanup);

describe("QuizSettingsPanel", () => {
  it("renders nothing for non-quiz layers and when nothing is selected", () => {
    const { container, rerender } = render(h(QuizSettingsPanel, { layer: null, onLayerUpdate: vi.fn() }));
    expect(container.textContent).toBe("");
    rerender(h(QuizSettingsPanel, { layer: { id: "x", name: "div" } as Layer, onLayerUpdate: vi.fn() }));
    expect(container.textContent).toBe("");
  });

  it("offers only quiz-shaped collections and clears the chosen question on change", async () => {
    const user = userEvent.setup();
    const onLayerUpdate = vi.fn();
    render(h(QuizSettingsPanel, { layer: quizLayer(), onLayerUpdate }));

    await user.click(screen.getByRole("combobox"));
    const options = screen.getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["Onboarding quiz"]);

    await user.click(screen.getByRole("option", { name: "Onboarding quiz" }));
    expect(onLayerUpdate).toHaveBeenCalledWith(LAYER, {
      settings: { other: 1, quiz: { collectionId: QUIZ, itemId: undefined } },
    });
  });

  it("says so when there is no quiz collection at all", () => {
    useCollectionsStore.setState({ collections: [collection(BLOG, "Blog posts")] });
    render(h(QuizSettingsPanel, { layer: quizLayer(), onLayerUpdate: vi.fn() }));
    expect(screen.getByText(/No quiz collections yet/)).toBeTruthy();
  });

  it("summarises the questions and the incomplete ones that are hidden", () => {
    seed([item("a", 1, "First"), item("b", 2, "Second"), item("bad", 3, "Broken", false)]);
    render(h(QuizSettingsPanel, { layer: quizLayer({ collectionId: QUIZ }), onLayerUpdate: vi.fn() }));
    expect(screen.getByText("2 questions · 1 hidden (incomplete)")).toBeTruthy();
  });

  it("switching to Single question pre-selects the first complete question", async () => {
    seed([item("bad", 1, "Broken", false), item("a", 2, "First"), item("b", 3, "Second")]);
    const user = userEvent.setup();
    const onLayerUpdate = vi.fn();
    render(h(QuizSettingsPanel, { layer: quizLayer({ collectionId: QUIZ }), onLayerUpdate }));

    await user.click(screen.getAllByRole("combobox")[1]!);
    await user.click(screen.getByRole("option", { name: "Single question" }));
    expect(onLayerUpdate).toHaveBeenCalledWith(LAYER, {
      settings: { other: 1, quiz: { collectionId: QUIZ, mode: "single", itemId: "a" } },
    });
  });

  it("lists every question in the picker, flagging incomplete ones", async () => {
    seed([item("a", 1, "First"), item("bad", 2, "Broken", false)]);
    const user = userEvent.setup();
    render(h(QuizSettingsPanel, { layer: quizLayer({ collectionId: QUIZ, mode: "single", itemId: "a" }), onLayerUpdate: vi.fn() }));

    await user.click(screen.getAllByRole("combobox")[2]!);
    const listbox = screen.getByRole("listbox");
    expect(within(listbox).getAllByRole("option").map((o) => o.textContent)).toEqual(["First", "Broken (incomplete)"]);
  });

  it("toggles auto-advance in steps mode only", async () => {
    const user = userEvent.setup();
    const onLayerUpdate = vi.fn();
    const { rerender } = render(h(QuizSettingsPanel, { layer: quizLayer({ collectionId: QUIZ }), onLayerUpdate }));

    await user.click(screen.getByRole("checkbox", { name: /Auto-advance/ }));
    expect(onLayerUpdate).toHaveBeenCalledWith(LAYER, {
      settings: { other: 1, quiz: { collectionId: QUIZ, autoAdvance: true } },
    });

    rerender(h(QuizSettingsPanel, { layer: quizLayer({ collectionId: QUIZ, mode: "single" }), onLayerUpdate }));
    expect(screen.queryByRole("checkbox", { name: /Auto-advance/ })).toBeNull();
  });
});

describe("QuizSettingsPanel: labels, preview and style layers", () => {
  it("commits a label on blur, as one settings update", async () => {
    const user = userEvent.setup();
    const onLayerUpdate = vi.fn();
    render(h(QuizSettingsPanel, { layer: quizLayer({ collectionId: QUIZ }), onLayerUpdate }));

    const next = screen.getByLabelText("Next");
    expect((next as HTMLInputElement).placeholder).toBe("Next");
    await user.type(next, "Continue");
    expect(onLayerUpdate).not.toHaveBeenCalled(); // not per keystroke
    await user.tab();
    expect(onLayerUpdate).toHaveBeenCalledTimes(1);
    expect(onLayerUpdate).toHaveBeenCalledWith(LAYER, {
      settings: { other: 1, quiz: { collectionId: QUIZ, labels: { next: "Continue" } } },
    });
  });

  it("clearing a label restores the default and drops the empty labels object", async () => {
    const user = userEvent.setup();
    const onLayerUpdate = vi.fn();
    render(
      h(QuizSettingsPanel, {
        layer: quizLayer({ collectionId: QUIZ, labels: { next: "Continue" } }),
        onLayerUpdate,
      }),
    );
    const next = screen.getByLabelText("Next") as HTMLInputElement;
    expect(next.value).toBe("Continue");
    await user.clear(next);
    await user.tab();
    expect(onLayerUpdate).toHaveBeenCalledWith(LAYER, {
      settings: { other: 1, quiz: { collectionId: QUIZ, labels: undefined } },
    });
  });

  it("keeps the other labels when one changes", async () => {
    const user = userEvent.setup();
    const onLayerUpdate = vi.fn();
    render(
      h(QuizSettingsPanel, {
        layer: quizLayer({ collectionId: QUIZ, labels: { next: "Continue" } }),
        onLayerUpdate,
      }),
    );
    await user.type(screen.getByLabelText("Submit"), "Finish");
    await user.tab();
    expect(onLayerUpdate).toHaveBeenCalledWith(LAYER, {
      settings: { other: 1, quiz: { collectionId: QUIZ, labels: { next: "Continue", submit: "Finish" } } },
    });
  });

  it("offers to add style layers to a quiz created before they existed", async () => {
    const user = userEvent.setup();
    const onLayerUpdate = vi.fn();
    const legacy = quizLayer({ collectionId: QUIZ });
    render(h(QuizSettingsPanel, { layer: legacy, onLayerUpdate }));

    await user.click(screen.getByRole("button", { name: "Add style layers" }));
    expect(onLayerUpdate).toHaveBeenCalledTimes(1);
    const [id, updates] = onLayerUpdate.mock.calls[0]!;
    expect(id).toBe(LAYER);
    expect(getMissingQuizPartKeys({ ...legacy, children: updates.children })).toEqual([]);
  });

  it("does not offer it when every style layer is already there", () => {
    let n = 0;
    const complete = { ...quizLayer({ collectionId: QUIZ }), children: createQuizPartLayers(() => `p-${n++}`) } as Layer;
    render(h(QuizSettingsPanel, { layer: complete, onLayerUpdate: vi.fn() }));
    expect(screen.queryByRole("button", { name: "Add style layers" })).toBeNull();
  });

  it("previews any question from the picker (not saved to the page)", async () => {
    seed([item("a", 1, "First"), item("b", 2, "Second")]);
    const user = userEvent.setup();
    const onLayerUpdate = vi.fn();
    render(h(QuizSettingsPanel, { layer: quizLayer({ collectionId: QUIZ }), onLayerUpdate }));

    await user.click(screen.getAllByRole("combobox")[2]!);
    await user.click(screen.getByRole("option", { name: "2. Second" }));
    expect(useQuizPreviewStore.getState().byLayer[LAYER]).toBe("b");
    expect(onLayerUpdate).not.toHaveBeenCalled();
  });

  it("hides the preview picker when there is only one question", () => {
    seed([item("a", 1, "Only")]);
    render(h(QuizSettingsPanel, { layer: quizLayer({ collectionId: QUIZ }), onLayerUpdate: vi.fn() }));
    expect(screen.queryByText("Preview")).toBeNull();
  });
});

// @vitest-environment jsdom
import "../file-manager/jsdom-polyfills";
import { createElement as h } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The stores transitively import server-action modules that boot auth/env;
// none of that is exercised here (the repo's convention for store-backed tests).
vi.mock("@/lib/auth/auth", () => ({ auth: {}, getServerSession: vi.fn() }));
vi.mock("@/lib/editor/editor-read-api", () => ({
  collectionsReadApi: { getItems: vi.fn(), getFields: vi.fn(), getAllFields: vi.fn() },
  assetsReadApi: { fetchPage: vi.fn(), getByIds: vi.fn(), getFolders: vi.fn() },
  pagesReadApi: { getLayers: vi.fn() },
}));
vi.mock("@/lib/editor/editor-collection-write-api", () => ({ collectionsWriteApi: {} }));
vi.mock("@/lib/editor/editor-asset-write-api", () => ({ assetsWriteApi: {}, assetFoldersApi: {}, assetsApi: {} }));

import { QuizLayerContent } from "@/components/editor/QuizLayerContent";
import { QUIZ_FETCH_LIMIT } from "@/hooks/use-quiz-layer-data";
import { createQuizPartLayers } from "@/lib/quiz";
import { useEditorStore } from "@/stores/editor/useEditorStore";
import { useQuizPreviewStore } from "@/stores/editor/useQuizPreviewStore";
import { useCollectionLayerStore } from "@/stores/editor/useCollectionLayerStore";
import { useCollectionsStore } from "@/stores/editor/useCollectionsStore";
import type { CollectionItemWithValues, Layer } from "@/types/funnel";
import { sampleFields, sampleSchema } from "./helpers";

const COLLECTION = "col-quiz";
const LAYER = "layer-quiz";
const f = sampleSchema().fieldIdByRole;
const OPTIONS = JSON.stringify([
  { id: "opt_aaa", title: "Alpha", score: 1 },
  { id: "opt_bbb", title: "Beta", score: 2 },
]);

function item(id: string, order: number, title: string, valid = true): CollectionItemWithValues {
  return {
    id,
    collection_id: COLLECTION,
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

const layer = (quiz?: Layer["settings"] extends infer S ? NonNullable<S>["quiz"] : never): Layer =>
  ({ id: LAYER, name: "quiz", settings: { quiz } }) as unknown as Layer;

/** Seeds the stores so `fetchLayerData` sees its config as already fetched and
 *  never touches the network. */
function seed(items: CollectionItemWithValues[]) {
  useCollectionsStore.setState({ fields: { [COLLECTION]: sampleFields() as never } });
  useCollectionLayerStore.setState({
    layerData: { [LAYER]: items },
    layerConfig: {
      [LAYER]: {
        collectionId: COLLECTION,
        sortBy: undefined,
        sortOrder: "asc",
        limit: QUIZ_FETCH_LIMIT,
        offset: 0,
        filters: undefined,
      },
    },
    loading: {},
    error: {},
  });
}

beforeEach(() => {
  useEditorStore.setState({ selectedLayerId: null, activeUIState: "neutral" });
  useQuizPreviewStore.setState({ byLayer: {} });
  useCollectionsStore.setState({ fields: {} });
  useCollectionLayerStore.setState({ layerData: {}, layerConfig: {}, loading: {}, error: {} });
});
afterEach(cleanup);

describe("QuizLayerContent", () => {
  it("asks the user to pick a collection when none is set", () => {
    render(h(QuizLayerContent, { layer: layer(), preview: true }));
    expect(screen.getByText(/Choose a quiz collection/)).toBeTruthy();
  });

  it("renders the collection's questions as steps, in order", () => {
    seed([item("b", 2, "Second question"), item("a", 1, "First question")]);
    render(h(QuizLayerContent, { layer: layer({ collectionId: COLLECTION }), preview: true }));
    expect(screen.getByText("Question 1 of 2")).toBeTruthy();
    const titles = screen.getAllByText(/question$/).map((n) => n.textContent);
    expect(titles).toEqual(["First question", "Second question"]);
  });

  it("single mode renders just the chosen question with no progress", () => {
    seed([item("a", 1, "First question"), item("b", 2, "Second question")]);
    render(
      h(QuizLayerContent, {
        layer: layer({ collectionId: COLLECTION, mode: "single", itemId: "b" }),
        preview: true,
      }),
    );
    expect(screen.queryByText("Second question")).toBeTruthy();
    expect(screen.queryByText("First question")).toBeNull();
    expect(screen.queryByText(/Question 1 of/)).toBeNull();
  });

  it("explains a single-mode layer with no question chosen", () => {
    seed([item("a", 1, "First question")]);
    render(h(QuizLayerContent, { layer: layer({ collectionId: COLLECTION, mode: "single" }), preview: true }));
    expect(screen.getByText("Choose which question to show.")).toBeTruthy();
  });

  it("notes hidden incomplete questions in the editor only", () => {
    seed([item("a", 1, "Good question"), item("bad", 2, "Broken question", false)]);
    const { unmount } = render(h(QuizLayerContent, { layer: layer({ collectionId: COLLECTION }), preview: true }));
    expect(screen.getByText(/1 question is hidden/)).toBeTruthy();
    expect(screen.queryByText("Broken question")).toBeNull();
    unmount();
    render(h(QuizLayerContent, { layer: layer({ collectionId: COLLECTION }), preview: false }));
    expect(screen.queryByText(/hidden/)).toBeNull();
  });

  it("shows the load error instead of questions", () => {
    seed([]);
    useCollectionLayerStore.setState({ error: { [LAYER]: "boom" } });
    render(h(QuizLayerContent, { layer: layer({ collectionId: COLLECTION }), preview: true }));
    expect(screen.getByText(/Couldn.t load the quiz questions/)).toBeTruthy();
  });
});

// ─── Style parts ─────────────────────────────────────────────────────────────

function textItem(id: string, order: number, title: string): CollectionItemWithValues {
  return { ...item(id, order, title), values: { [f.title!]: title, [f.questionType!]: "Text" } };
}
const flat = (layers: Layer[]): Layer[] => layers.flatMap((l) => [l, ...flat(l.children ?? [])]);

let n = 0;
function partsLayer(quiz: Record<string, unknown>, customise?: (byKey: (k: string) => Layer) => void): Layer {
  const children = createQuizPartLayers(() => `part-${n++}`);
  const byKey = (k: string) => flat(children).find((l) => l.key === `quiz.${k}`)!;
  customise?.(byKey);
  return { ...layer(quiz as never), children } as Layer;
}

describe("QuizLayerContent: style parts", () => {
  it("styles the questions from the layer's part layers", () => {
    seed([item("a", 1, "First question")]);
    let titleId = "";
    const l = partsLayer({ collectionId: COLLECTION }, (byKey) => {
      byKey("title").classes = ["text-5xl", "from-the-layer"];
      titleId = byKey("title").id;
    });
    const { container } = render(h(QuizLayerContent, { layer: l, preview: false }));
    const title = container.querySelector(`[data-layer-id="${titleId}"]`);
    expect(title?.className).toContain("from-the-layer");
    expect(title?.textContent).toBe("First question");
  });

  it("uses the layer's own button and progress text", () => {
    seed([item("a", 1, "First question"), item("b", 2, "Second question")]);
    const l = partsLayer({ collectionId: COLLECTION, labels: { next: "Continue", progress: "{current} of {total}" } });
    render(h(QuizLayerContent, { layer: l, preview: false }));
    expect(screen.getByText("1 of 2")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continue" })).toBeTruthy();
  });

  it("selects the part's layer when it is clicked in the canvas", async () => {
    seed([item("a", 1, "First question")]);
    const onLayerClick = vi.fn();
    let titleId = "";
    const l = partsLayer({ collectionId: COLLECTION }, (byKey) => (titleId = byKey("title").id));
    const { container } = render(h(QuizLayerContent, { layer: l, preview: true, onLayerClick }));
    await userEvent.setup().click(container.querySelector(`[data-layer-id="${titleId}"]`)!);
    expect(onLayerClick).toHaveBeenCalledWith(titleId, expect.anything());
  });

  it("is not selectable (and answers normally) outside the editor", async () => {
    seed([item("a", 1, "First question")]);
    const onLayerClick = vi.fn();
    let titleId = "";
    const l = partsLayer({ collectionId: COLLECTION }, (byKey) => (titleId = byKey("title").id));
    const { container } = render(h(QuizLayerContent, { layer: l, preview: false, onLayerClick }));
    await userEvent.setup().click(container.querySelector(`[data-layer-id="${titleId}"]`)!);
    expect(onLayerClick).not.toHaveBeenCalled();
  });

  it("jumps the preview to a question where the selected part is visible", () => {
    seed([item("a", 1, "Choice question"), textItem("b", 2, "Text question")]);
    let inputId = "";
    const l = partsLayer({ collectionId: COLLECTION }, (byKey) => (inputId = byKey("input").id));
    render(h(QuizLayerContent, { layer: l, preview: true, onLayerClick: vi.fn() }));
    expect(screen.getByText("Question 1 of 2")).toBeTruthy();

    act(() => useEditorStore.setState({ selectedLayerId: inputId }));
    expect(screen.getByText("Question 2 of 2")).toBeTruthy();
    expect(useQuizPreviewStore.getState().byLayer[LAYER]).toBe("b");
  });

  it("does not fight a manual preview choice while the same part stays selected", () => {
    seed([item("a", 1, "Choice question"), textItem("b", 2, "Text question")]);
    let titleId = "";
    const l = partsLayer({ collectionId: COLLECTION }, (byKey) => (titleId = byKey("title").id));
    render(h(QuizLayerContent, { layer: l, preview: true, onLayerClick: vi.fn() }));
    act(() => useEditorStore.setState({ selectedLayerId: titleId })); // title is on every question
    act(() => useQuizPreviewStore.getState().setPreview(LAYER, "b"));
    expect(screen.getByText("Question 2 of 2")).toBeTruthy();
  });

  it("previews the Current state on answers when an answer part is selected with that state", () => {
    seed([item("a", 1, "First question")]);
    let answerId = "";
    const l = partsLayer({ collectionId: COLLECTION }, (byKey) => (answerId = byKey("answer").id));
    const { container } = render(h(QuizLayerContent, { layer: l, preview: true, onLayerClick: vi.fn() }));
    const cards = () => [...container.querySelectorAll(`[data-layer-id="${answerId}"]`)];
    expect(cards().some((c) => c.hasAttribute("aria-current"))).toBe(false);

    act(() => useEditorStore.setState({ selectedLayerId: answerId, activeUIState: "current" }));
    expect(cards().length).toBeGreaterThan(0);
    expect(cards().every((c) => c.getAttribute("aria-current") === "true")).toBe(true);
  });
});

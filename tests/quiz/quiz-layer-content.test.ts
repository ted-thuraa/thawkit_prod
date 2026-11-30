// @vitest-environment jsdom
import "../file-manager/jsdom-polyfills";
import { createElement as h } from "react";
import { cleanup, render, screen } from "@testing-library/react";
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

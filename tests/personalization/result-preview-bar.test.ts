// @vitest-environment jsdom
/**
 * The REAL "viewing as" bar and score simulator over the REAL preview and
 * score-tiers stores. Only the funnel scoring model is stubbed (it loads
 * CMS data), plus the auth module the editor stores reach at import.
 */
import "../file-manager/jsdom-polyfills";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FunnelScoringModelState } from "@/hooks/use-funnel-scoring-model";

vi.mock("@/lib/auth/auth", () => ({ auth: {}, getServerSession: vi.fn() }));

const model = vi.hoisted(() => ({
  current: null as FunnelScoringModelState | null,
}));
vi.mock("@/hooks/use-funnel-scoring-model", () => ({
  useFunnelScoringModel: () => model.current,
}));

import { ResultPreviewBar } from "@/app/(main)/campaign/[campaignId]/edit/_components/result/ResultPreviewBar";
import { useResultPreviewStore } from "@/stores/editor/useResultPreviewStore";
import { useScoreTiersStore } from "@/stores/editor/useScoreTiersStore";
import { CAT_A, CAT_B, TIERS } from "./fixtures";

function modelWith(
  categories: FunnelScoringModelState["categories"],
): FunnelScoringModelState {
  return {
    questions: [],
    categories,
    maxPoints: { overall: 0, categories: {} },
    collectionIds: [],
    missingCollectionIds: [],
    status: "ready",
  };
}

const toolbar = () => screen.getByRole("toolbar", { name: "Result page preview" });
const chip = (name: string) => within(toolbar()).getByRole("button", { name });
const panel = () => screen.getByRole("region", { name: "Score simulator" });
const sliders = () => within(panel()).getAllByRole("slider");
const sliderTexts = () => sliders().map((s) => s.getAttribute("aria-valuetext"));
const openSimulator = () =>
  fireEvent.click(screen.getByRole("button", { name: "Show score simulator" }));
/** Radix sliders move by keyboard (End = maximum, Home = minimum). */
function press(slider: HTMLElement, key: string) {
  act(() => {
    slider.focus();
  });
  fireEvent.keyDown(slider, { key });
}

beforeEach(() => {
  useResultPreviewStore.getState().reset();
  useScoreTiersStore.getState().hydrateFromBootstrap(TIERS);
  model.current = modelWith([
    { id: CAT_A, name: "About you", excluded: false },
    { id: CAT_B, name: "Your goals", excluded: false },
    { id: "excluded", name: "Industry", excluded: true },
  ]);
});

afterEach(cleanup);

describe("ResultPreviewBar", () => {
  it("starts on the first tier", () => {
    render(h(ResultPreviewBar, { pageId: "result" }));
    expect(chip("Low").getAttribute("aria-pressed")).toBe("true");
    expect(chip("Medium").getAttribute("aria-pressed")).toBe("false");
    expect(toolbar().textContent).toContain("20%");
  });

  it("a tier chip sets the preset score, links the categories, and becomes the selected chip", () => {
    render(h(ResultPreviewBar, { pageId: "result" }));
    fireEvent.click(chip("High"));
    expect(toolbar().textContent).toContain("90%");
    expect(chip("High").getAttribute("aria-pressed")).toBe("true");
    // Two categories spread ±30 around 90: 120 → 100, so the other rises to 80.
    expect(useResultPreviewStore.getState().categories).toEqual({ [CAT_A]: 100, [CAT_B]: 80 });
  });

  it("the simulator lists the overall score and the scored categories, linked", () => {
    render(h(ResultPreviewBar, { pageId: "result" }));
    openSimulator();
    // Low: 20% overall; categories 50 and −10 → 40 and 0 (mean 20).
    expect(sliderTexts()).toEqual(["20%, Low", "40%, Medium", "0%, Low"]);
    expect(within(panel()).queryByText("Industry")).toBeNull(); // excluded
    expect(within(panel()).queryByRole("button", { name: "Relink to overall" })).toBeNull();
    expect(screen.getByRole("button", { name: "Hide score simulator" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("dragging the overall score carries the categories", () => {
    render(h(ResultPreviewBar, { pageId: "result" }));
    openSimulator();
    press(sliders()[0], "End");
    expect(sliderTexts()).toEqual(["100%, High", "100%, High", "100%, High"]);
    expect(chip("High").getAttribute("aria-pressed")).toBe("true");
  });

  it("dragging a category moves only it, sets the overall to the mean, and offers a relink", () => {
    render(h(ResultPreviewBar, { pageId: "result" }));
    openSimulator();
    press(sliders()[1], "End"); // About you → 100; Your goals stays 0 → mean 50

    expect(sliderTexts()).toEqual(["50%, Medium", "100%, High", "0%, Low"]);
    expect(chip("Medium").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(within(panel()).getByRole("button", { name: "Relink to overall" }));
    // Back to following 50%: 80 and 20.
    expect(sliderTexts()).toEqual(["50%, Medium", "80%, High", "20%, Low"]);
    expect(within(panel()).queryByRole("button", { name: "Relink to overall" })).toBeNull();
  });

  it("renders nothing without tiers", () => {
    useScoreTiersStore.getState().reset();
    const { container } = render(h(ResultPreviewBar, { pageId: "result" }));
    expect(container.firstChild).toBeNull();
  });
});

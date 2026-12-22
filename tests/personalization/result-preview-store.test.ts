import { beforeEach, describe, expect, it, vi } from "vitest";

// The editor stores reach the server actions' auth module, which validates
// env vars at import (same stub as the other store tests).
vi.mock("@/lib/auth/auth", () => ({ auth: {}, getServerSession: vi.fn() }));

import {
  selectPersonalizationContext,
  selectPreviewTier,
  useResultPreviewStore,
} from "@/stores/editor/useResultPreviewStore";
import { useCanvasTextEditorStore } from "@/stores/editor/useCanvasTextEditorStore";
import { HIGH, LOW, MEDIUM, TIERS } from "./fixtures";

const store = () => useResultPreviewStore.getState();
const [LOW_TIER, MEDIUM_TIER] = TIERS;

// The reference funnel's categories, in order.
const ABOUT = "about-you";
const CHALLENGES = "challenges";
const GOALS = "goals";
const PERSONALISATION = "personalisation";
const IDS = [ABOUT, CHALLENGES, GOALS, PERSONALISATION];

const values = () => IDS.map((id) => store().categories[id]);

beforeEach(() => {
  store().reset();
  store().syncCategories(IDS);
  useCanvasTextEditorStore.setState({ isEditing: false, onFinishCallback: null });
});

describe("useResultPreviewStore", () => {
  it("a tier chip sets the preset and links the categories (spec: Low → 20 · 47, 6, 27, 0)", () => {
    store().applyTierPreset(LOW_TIER);
    expect(store()).toMatchObject({ overall: 20, linked: true, initialized: true });
    expect(values()).toEqual([47, 6, 27, 0]);
    expect(selectPreviewTier(store(), TIERS)?.id).toBe(LOW);
  });

  it("case 1: dragging the overall score carries the categories", () => {
    store().applyTierPreset(LOW_TIER);
    store().setOverallScore(50);
    expect(values()).toEqual([80, 40, 60, 20]);
    store().setOverallScore(80);
    expect(values()).toEqual([100, 73, 93, 54]);
    expect(selectPreviewTier(store(), TIERS)?.id).toBe(HIGH);
  });

  it("case 2: dragging a category moves only it; the overall is the mean; unlinks", () => {
    store().setOverallScore(0);
    store().setCategoryScore(ABOUT, 10);
    expect(values()).toEqual([10, 0, 0, 0]);
    expect(store().overall).toBe(3);
    expect(store().linked).toBe(false);

    store().setCategoryScore(ABOUT, 70);
    expect(store().overall).toBe(18);
  });

  it("case 3: mixed categories → 63% Medium", () => {
    store().setOverallScore(0);
    store().setCategoryScore(ABOUT, 25);
    store().setCategoryScore(CHALLENGES, 50);
    store().setCategoryScore(GOALS, 75);
    store().setCategoryScore(PERSONALISATION, 100);
    expect(store().overall).toBe(63);
    expect(selectPreviewTier(store(), TIERS)?.id).toBe(MEDIUM);
  });

  it("relinks on demand, from a chip, or by dragging the overall score", () => {
    store().setOverallScore(0);
    store().setCategoryScore(ABOUT, 100); // overall 25, unlinked
    store().relinkCategories();
    expect(store()).toMatchObject({ overall: 25, linked: true });
    // 55, 15, 35, −5 → clamped to 0, the 5 extra taken evenly from the rest.
    expect(values()).toEqual([54, 13, 33, 0]);

    store().setCategoryScore(GOALS, 0);
    store().applyTierPreset(MEDIUM_TIER);
    expect(store()).toMatchObject({ overall: 60, linked: true });
    expect(values()).toEqual([90, 50, 70, 30]);

    store().setCategoryScore(GOALS, 0); // 90, 50, 0, 30 → 42.5 → 43, unlinked
    expect(store()).toMatchObject({ overall: 43, linked: false });
    store().setOverallScore(43); // setting the overall score relinks, even to its current value
    expect(store().linked).toBe(true);
    expect(values()).toEqual([73, 33, 53, 13]);
  });

  it("follows the category list: linked recomputes the spread; unlinked keeps values", () => {
    store().applyTierPreset(MEDIUM_TIER);
    store().syncCategories([ABOUT, CHALLENGES]);
    expect(store().categories).toEqual({ [ABOUT]: 90, [CHALLENGES]: 30 });

    store().setCategoryScore(ABOUT, 100); // unlinked, overall (100 + 30) / 2 = 65
    store().syncCategories([ABOUT, CHALLENGES, GOALS]);
    expect(store().categories).toEqual({ [ABOUT]: 100, [CHALLENGES]: 30, [GOALS]: 65 });
    expect(store().overall).toBe(65);

    const before = store().categories;
    store().syncCategories([ABOUT, CHALLENGES, GOALS]);
    expect(store().categories).toBe(before); // same list: untouched
  });

  it("ignores unknown categories and no-op moves", () => {
    store().applyTierPreset(LOW_TIER);
    const before = store();
    store().setCategoryScore("unknown", 50);
    store().setCategoryScore(ABOUT, 47);
    expect(store()).toBe(before);
  });

  it("closes an open inline text edit before the preview changes", () => {
    const finish = vi.fn();
    useCanvasTextEditorStore.setState({ isEditing: true, onFinishCallback: finish });
    store().applyTierPreset(LOW_TIER);
    expect(finish).toHaveBeenCalledTimes(1);

    useCanvasTextEditorStore.setState({ isEditing: false });
    store().setOverallScore(50);
    expect(finish).toHaveBeenCalledTimes(1);
  });

  it("previews a tier for a section's score (a Personalize row's Edit), ending any peek", () => {
    store().applyTierPreset(LOW_TIER);
    store().setPeek({ sectionId: "s", version: LOW });

    // Overall: like the chip.
    store().previewScoreTier({ kind: "overall" }, MEDIUM_TIER);
    expect(store()).toMatchObject({ overall: 60, linked: true, peek: null });
    expect(values()).toEqual([90, 50, 70, 30]);

    // A category: only it moves, to the tier's preset.
    store().setPeek({ sectionId: "s", version: LOW });
    store().previewScoreTier({ kind: "category", categoryId: GOALS }, LOW_TIER);
    expect(values()).toEqual([90, 50, 20, 30]);
    expect(store()).toMatchObject({ overall: 48, linked: false, peek: null });
  });

  it("builds the resolver context from the preview", () => {
    store().applyTierPreset(LOW_TIER);
    store().setPeek({ sectionId: "s", version: LOW });
    expect(selectPersonalizationContext(store(), TIERS)).toEqual({
      scores: {
        overall: 20,
        categories: { [ABOUT]: 47, [CHALLENGES]: 6, [GOALS]: 27, [PERSONALISATION]: 0 },
      },
      tiers: TIERS,
      peek: { sectionId: "s", version: LOW },
    });
  });

  it("resets to the initial state", () => {
    store().applyTierPreset(LOW_TIER);
    store().setSimulatorOpen(true);
    store().reset();
    expect(store()).toMatchObject({
      overall: 0,
      categoryIds: [],
      categories: {},
      linked: true,
      initialized: false,
      simulatorOpen: false,
      peek: null,
    });
  });
});

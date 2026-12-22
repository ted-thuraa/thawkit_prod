// @vitest-environment jsdom
/**
 * Phase F warnings, on the REAL stores:
 *  - Settings → Score tiers says which result-page sections use a tier being
 *    removed, before it's saved;
 *  - the Layers badge turns into a warning for a section whose rule is
 *    broken (a removed category or tier).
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

import ScoreTiersSettings from "@/app/(main)/campaign/[campaignId]/edit/_components/Settings/ScoreTiersSettings";
import { LayersPersonalizationBadge } from "@/app/(main)/campaign/[campaignId]/edit/_components/result/LayersPersonalizationBadge";
import { TooltipProvider } from "@/components/ui/tooltip";
import { usePagesStore } from "@/stores/editor/usePagesStore";
import { useScoreTiersStore } from "@/stores/editor/useScoreTiersStore";
import type { SectionPersonalization } from "@/types/funnel";
import { CAT_A, HIGH, LOW, MEDIUM, TIERS, heading, page, section } from "./fixtures";

function seedResultPage(personalization: SectionPersonalization) {
  usePagesStore.getState().hydrateFromBootstrap(
    [{ id: "result", name: "Results", pageType: "result_page", order: 1 } as never],
    [{ page_id: "result", layers: page(section("s1", [heading("h1", "Hi")], personalization)) } as never],
  );
}

beforeEach(() => {
  useScoreTiersStore.getState().hydrateFromBootstrap(TIERS);
});
afterEach(() => {
  cleanup();
});

describe("Settings → Score tiers: removing a tier result pages use", () => {
  it("warns which sections use it, and nothing for unused tiers", () => {
    seedResultPage({
      visibility: { mode: "tiers", score: { kind: "overall" }, tierIds: [MEDIUM] },
      versions: { basedOn: { kind: "overall" }, byTier: { [MEDIUM]: { blocks: {} } } },
    });
    render(h(TooltipProvider, null, h(ScoreTiersSettings)));
    expect(screen.queryByText(/Result pages use the tier/)).toBeNull();

    // High isn't used: no warning.
    fireEvent.click(screen.getByRole("button", { name: "Remove High" }));
    expect(screen.queryByText(/Result pages use the tier/)).toBeNull();

    act(() => useScoreTiersStore.getState().discardDraft());
    fireEvent.click(screen.getByRole("button", { name: "Remove Medium" }));
    expect(screen.getByText("Result pages use the tier you're removing")).toBeTruthy();
    // Its rule and its versions are one section.
    expect(screen.getByText(/Medium: 1 section on Results/)).toBeTruthy();

    // Discarding the draft clears it.
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(screen.queryByText(/Result pages use the tier/)).toBeNull();
  });
});

describe("Layers badge: broken rules", () => {
  const categories = [{ id: CAT_A, name: "Marketing", excluded: false }];

  it("a healthy rule shows the ◇ with its description", () => {
    render(
      h(LayersPersonalizationBadge, {
        personalization: {
          visibility: { mode: "tiers", score: { kind: "category", categoryId: CAT_A }, tierIds: [LOW, HIGH] },
        },
        categories,
      }),
    );
    const badge = screen.getByRole("img");
    expect(badge.getAttribute("aria-label")).not.toMatch(/Needs attention/);
  });

  it("a rule on a removed category or tier says it needs attention", () => {
    render(
      h(LayersPersonalizationBadge, {
        personalization: {
          visibility: { mode: "tiers", score: { kind: "category", categoryId: "gone" }, tierIds: [LOW, "tier_removed"] },
        },
        categories,
      }),
    );
    const label = screen.getByRole("img").getAttribute("aria-label");
    expect(label).toMatch(/Needs attention: Its rule's score can't be calculated/);
    expect(label).toMatch(/includes 1 removed tier/);
  });

  it("waits for categories to load before calling a category rule broken", () => {
    render(
      h(LayersPersonalizationBadge, {
        personalization: {
          visibility: { mode: "tiers", score: { kind: "category", categoryId: "loading" }, tierIds: [LOW] },
        },
        categories: [],
        categoriesLoaded: false,
      }),
    );
    expect(screen.getByRole("img").getAttribute("aria-label")).not.toMatch(/Needs attention/);
  });
});

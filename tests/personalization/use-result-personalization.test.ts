// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/auth", () => ({ auth: {}, getServerSession: vi.fn() }));

import { useResultPersonalization } from "@/hooks/use-result-personalization";
import { useResultPreviewStore } from "@/stores/editor/useResultPreviewStore";
import { useScoreTiersStore } from "@/stores/editor/useScoreTiersStore";
import { HIGH, LOW, TIERS, find, heading, page, section, text } from "./fixtures";

const layers = page(
  section("versioned", [heading("h", "Default")], {
    versions: {
      basedOn: { kind: "overall" },
      byTier: { [LOW]: { blocks: { h: { text: text("Low") } } } },
    },
  }),
  section("high-only", [heading("x", "For High")], {
    visibility: { mode: "tiers", score: { kind: "overall" }, tierIds: [HIGH] },
  }),
);

beforeEach(() => {
  useScoreTiersStore.getState().hydrateFromBootstrap(TIERS);
  useResultPreviewStore.getState().reset();
  useResultPreviewStore.getState().applyTierPreset(TIERS[0]);
});

describe("useResultPersonalization", () => {
  it("passes layers through untouched when disabled", () => {
    const { result } = renderHook(() => useResultPersonalization(layers, false));
    expect(result.current.layers).toBe(layers);
    expect(result.current.hiddenSectionIds.size).toBe(0);
  });

  it("applies the previewed tier and reports hidden sections", () => {
    const { result } = renderHook(() => useResultPersonalization(layers, true));
    expect(find(result.current.layers, "h")!.variables!.text).toEqual(text("Low"));
    expect([...result.current.hiddenSectionIds]).toEqual(["high-only"]);
  });

  it("keeps its output while score changes don't change any section", () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders++;
      return useResultPersonalization(layers, true);
    });
    const before = result.current;
    const rendersBefore = renders;

    act(() => useResultPreviewStore.getState().setOverallScore(35)); // still Low
    expect(result.current).toBe(before);
    expect(renders).toBe(rendersBefore); // not even re-rendered

    act(() => useResultPreviewStore.getState().setOverallScore(85)); // High
    expect(result.current).not.toBe(before);
    expect(find(result.current.layers, "h")!.variables!.text).toEqual(text("Default"));
    expect(result.current.hiddenSectionIds.size).toBe(0);
  });
});

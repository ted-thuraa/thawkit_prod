// Where the slash menu goes relative to the typed "/" (container coordinates).

import { describe, expect, it } from "vitest";
import {
  MENU_GAP,
  MENU_MIN_HEIGHT,
  placeMenu,
  TOOLBAR_EDGE,
} from "@/lib/text-selection-anchor";

const bounds = { width: 800, height: 600 };
const menu = { width: 240, height: 200 };
const anchorAt = (top: number, left = 100, height = 20) => ({
  top,
  left,
  width: 30,
  height,
});

describe("placeMenu", () => {
  it("opens below the anchor, left-aligned to it, when it fits", () => {
    expect(placeMenu(anchorAt(100), menu, bounds)).toEqual({
      top: 100 + 20 + MENU_GAP,
      left: 100,
      maxHeight: 200,
      placement: "below",
    });
  });

  it("flips above when it only fits above", () => {
    const placement = placeMenu(anchorAt(500), menu, bounds)!;
    expect(placement.placement).toBe("above");
    expect(placement.maxHeight).toBe(200);
    expect(placement.top).toBe(500 - MENU_GAP - 200);
  });

  it("fits nowhere: takes the roomier side and scrolls", () => {
    const placement = placeMenu(
      anchorAt(120),
      { width: 240, height: 280 },
      { width: 800, height: 300 },
    )!;
    const spaceBelow = 300 - TOOLBAR_EDGE - (140 + MENU_GAP);
    expect(placement.placement).toBe("below");
    expect(placement.maxHeight).toBe(spaceBelow);
    expect(placement.top).toBe(140 + MENU_GAP);
  });

  it("fits nowhere and above is roomier: goes above", () => {
    const placement = placeMenu(
      anchorAt(220),
      { width: 240, height: 280 },
      { width: 800, height: 300 },
    )!;
    expect(placement.placement).toBe("above");
    expect(placement.maxHeight).toBe(220 - MENU_GAP - TOOLBAR_EDGE);
    expect(placement.top).toBe(TOOLBAR_EDGE);
  });

  it("is never squeezed below the minimum height, and stays on canvas", () => {
    const tiny = { width: 800, height: 120 };
    const placement = placeMenu(anchorAt(50), { width: 240, height: 280 }, tiny)!;
    expect(placement.maxHeight).toBe(MENU_MIN_HEIGHT);
    expect(placement.top).toBeGreaterThanOrEqual(TOOLBAR_EDGE);
    expect(placement.top + placement.maxHeight).toBeLessThanOrEqual(
      tiny.height - TOOLBAR_EDGE,
    );
  });

  it("a short menu's minimum is its own height", () => {
    const placement = placeMenu(
      anchorAt(50),
      { width: 240, height: 40 },
      { width: 800, height: 120 },
    )!;
    expect(placement.maxHeight).toBe(40);
  });

  it("clamps horizontally inside the canvas", () => {
    expect(placeMenu(anchorAt(100, 700), menu, bounds)!.left).toBe(
      800 - 240 - TOOLBAR_EDGE,
    );
    expect(placeMenu(anchorAt(100, -20), menu, bounds)!.left).toBe(
      TOOLBAR_EDGE,
    );
  });

  it("hides (null) when the anchor is scrolled out of view", () => {
    expect(placeMenu(anchorAt(-50), menu, bounds)).toBeNull();
    expect(placeMenu(anchorAt(650), menu, bounds)).toBeNull();
    expect(placeMenu(anchorAt(100, 900), menu, bounds)).toBeNull();
  });
});

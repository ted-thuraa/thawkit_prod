// path: src/app/(main)/campaign/[campaignId]/edit/_components/result/ResultPreviewBar.tsx
"use client";

import React, { useEffect, useId, useMemo } from "react";
import { SlidersHorizontal } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatScoreTierRange } from "@/lib/scoring/score-tiers";
import type { ScoreTier } from "@/lib/scoring/score-tier-defaults";
import { useFunnelScoringModel } from "@/hooks/use-funnel-scoring-model";
import {
  selectPreviewTier,
  useResultPreviewStore,
} from "@/stores/editor/useResultPreviewStore";
import { useScoreTiersStore } from "@/stores/editor/useScoreTiersStore";
import { ScoreSimulatorPanel } from "./ScoreSimulatorPanel";
import { readableTextColor } from "./tier-style";

/**
 * The "viewing as" bar (spec §1–2), shown on result pages only. It floats
 * above the editor toolbar, outside the scrolling canvas, so it stays put.
 *
 *   VIEWING AS  [● Low] [● Medium] [● High]  60%  [⫶]
 *
 * A chip sets every score to that tier's preset; the selected chip is the
 * tier the overall score falls into (announced to screen readers when it
 * changes). The sliders button opens the score simulator above the bar.
 */

interface ResultPreviewBarProps {
  /** The result page being edited (a peek never outlives its page). */
  pageId: string;
}

export function ResultPreviewBar({ pageId }: ResultPreviewBarProps) {
  const panelId = useId();
  const tiers = useScoreTiersStore((state) => state.tiers);
  const model = useFunnelScoringModel();

  const overall = useResultPreviewStore((state) => state.overall);
  const initialized = useResultPreviewStore((state) => state.initialized);
  const simulatorOpen = useResultPreviewStore((state) => state.simulatorOpen);
  const applyTierPreset = useResultPreviewStore((state) => state.applyTierPreset);
  const setSimulatorOpen = useResultPreviewStore((state) => state.setSimulatorOpen);

  const scoredCategories = useMemo(
    () => model.categories.filter((category) => !category.excluded),
    [model.categories],
  );
  const categoryIds = useMemo(
    () => scoredCategories.map((category) => category.id),
    [scoredCategories],
  );

  // Keep the simulator's categories in step with the funnel's (they load
  // after the bar mounts, and the CMS can change them). Declared before the
  // session start below so a first preset already sees them.
  useEffect(() => {
    useResultPreviewStore.getState().syncCategories(categoryIds);
  }, [categoryIds]);

  // Each session starts on the first tier.
  useEffect(() => {
    if (!initialized && tiers.length > 0) {
      useResultPreviewStore.getState().applyTierPreset(tiers[0]);
    }
  }, [initialized, tiers]);

  // A peek points at one page's section.
  useEffect(() => {
    useResultPreviewStore.getState().setPeek(null);
  }, [pageId]);

  if (tiers.length === 0) return null;

  const selectedTier = selectPreviewTier({ overall }, tiers);
  const selectedTierId = selectedTier?.id ?? null;

  return (
    <div className="flex w-max max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border bg-background shadow-lg">
      {simulatorOpen && (
        <ScoreSimulatorPanel
          id={panelId}
          tiers={tiers}
          categories={scoredCategories}
          status={model.status}
        />
      )}

      <div
        role="toolbar"
        aria-label="Result page preview"
        className="flex items-center gap-2 p-1.5 pl-3"
      >
        <span className="shrink-0 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
          Viewing as
        </span>

        <div
          role="group"
          aria-label="Score tier"
          className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
        >
          {tiers.map((tier) => (
            <TierChip
              key={tier.id}
              tier={tier}
              selected={tier.id === selectedTierId}
              onSelect={() => applyTierPreset(tier)}
            />
          ))}
        </div>

        <span className="w-10 shrink-0 text-right text-sm font-semibold tabular-nums">
          <span className="sr-only">Overall score </span>
          {overall}%
        </span>
        {/* Announced when the previewed tier changes (e.g. a category drag
            tips the overall score into another tier), not on every tick. */}
        <span className="sr-only" aria-live="polite">
          {selectedTier ? `Viewing as ${selectedTier.label}` : ""}
        </span>

        <button
          type="button"
          aria-label={simulatorOpen ? "Hide score simulator" : "Show score simulator"}
          aria-expanded={simulatorOpen}
          aria-controls={simulatorOpen ? panelId : undefined}
          onClick={() => setSimulatorOpen(!simulatorOpen)}
          className={cn(
            "inline-flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            simulatorOpen
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <SlidersHorizontal className="size-4" />
        </button>
      </div>
    </div>
  );
}

interface TierChipProps {
  tier: ScoreTier;
  selected: boolean;
  onSelect: () => void;
}

function TierChip({ tier, selected, onSelect }: TierChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      title={`${tier.label} · ${formatScoreTierRange(tier)}`}
      onClick={onSelect}
      className={cn(
        "inline-flex h-7 max-w-40 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        !selected && "text-foreground hover:bg-muted",
      )}
      style={
        selected
          ? {
              backgroundColor: tier.color,
              borderColor: tier.color,
              color: readableTextColor(tier.color),
            }
          : undefined
      }
    >
      <span
        aria-hidden
        className="size-2 shrink-0 rounded-full"
        style={{ backgroundColor: selected ? "currentColor" : tier.color }}
      />
      <span className="truncate">{tier.label}</span>
    </button>
  );
}

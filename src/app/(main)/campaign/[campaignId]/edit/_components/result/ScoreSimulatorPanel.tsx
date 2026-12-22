// path: src/app/(main)/campaign/[campaignId]/edit/_components/result/ScoreSimulatorPanel.tsx
"use client";

import React, { useId } from "react";
import { Slider as SliderPrimitive } from "radix-ui";

import { cn } from "@/lib/utils";
import type { ScoringCategory } from "@/lib/scoring/compute-scores";
import { resolveScoreTier } from "@/lib/scoring/score-tiers";
import type { ScoreTier } from "@/lib/scoring/score-tier-defaults";
import type { FunnelScoringModelStatus } from "@/hooks/use-funnel-scoring-model";
import { useResultPreviewStore } from "@/stores/editor/useResultPreviewStore";

/**
 * The score simulator (spec §2): one slider for the overall score and one
 * per scored category, each colored by the tier its own value falls in.
 *
 *  - Dragging the overall score carries the categories along (linked).
 *  - Dragging a category moves only that category; the overall score becomes
 *    the categories' mean, which may switch the selected tier chip. The
 *    categories are then unlinked until "Relink to overall".
 */

interface ScoreSimulatorPanelProps {
  id: string;
  tiers: readonly ScoreTier[];
  /** Scored (non-excluded) categories, in order. */
  categories: readonly ScoringCategory[];
  status: FunnelScoringModelStatus;
}

export function ScoreSimulatorPanel({
  id,
  tiers,
  categories,
  status,
}: ScoreSimulatorPanelProps) {
  const overall = useResultPreviewStore((state) => state.overall);
  const values = useResultPreviewStore((state) => state.categories);
  const linked = useResultPreviewStore((state) => state.linked);
  const setOverallScore = useResultPreviewStore((state) => state.setOverallScore);
  const setCategoryScore = useResultPreviewStore((state) => state.setCategoryScore);
  const relinkCategories = useResultPreviewStore((state) => state.relinkCategories);

  return (
    <div
      id={id}
      role="region"
      aria-label="Score simulator"
      className="flex w-full min-w-72 flex-col gap-3 border-b p-3"
    >
      <ScoreRow
        label="Overall score"
        emphasized
        value={overall}
        tiers={tiers}
        onChange={setOverallScore}
      />

      {categories.map((category) => (
        <ScoreRow
          key={category.id}
          label={category.name}
          value={values[category.id] ?? overall}
          tiers={tiers}
          onChange={(value) => setCategoryScore(category.id, value)}
        />
      ))}

      {categories.length === 0 && status === "loading" && (
        <p className="text-xs text-muted-foreground">Loading categories…</p>
      )}
      {status === "error" && (
        <p className="text-xs text-destructive">
          Some quiz data couldn&apos;t be loaded, so categories may be missing.
        </p>
      )}
      {categories.length > 0 && (
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1 text-[11px] leading-snug text-muted-foreground">
            Moving one category shifts the overall score, so other blocks may
            flip tier.
          </p>
          {!linked && (
            <button
              type="button"
              onClick={relinkCategories}
              className="shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              Relink to overall
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface ScoreRowProps {
  label: string;
  value: number;
  tiers: readonly ScoreTier[];
  emphasized?: boolean;
  onChange: (value: number) => void;
}

function ScoreRow({ label, value, tiers, emphasized, onChange }: ScoreRowProps) {
  const labelId = useId();
  const tier = resolveScoreTier(value, tiers);
  const color = tier?.color ?? "currentColor";

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3 text-xs">
        <span
          id={labelId}
          className={cn(
            "truncate",
            emphasized ? "font-semibold text-foreground" : "text-muted-foreground",
          )}
        >
          {label}
        </span>
        <span className="shrink-0 font-medium tabular-nums">{value}%</span>
      </div>
      <SliderPrimitive.Root
        value={[value]}
        min={0}
        max={100}
        step={1}
        onValueChange={([next]) => onChange(next)}
        className="relative flex h-4 w-full touch-none items-center select-none"
      >
        <SliderPrimitive.Track className="relative h-1.5 grow overflow-hidden rounded-full bg-muted">
          <SliderPrimitive.Range
            className="absolute h-full"
            style={{ backgroundColor: color }}
          />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          aria-labelledby={labelId}
          aria-valuetext={tier ? `${value}%, ${tier.label}` : `${value}%`}
          className="block size-3.5 rounded-full shadow-sm transition-shadow focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-1 focus-visible:ring-offset-background focus-visible:outline-none"
          style={{ backgroundColor: color }}
        />
      </SliderPrimitive.Root>
    </div>
  );
}

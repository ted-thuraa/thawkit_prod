// path: src/app/(main)/campaign/[campaignId]/edit/_components/result/personalize-controls.tsx
"use client";

import React from "react";
import { AlertTriangle, Check } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import type { ScoringCategory } from "@/lib/scoring/compute-scores";
import type { ScoreRef } from "@/types/funnel";
import { isScoreRefAvailable, scoreRefLabel } from "./visibility-copy";

/**
 * Small controls shared by the Personalize popover's sections ("Who sees
 * this?" and "Different versions by score").
 */

const OVERALL_KEY = "overall";
const CATEGORY_KEY_PREFIX = "category:";

function scoreKey(ref: ScoreRef): string {
  return ref.kind === "overall"
    ? OVERALL_KEY
    : `${CATEGORY_KEY_PREFIX}${ref.categoryId}`;
}

function scoreRefFromKey(key: string): ScoreRef {
  return key.startsWith(CATEGORY_KEY_PREFIX)
    ? { kind: "category", categoryId: key.slice(CATEGORY_KEY_PREFIX.length) }
    : { kind: "overall" };
}

interface ScoreSelectProps {
  id: string;
  value: ScoreRef;
  /** Every known category, excluded ones included (for labels and checks). */
  categories: readonly ScoringCategory[];
  /** The categories that can be picked. */
  scoredCategories: readonly ScoringCategory[];
  categoriesLoading: boolean;
  onChange: (next: ScoreRef) => void;
  className?: string;
}

/**
 * "Overall score" plus one option per scored category. A score that can no
 * longer be picked (its category was removed or excluded) stays selected as
 * a disabled option, so the select never silently shows another score.
 */
export function ScoreSelect({
  id,
  value,
  categories,
  scoredCategories,
  categoriesLoading,
  onChange,
  className,
}: ScoreSelectProps) {
  const currentKey = scoreKey(value);
  const available = isScoreRefAvailable(value, categories);
  return (
    <NativeSelect
      id={id}
      size="sm"
      className={className}
      value={currentKey}
      onChange={(event) => onChange(scoreRefFromKey(event.target.value))}
    >
      <NativeSelectOption value={OVERALL_KEY}>Overall score</NativeSelectOption>
      {scoredCategories.map((category) => (
        <NativeSelectOption
          key={category.id}
          value={`${CATEGORY_KEY_PREFIX}${category.id}`}
        >
          {category.name} score
        </NativeSelectOption>
      ))}
      {!available && (
        <NativeSelectOption value={currentKey} disabled>
          {categoriesLoading
            ? "Loading categories…"
            : scoreRefLabel(value, categories)}
        </NativeSelectOption>
      )}
    </NativeSelect>
  );
}

export function Notice({
  tone,
  children,
}: {
  tone: "info" | "warning" | "success";
  children: React.ReactNode;
}) {
  return (
    <p
      role={tone === "warning" ? "alert" : tone === "success" ? "status" : undefined}
      className={cn(
        "flex gap-1.5 rounded-md px-2 py-1.5 text-[11px] leading-snug",
        tone === "warning" && "bg-destructive/10 text-destructive",
        tone === "success" &&
          "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
        tone === "info" && "bg-muted text-muted-foreground",
      )}
    >
      {tone === "warning" && <AlertTriangle className="mt-px size-3 shrink-0" />}
      {tone === "success" && <Check className="mt-px size-3 shrink-0" />}
      <span>{children}</span>
    </p>
  );
}

/** A tier's color dot. */
export function TierDot({ color, className }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("size-2 shrink-0 rounded-full", className)}
      style={{ backgroundColor: color }}
    />
  );
}

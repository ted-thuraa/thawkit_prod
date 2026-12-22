// path: src/app/(main)/campaign/[campaignId]/edit/_components/result/LayersPersonalizationBadge.tsx
"use client";

import React, { useMemo } from "react";
import { Diamond, TriangleAlert } from "lucide-react";

import {
  evaluateSectionVisibility,
  listPersonalizationIssues,
  tierIdFor,
} from "@/lib/personalization";
import type { ScoringCategory } from "@/lib/scoring/compute-scores";
import { useResultPreviewStore } from "@/stores/editor/useResultPreviewStore";
import { useScoreTiersStore } from "@/stores/editor/useScoreTiersStore";
import type { SectionPersonalization } from "@/types/funnel";
import {
  describePersonalizationIssue,
  describePreview,
  describeVisibility,
  isHiddenReason,
  scoreRefLabel,
} from "./visibility-copy";

/**
 * The Layers tree's marker on a personalized result-page section: a ◇, plus
 * "Hidden" while the previewed respondent can't see the section (the canvas
 * hides it until it's selected). The tooltip spells out the rules.
 *
 * A rule left broken by a deleted tier or category (or an excluded one)
 * turns the marker amber with a warning sign, and the tooltip says what
 * broke; the section's Personalize popover is where it's fixed.
 *
 * Both preview subscriptions return primitives, so dragging a simulator
 * slider re-renders a badge only when its own state flips.
 */

interface LayersPersonalizationBadgeProps {
  personalization: SectionPersonalization;
  /** The funnel's categories, for naming category rules. */
  categories: readonly ScoringCategory[];
  /** Whether every category has loaded (until then, don't flag category rules). */
  categoriesLoaded?: boolean;
}

export function LayersPersonalizationBadge({
  personalization,
  categories,
  categoriesLoaded = true,
}: LayersPersonalizationBadgeProps) {
  const tiers = useScoreTiersStore((state) => state.tiers);
  const { visibility, versions } = personalization;

  const reason = useResultPreviewStore((state) =>
    visibility
      ? evaluateSectionVisibility(
          personalization,
          { overall: state.overall, categories: state.categories },
          tiers,
        ).reason
      : null,
  );
  const previewTierId = useResultPreviewStore((state) =>
    visibility?.mode === "tiers"
      ? tierIdFor(
          visibility.score,
          { overall: state.overall, categories: state.categories },
          tiers,
        )
      : null,
  );

  const issues = useMemo(
    () =>
      listPersonalizationIssues(
        personalization,
        new Set(tiers.map((tier) => tier.id)),
        categories,
        categoriesLoaded,
      ),
    [personalization, tiers, categories, categoriesLoaded],
  );

  const hidden = reason !== null && isHiddenReason(reason);
  const previewTierLabel =
    tiers.find((tier) => tier.id === previewTierId)?.label ?? null;

  const details = [
    visibility ? describeVisibility(visibility, tiers, categories) : null,
    versions ? `Versions by ${scoreRefLabel(versions.basedOn, categories)}` : null,
    hidden && reason ? describePreview(reason, previewTierLabel) : null,
  ].filter(Boolean);
  const problems = issues.map(describePersonalizationIssue);
  const description = [
    "Personalized",
    ...details,
    ...(problems.length > 0 ? [`Needs attention: ${problems.join("; ")}`] : []),
  ].join(". ");

  return (
    <span
      role="img"
      aria-label={description}
      title={description}
      className={
        problems.length > 0
          ? "mr-1 flex shrink-0 items-center gap-1 text-amber-600 dark:text-amber-400"
          : "mr-1 flex shrink-0 items-center gap-1 opacity-70"
      }
    >
      {problems.length > 0 ? (
        <TriangleAlert className="size-3" strokeWidth={2.25} />
      ) : (
        <Diamond className="size-3" strokeWidth={2.25} />
      )}
      {hidden && (
        <span className="text-[10px] leading-none font-medium">Hidden</span>
      )}
    </span>
  );
}

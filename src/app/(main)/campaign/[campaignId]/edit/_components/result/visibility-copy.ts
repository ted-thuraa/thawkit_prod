// path: src/app/(main)/campaign/[campaignId]/edit/_components/result/visibility-copy.ts

import type {
  PersonalizationIssue,
  VisibilityReason,
} from "@/lib/personalization";
import type { ScoringCategory } from "@/lib/scoring/compute-scores";
import type { ScoreTier } from "@/lib/scoring/score-tier-defaults";
import type { ScoreRef, SectionVisibility } from "@/types/funnel";

/**
 * The words the editor uses for "Who sees this?" (spec §6): the popover's
 * live status, its score labels, and the Layers badge's tooltip. Pure, so the
 * popover and the Layers tree always describe a rule the same way.
 */

/** The popover's segmented control. */
export type VisibilityChoice = "everyone" | "some" | "nobody";

export function visibilityChoiceOf(
  visibility: SectionVisibility | undefined,
): VisibilityChoice {
  if (!visibility) return "everyone";
  return visibility.mode === "nobody" ? "nobody" : "some";
}

/**
 * Whether the funnel can compute this score: the overall score always; a
 * category only while it exists and isn't excluded from scoring. A rule on a
 * score it can't compute hides its section (visibility fails closed).
 */
export function isScoreRefAvailable(
  ref: ScoreRef,
  categories: readonly ScoringCategory[],
): boolean {
  if (ref.kind === "overall") return true;
  return categories.some(
    (category) => category.id === ref.categoryId && !category.excluded,
  );
}

/** "Overall score", "About you score", or a placeholder for a lost category. */
export function scoreRefLabel(
  ref: ScoreRef,
  categories: readonly ScoringCategory[],
): string {
  if (ref.kind === "overall") return "Overall score";
  const category = categories.find((c) => c.id === ref.categoryId);
  if (!category) return "Removed category";
  return category.excluded
    ? `${category.name} score (excluded)`
    : `${category.name} score`;
}

/** "Low" · "Low and Medium" · "Low, Medium and High". */
export function joinLabels(labels: readonly string[]): string {
  if (labels.length <= 1) return labels[0] ?? "";
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

/** The rule's tiers that still exist, in tier order. */
export function selectedTiers(
  tierIds: readonly string[],
  tiers: readonly ScoreTier[],
): ScoreTier[] {
  const selected = new Set(tierIds);
  return tiers.filter((tier) => selected.has(tier.id));
}

/**
 * The popover's live status: "Shown to everyone", "Shown only to Low and
 * Medium scorers", and so on. A category rule names its category.
 */
export function describeVisibility(
  visibility: SectionVisibility | undefined,
  tiers: readonly ScoreTier[],
  categories: readonly ScoringCategory[],
): string {
  if (!visibility) return "Shown to everyone";
  if (visibility.mode === "nobody") return "Hidden from everyone";

  const labels = selectedTiers(visibility.tierIds, tiers).map((t) => t.label);
  if (labels.length === 0) return "No tiers picked, so nobody sees it";

  const base = `Shown only to ${joinLabels(labels)} scorers`;
  const { score } = visibility;
  if (score.kind === "overall") return base;
  const category = categories.find((c) => c.id === score.categoryId);
  return category ? `${base} in ${category.name}` : base;
}

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/** One line per broken part of a section's personalization (Layers tooltip). */
export function describePersonalizationIssue(issue: PersonalizationIssue): string {
  switch (issue.code) {
    case "visibility_score_unavailable":
      return "Its rule's score can't be calculated (category removed or excluded), so nobody sees it";
    case "visibility_removed_tiers":
      return `Its rule includes ${plural(issue.count, "removed tier", "removed tiers")}`;
    case "versions_score_unavailable":
      return "Its versions' score can't be calculated, so everyone gets Everyone else";
    case "removed_tier_versions":
      return `${plural(issue.count, "version of a removed tier", "versions of removed tiers")} (never shown)`;
  }
}

/** The rule hides the section for the previewed respondent. */
export function isHiddenReason(reason: VisibilityReason): boolean {
  return reason !== "everyone" && reason !== "in_tiers";
}

/**
 * What the rule means for the previewed respondent. `tierLabel` is the tier
 * the rule's score falls in for the preview. A hidden section stays on the
 * canvas while it (or something in it) is selected, which would otherwise
 * look as if the rule had no effect.
 */
export function describePreview(
  reason: VisibilityReason,
  tierLabel: string | null,
): string | null {
  const tier = tierLabel ? ` (${tierLabel})` : "";
  switch (reason) {
    case "everyone":
      return null;
    case "in_tiers":
      return `Visible in this preview${tier}.`;
    case "not_in_tiers":
      return `Hidden in this preview${tier}. It stays on the canvas while selected.`;
    case "nobody":
    case "score_unavailable":
      return "Hidden in this preview. It stays on the canvas while selected.";
  }
}

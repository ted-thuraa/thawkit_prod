// path: src/lib/personalization/issues.ts

/**
 * What's broken in a section's personalization after its tiers or
 * categories changed, for the Layers tree to flag without opening the
 * popover (which explains each one where it's fixed):
 *
 *  - `visibility_score_unavailable`: the rule reads a score that can't be
 *    calculated (its category was deleted or excluded), so nobody sees the
 *    section;
 *  - `visibility_removed_tiers`: the rule lists tiers that were deleted (it
 *    no longer matches those respondents; with none left, nobody sees it);
 *  - `versions_score_unavailable`: versions are based on such a score, so
 *    everyone gets the default content;
 *  - `removed_tier_versions`: versions kept for deleted tiers (never shown).
 *
 * Pure.
 */

import type { ScoringCategory } from "@/lib/scoring/compute-scores";
import type { ScoreRef, SectionPersonalization } from "@/types/funnel";

export type PersonalizationIssue =
  | { code: "visibility_score_unavailable" }
  | { code: "visibility_removed_tiers"; count: number }
  | { code: "versions_score_unavailable" }
  | { code: "removed_tier_versions"; count: number };

function scoreAvailable(
  ref: ScoreRef,
  categories: readonly ScoringCategory[],
): boolean {
  if (ref.kind === "overall") return true;
  return categories.some((c) => c.id === ref.categoryId && !c.excluded);
}

/**
 * The section's issues. `categories` must be the funnel's full category list
 * (excluded ones flagged); pass `categoriesLoaded: false` while it's still
 * loading so category rules aren't reported as broken prematurely.
 */
export function listPersonalizationIssues(
  personalization: SectionPersonalization | undefined,
  tierIds: ReadonlySet<string>,
  categories: readonly ScoringCategory[],
  categoriesLoaded = true,
): PersonalizationIssue[] {
  const issues: PersonalizationIssue[] = [];
  if (!personalization) return issues;
  const { visibility, versions } = personalization;

  if (visibility?.mode === "tiers") {
    if (categoriesLoaded && !scoreAvailable(visibility.score, categories)) {
      issues.push({ code: "visibility_score_unavailable" });
    }
    const removed = visibility.tierIds.filter((id) => !tierIds.has(id)).length;
    if (removed > 0) issues.push({ code: "visibility_removed_tiers", count: removed });
  }

  if (versions) {
    if (categoriesLoaded && !scoreAvailable(versions.basedOn, categories)) {
      issues.push({ code: "versions_score_unavailable" });
    }
    const removed = Object.keys(versions.byTier).filter((id) => !tierIds.has(id)).length;
    if (removed > 0) issues.push({ code: "removed_tier_versions", count: removed });
  }
  return issues;
}

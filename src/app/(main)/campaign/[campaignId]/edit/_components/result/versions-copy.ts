// path: src/app/(main)/campaign/[campaignId]/edit/_components/result/versions-copy.ts

import { DEFAULT_VERSION, type VersionKey } from "@/lib/personalization";
import type {
  SectionVersionsSummary,
  TierVersionRow,
} from "@/lib/personalization";
import type { ScoreTier } from "@/lib/scoring/score-tier-defaults";

/**
 * The words the editor uses for section versions (spec §7–9): the
 * Personalize popover's "Different versions by score", the turn-off prompt
 * and the version pill. Pure, so the popover and the pill always name a
 * version the same way.
 */

export const DEFAULT_VERSION_NAME = "Everyone else";

export const VERSIONS_HELP =
  "A section version covers every text, link and image block inside it. " +
  "Anything you leave alone follows Everyone else, including tiers you add later.";

/** The spec's wording (§7). */
export const TURN_OFF_TITLE = "Turning versions off — which one should everyone get?";

export const TURN_OFF_DESCRIPTION =
  "Everyone gets the version you pick. The other versions are deleted, and this can't be undone.";

/** "Everyone else", a tier's label, or a placeholder for a deleted tier. */
export function versionName(key: VersionKey, tiers: readonly ScoreTier[]): string {
  if (key === DEFAULT_VERSION) return DEFAULT_VERSION_NAME;
  return tiers.find((tier) => tier.id === key)?.label ?? "Removed tier";
}

/** "1 version" · "3 versions" (the pill's count). */
export function versionCountLabel(count: number): string {
  return `${count} ${count === 1 ? "version" : "versions"}`;
}

/** The toggle's summary: "Off" · "On · 0 of 3 tiers differ". */
export function describeVersionsSummary(
  summary: Pick<SectionVersionsSummary, "enabled" | "ownVersionCount">,
  tierCount: number,
): string {
  if (!summary.enabled) return "Off";
  const noun = tierCount === 1 ? "tier differs" : "tiers differ";
  return `On · ${summary.ownVersionCount} of ${tierCount} ${noun}`;
}

/** A tier row's status. */
export function describeTierRow(
  row: Pick<TierVersionRow, "hasOwnVersion" | "differingBlocks">,
): string {
  if (!row.hasOwnVersion) return `Follows ${DEFAULT_VERSION_NAME}`;
  return describeDifferingBlocks(row.differingBlocks, "Own version, nothing changed yet");
}

/** "1 block differs" · "3 blocks differ", or `whenNone`. */
export function describeDifferingBlocks(count: number, whenNone: string): string {
  if (count === 0) return whenNone;
  return count === 1 ? "1 block differs" : `${count} blocks differ`;
}

/** The tiers that get a version, comma separated ("Medium, High"). */
export function tierLabelList(
  tierIds: readonly string[],
  tiers: readonly ScoreTier[],
): string {
  const ids = new Set(tierIds);
  return tiers
    .filter((tier) => ids.has(tier.id))
    .map((tier) => tier.label)
    .join(", ");
}

/** The "Everyone else" row: "Also seen by Low, Medium, High". */
export function describeDefaultAudience(
  tierIds: readonly string[],
  tiers: readonly ScoreTier[],
): string {
  const labels = tierLabelList(tierIds, tiers);
  return labels ? `Also seen by ${labels}` : "Not seen by any tier";
}

/** The confirmation after "Add version". */
export function addedVersionNotice(tierLabel: string): string {
  const article = /^[aeiou]/i.test(tierLabel) ? "an" : "a";
  return `Added ${article} ${tierLabel} version of this section. Its blocks start as copies of ${DEFAULT_VERSION_NAME}.`;
}

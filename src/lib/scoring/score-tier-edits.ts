// path: src/lib/scoring/score-tier-edits.ts

import {
  SCORE_TIER_MAX_PERCENT,
  SCORE_TIER_MIN_PERCENT,
  type ScoreTier,
} from "./score-tier-defaults";
import { SCORE_TIER_LIMITS } from "./score-tiers";

/**
 * Immutable edit operations behind the score-tier editor. Each takes a tier
 * list and returns a new one; none mutate their input.
 *
 * COVERAGE IS KEPT BY CONSTRUCTION. Tiers are contiguous (each starts one
 * point after the previous ends), so moving a boundary edits both sides of
 * it: changing a tier's "to" moves the next tier's "from", and vice versa.
 * Adding splits an existing range; removing hands the range to the tier
 * before it. The only invalid range an edit can produce is an empty one
 * (`from > to`), which `validateScoreTiers` reports to the user rather than
 * silently clamping a number they typed.
 */

/** Swatches offered by the color picker; new tiers take the first unused one. */
export const SCORE_TIER_PALETTE = [
  "#dc2626", // red
  "#f97316", // orange
  "#f59e0b", // amber
  "#eab308", // yellow
  "#84cc16", // lime
  "#22c55e", // green
  "#14b8a6", // teal
  "#06b6d4", // cyan
  "#3b82f6", // blue
  "#6366f1", // indigo
  "#a855f7", // purple
  "#ec4899", // pink
] as const;

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** `tier_` + 8 random chars. Uses Web Crypto (browser and Node ≥ 19). */
export function generateScoreTierId(): string {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  let id = "tier_";
  for (const b of bytes) id += ID_ALPHABET[b % ID_ALPHABET.length];
  return id;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const isSplittable = (tier: ScoreTier) => tier.to - tier.from >= 1;

/**
 * The tier "Add tier" splits: the last one when it spans at least two
 * points, otherwise the widest one that does (later wins a tie). -1 when
 * nothing can be split.
 */
function splitTargetIndex(tiers: readonly ScoreTier[]): number {
  const last = tiers.length - 1;
  if (last >= 0 && isSplittable(tiers[last])) return last;
  let best = -1;
  tiers.forEach((tier, i) => {
    if (!isSplittable(tier)) return;
    if (best === -1 || tier.to - tier.from >= tiers[best].to - tiers[best].from) {
      best = i;
    }
  });
  return best;
}

export function canAddScoreTier(tiers: readonly ScoreTier[]): boolean {
  return (
    tiers.length < SCORE_TIER_LIMITS.maxTiers && splitTargetIndex(tiers) !== -1
  );
}

function nextTierLabel(tiers: readonly ScoreTier[]): string {
  const taken = new Set(tiers.map((t) => t.label.trim().toLocaleLowerCase()));
  let n = tiers.length + 1;
  while (taken.has(`tier ${n}`)) n++;
  return `Tier ${n}`;
}

function nextTierColor(tiers: readonly ScoreTier[]): string {
  const used = new Set(tiers.map((t) => t.color.toLowerCase()));
  return (
    SCORE_TIER_PALETTE.find((color) => !used.has(color)) ??
    SCORE_TIER_PALETTE[tiers.length % SCORE_TIER_PALETTE.length]
  );
}

/**
 * Adds a tier by splitting a range in half (see `splitTargetIndex`): with the
 * defaults, High 80–100 becomes 80–90 and the new tier takes 91–100.
 * Returns the input unchanged when `canAddScoreTier` is false.
 */
export function addScoreTier(
  tiers: readonly ScoreTier[],
  createId: () => string = generateScoreTierId,
): ScoreTier[] {
  if (!canAddScoreTier(tiers)) return [...tiers];
  const index = splitTargetIndex(tiers);
  const target = tiers[index];
  const mid = Math.floor((target.from + target.to) / 2);

  const added: ScoreTier = {
    id: createId(),
    label: nextTierLabel(tiers),
    color: nextTierColor(tiers),
    from: mid + 1,
    to: target.to,
  };
  const next = tiers.map((tier) => ({ ...tier }));
  next[index] = { ...target, to: mid };
  next.splice(index + 1, 0, added);
  return next;
}

/** The first tier anchors 0% and stays; any other tier can be removed. */
export function canRemoveScoreTier(
  tiers: readonly ScoreTier[],
  tierId: string,
): boolean {
  return tiers.findIndex((t) => t.id === tierId) > 0;
}

/** Removes a tier; the tier before it takes over its range. */
export function removeScoreTier(
  tiers: readonly ScoreTier[],
  tierId: string,
): ScoreTier[] {
  const index = tiers.findIndex((t) => t.id === tierId);
  if (index <= 0) return [...tiers];
  const removed = tiers[index];
  const next = tiers.map((tier) => ({ ...tier }));
  next[index - 1] = { ...next[index - 1], to: removed.to };
  next.splice(index, 1);
  return next;
}

/**
 * Sets a tier's upper bound and moves the next tier's lower bound to follow
 * it. The last tier's "to" is fixed at 100 and cannot be changed. The value
 * is rounded and kept within 0–99, so the next tier can always start ≤ 100.
 */
export function setScoreTierTo(
  tiers: readonly ScoreTier[],
  tierId: string,
  value: number,
): ScoreTier[] {
  const index = tiers.findIndex((t) => t.id === tierId);
  if (index === -1 || index === tiers.length - 1 || !Number.isFinite(value)) {
    return [...tiers];
  }
  const to = clamp(
    Math.round(value),
    SCORE_TIER_MIN_PERCENT,
    SCORE_TIER_MAX_PERCENT - 1,
  );
  const next = tiers.map((tier) => ({ ...tier }));
  next[index].to = to;
  next[index + 1].from = to + 1;
  return next;
}

/**
 * Sets a tier's lower bound and moves the previous tier's upper bound to
 * meet it. The first tier's "from" is fixed at 0 and cannot be changed. The
 * value is rounded and kept within 1–100, so the previous tier can always end
 * ≥ 0.
 */
export function setScoreTierFrom(
  tiers: readonly ScoreTier[],
  tierId: string,
  value: number,
): ScoreTier[] {
  const index = tiers.findIndex((t) => t.id === tierId);
  if (index <= 0 || !Number.isFinite(value)) return [...tiers];
  const from = clamp(
    Math.round(value),
    SCORE_TIER_MIN_PERCENT + 1,
    SCORE_TIER_MAX_PERCENT,
  );
  const next = tiers.map((tier) => ({ ...tier }));
  next[index].from = from;
  next[index - 1].to = from - 1;
  return next;
}

/** Changes a tier's label and/or color. */
export function updateScoreTier(
  tiers: readonly ScoreTier[],
  tierId: string,
  patch: Partial<Pick<ScoreTier, "label" | "color">>,
): ScoreTier[] {
  return tiers.map((tier) =>
    tier.id === tierId ? { ...tier, ...patch } : { ...tier },
  );
}

// path: src/lib/scoring/score-tiers.ts

import { z } from "zod";
import {
  SCORE_TIER_MAX_PERCENT,
  SCORE_TIER_MIN_PERCENT,
  createDefaultScoreTiers,
  type ScoreTier,
} from "./score-tier-defaults";

/**
 * Validation, parsing and lookup for a funnel's score tiers. Pure (no React,
 * no server-only imports): the editor validates a draft with the same rules
 * the server action enforces, so what the UI calls valid is what gets saved.
 */

export const SCORE_TIER_LIMITS = {
  minTiers: 1,
  maxTiers: 10,
  labelMax: 40,
} as const;

/** `tier_` + 3–32 URL-safe characters. */
export const SCORE_TIER_ID_PATTERN = /^tier_[A-Za-z0-9_-]{3,32}$/;
export const SCORE_TIER_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
// Labels are shown to respondents; control characters never belong in one.
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export type ScoreTierField = "label" | "color" | "from" | "to";

/** One problem with a tier list. `tierId` / `field` are null for list-level problems. */
export interface ScoreTierIssue {
  tierId: string | null;
  field: ScoreTierField | null;
  message: string;
}

function isPercent(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= SCORE_TIER_MIN_PERCENT &&
    value <= SCORE_TIER_MAX_PERCENT
  );
}

/**
 * Every rule a saved tier list must satisfy, as user-facing messages:
 *   - 1–10 tiers, unique valid ids,
 *   - a non-empty, unique (case-insensitive) label of at most 40 characters,
 *   - a `#rrggbb` color,
 *   - whole-number bounds within 0–100, `from` ≤ `to`,
 *   - full coverage: the first tier starts at 0, the last ends at 100, and
 *     each tier starts exactly one point after the previous one ends.
 * Returns `[]` when the list is valid.
 */
export function validateScoreTiers(
  tiers: readonly ScoreTier[],
): ScoreTierIssue[] {
  const issues: ScoreTierIssue[] = [];
  const add = (
    tierId: string | null,
    field: ScoreTierField | null,
    message: string,
  ) => issues.push({ tierId, field, message });

  if (tiers.length < SCORE_TIER_LIMITS.minTiers) {
    add(null, null, "Add at least one tier.");
    return issues;
  }
  if (tiers.length > SCORE_TIER_LIMITS.maxTiers) {
    add(null, null, `You can have up to ${SCORE_TIER_LIMITS.maxTiers} tiers.`);
  }

  const seenIds = new Set<string>();
  const labelOwners = new Map<string, string>();

  tiers.forEach((tier, index) => {
    if (!SCORE_TIER_ID_PATTERN.test(tier.id) || seenIds.has(tier.id)) {
      add(tier.id, null, "This tier has an invalid id. Remove it and add it again.");
    }
    seenIds.add(tier.id);

    const label = tier.label.trim();
    if (!label) {
      add(tier.id, "label", "Give this tier a label.");
    } else if (label.length > SCORE_TIER_LIMITS.labelMax) {
      add(
        tier.id,
        "label",
        `Labels can be at most ${SCORE_TIER_LIMITS.labelMax} characters.`,
      );
    } else if (CONTROL_CHARS.test(label)) {
      add(tier.id, "label", "This label contains an unsupported character.");
    } else {
      const key = label.toLocaleLowerCase();
      if (labelOwners.has(key)) {
        add(tier.id, "label", `"${label}" is already used by another tier.`);
      } else {
        labelOwners.set(key, tier.id);
      }
    }

    if (!SCORE_TIER_COLOR_PATTERN.test(tier.color)) {
      add(tier.id, "color", "Pick a valid color.");
    }

    const fromOk = isPercent(tier.from);
    const toOk = isPercent(tier.to);
    if (!fromOk) add(tier.id, "from", "Use a whole number from 0 to 100.");
    if (!toOk) add(tier.id, "to", "Use a whole number from 0 to 100.");
    if (!fromOk || !toOk) return;

    if (index === 0 && tier.from !== SCORE_TIER_MIN_PERCENT) {
      add(tier.id, "from", "The first tier must start at 0%.");
    }
    if (index === tiers.length - 1 && tier.to !== SCORE_TIER_MAX_PERCENT) {
      add(tier.id, "to", "The last tier must end at 100%.");
    }
    if (tier.from > tier.to) {
      add(tier.id, "to", `"To" can't be lower than "From" (${tier.from}%).`);
    }

    const previous = index > 0 ? tiers[index - 1] : null;
    if (previous && isPercent(previous.to) && tier.from !== previous.to + 1) {
      add(
        tier.id,
        "from",
        `Must start at ${previous.to + 1}%, right after the previous tier.`,
      );
    }
  });

  return issues;
}

/** Trimmed labels and lower-case colors: the canonical stored form. */
export function normalizeScoreTiers(tiers: readonly ScoreTier[]): ScoreTier[] {
  return tiers.map((tier) => ({
    id: tier.id,
    label: tier.label.trim(),
    color: tier.color.toLowerCase(),
    from: tier.from,
    to: tier.to,
  }));
}

// ─── Zod schemas (server write boundary) ────────────────────────────────────

const percentSchema = z
  .number()
  .int()
  .min(SCORE_TIER_MIN_PERCENT)
  .max(SCORE_TIER_MAX_PERCENT);

/** One tier's shape (no cross-tier rules). Strict: unknown keys are rejected. */
export const scoreTierSchema = z
  .object({
    id: z.string().regex(SCORE_TIER_ID_PATTERN),
    label: z.string().max(200),
    color: z.string().regex(SCORE_TIER_COLOR_PATTERN),
    from: percentSchema,
    to: percentSchema,
  })
  .strict();

/**
 * A complete, valid tier list, normalized to its stored form. The cross-tier
 * rules are `validateScoreTiers`, so the editor and the server agree exactly.
 */
export const scoreTiersSchema = z
  .array(scoreTierSchema)
  .max(SCORE_TIER_LIMITS.maxTiers)
  .transform((tiers) => normalizeScoreTiers(tiers))
  .superRefine((tiers, ctx) => {
    for (const issue of validateScoreTiers(tiers)) {
      const index = tiers.findIndex((t) => t.id === issue.tierId);
      ctx.addIssue({
        code: "custom",
        message: issue.message,
        path:
          index >= 0
            ? issue.field
              ? [index, issue.field]
              : [index]
            : [],
      });
    }
  });

// ─── Reading stored values ──────────────────────────────────────────────────

export interface StoredScoreTiersResult {
  tiers: ScoreTier[];
  /** True when the stored value was missing or invalid and the defaults were substituted. */
  isFallback: boolean;
}

/**
 * Tolerant read of the `funnels.score_tiers` column. A valid list is returned
 * normalized; anything else (null, malformed JSON, broken coverage) falls
 * back to the defaults so every reader always gets a usable tier list. The
 * caller decides whether a fallback is worth logging.
 */
export function readStoredScoreTiers(raw: unknown): StoredScoreTiersResult {
  const parsed = scoreTiersSchema.safeParse(raw);
  return parsed.success
    ? { tiers: parsed.data, isFallback: false }
    : { tiers: createDefaultScoreTiers(), isFallback: true };
}

// ─── Lookup and comparison ──────────────────────────────────────────────────

/**
 * The tier a percentage falls into: the last tier whose `from` is at or below
 * it, after clamping to 0–100 (so negative-point totals land in the first
 * tier). Assumes a valid list; returns null for an empty list or a
 * non-finite percentage.
 */
export function resolveScoreTier(
  percent: number,
  tiers: readonly ScoreTier[],
): ScoreTier | null {
  if (!Number.isFinite(percent) || tiers.length === 0) return null;
  const value = Math.min(
    SCORE_TIER_MAX_PERCENT,
    Math.max(SCORE_TIER_MIN_PERCENT, percent),
  );
  let match: ScoreTier = tiers[0];
  for (const tier of tiers) {
    if (tier.from <= value) match = tier;
    else break;
  }
  return match;
}

/** Field-by-field equality, in order. */
export function areScoreTiersEqual(
  a: readonly ScoreTier[],
  b: readonly ScoreTier[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((tier, i) => {
    const other = b[i];
    return (
      tier.id === other.id &&
      tier.label === other.label &&
      tier.color === other.color &&
      tier.from === other.from &&
      tier.to === other.to
    );
  });
}

/** "40–79%" */
export function formatScoreTierRange(tier: Pick<ScoreTier, "from" | "to">): string {
  return tier.from === tier.to ? `${tier.from}%` : `${tier.from}–${tier.to}%`;
}

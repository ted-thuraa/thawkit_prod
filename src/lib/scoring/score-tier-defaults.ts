// path: src/lib/scoring/score-tier-defaults.ts

/**
 * The score-tier data shape and the default tiers every funnel starts with
 * (product overview §7: Low 0–39, Medium 40–79, High 80–100).
 *
 * ZERO IMPORTS ON PURPOSE: `src/drizzle/schemas/campaigns-schema.ts` imports
 * this module at runtime (the `funnels.score_tiers` column default), and
 * drizzle-kit loads schema files outside the Next.js bundler, where neither
 * the `@/` alias nor app modules are safe to pull in. Validation and editing
 * logic live in `./score-tiers.ts` and `./score-tier-edits.ts`.
 */

/**
 * One named percentage range. A funnel's tiers are an ordered list that
 * covers 0–100 with no gaps or overlaps: the first starts at 0, the last ends
 * at 100, and each tier starts one point after the previous one ends.
 *
 * `from` / `to` are whole percentages, both inclusive for display ("40–79%").
 * A computed percentage is a real number, so lookup uses lower bounds only:
 * a tier owns `[from, next.from)` — 39.5% is still the 0–39 tier.
 */
export interface ScoreTier {
  /** Stable identity (`tier_…`). Later features (Dynamic Content, audiences, End Logic) reference it. */
  id: string;
  label: string;
  /** Lower-case `#rrggbb`. */
  color: string;
  from: number;
  to: number;
}

export const SCORE_TIER_MIN_PERCENT = 0;
export const SCORE_TIER_MAX_PERCENT = 100;

const DEFAULTS: readonly Readonly<ScoreTier>[] = Object.freeze([
  Object.freeze({ id: "tier_low", label: "Low", color: "#dc2626", from: 0, to: 39 }),
  Object.freeze({ id: "tier_medium", label: "Medium", color: "#f97316", from: 40, to: 79 }),
  Object.freeze({ id: "tier_high", label: "High", color: "#22c55e", from: 80, to: 100 }),
]);

/** Read-only view of the defaults. Use `createDefaultScoreTiers()` for a value to store or edit. */
export const DEFAULT_SCORE_TIERS: readonly Readonly<ScoreTier>[] = DEFAULTS;

/** A fresh, mutable copy of the default tiers. */
export function createDefaultScoreTiers(): ScoreTier[] {
  return DEFAULTS.map((tier) => ({ ...tier }));
}

// path: src/drizzle/schemas/campaigns-schema.ts
//
// Postgres port — see the header of auth-schema.ts for the column-type
// rationale (text over varchar, timestamptz over bare timestamp).

import {
  pgTable,
  pgEnum,
  text,
  timestamp,
  index,
  jsonb,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organization, user } from "./auth-schema";
// Relative, not `@/`: drizzle-kit loads schema files outside the Next.js
// bundler (see globals-schema.ts). The module has no imports of its own.
import {
  createDefaultScoreTiers,
  type ScoreTier,
} from "../../lib/scoring/score-tier-defaults";

export const campaignStatusValues = ["draft", "live", "archived"] as const;
export type CampaignStatusValue = (typeof campaignStatusValues)[number];

export const campaignStatus = pgEnum("campaign_status", campaignStatusValues);

export const campaign = pgTable(
  "campaigns",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    status: campaignStatus("status").default("draft").notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("campaigns_org_status_created_idx").on(
      table.organizationId,
      table.status,
      table.createdAt,
      table.id,
    ),
  ],
);

// publishFunnel() writes `status: "published"` and `publishedAt`, neither of
// which existed on this table before. Adjust the value set if the builder
// distinguishes more states.
export const funnelStatusValues = ["draft", "published", "archived"] as const;
export type FunnelStatusValue = (typeof funnelStatusValues)[number];

export const funnelStatus = pgEnum("funnel_status", funnelStatusValues);

export const funnel = pgTable(
  "funnels",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    campaignId: text("campaign_id")
      .notNull()
      .unique()
      .references(() => campaign.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    status: funnelStatus("status").default("draft").notNull(),
    settings: jsonb("settings").default("{}"),
    // Score tiers (product overview §7): the named percentage ranges that
    // label overall / category scores. An ordered JSON list validated as a
    // whole (lib/scoring/score-tiers.ts) — coverage of 0–100 is a rule
    // across rows, so one atomically replaced document is simpler and safer
    // than a child table. The DB default gives every funnel, existing rows
    // included, the Low / Medium / High defaults.
    scoreTiers: jsonb("score_tiers")
      .$type<ScoreTier[]>()
      .notNull()
      .default(createDefaultScoreTiers()),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("funnels_organization_id_idx").on(table.organizationId),
    index("funnels_campaign_id_idx").on(table.campaignId),
    // Last line of defence; the full rules are enforced by the write path.
    // CASE, not AND: Postgres doesn't promise short-circuit evaluation, and
    // jsonb_array_length raises on a non-array. 10 = SCORE_TIER_LIMITS.maxTiers.
    check(
      "funnels_score_tiers_check",
      sql`CASE WHEN jsonb_typeof(${table.scoreTiers}) = 'array' THEN jsonb_array_length(${table.scoreTiers}) BETWEEN 1 AND 10 ELSE false END`,
    ),
  ],
);

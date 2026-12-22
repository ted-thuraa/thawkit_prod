// path: src/lib/personalization/sanitize.ts

import { z } from "zod";
import { SCORE_TIER_ID_PATTERN } from "@/lib/scoring/score-tiers";
import type { Layer, PageType, SectionPersonalization } from "@/types/funnel";
import { hasOwn } from "./model";
import { prunePersonalization } from "./integrity";

/**
 * The server write boundary for personalization. `savePageLayersAction`
 * receives the whole layer tree from the client, unvalidated. Before it is
 * stored, every `personalization` value is checked against this schema:
 * a malformed one is dropped (the section falls back to "everyone, one
 * version") and counted, instead of failing the autosave. The result is then
 * pruned exactly as the client prunes it.
 *
 * Slot payloads (text / link / image) are checked for their discriminators
 * only and otherwise passed through: they are the same variable shapes the
 * base layer tree already stores and the renderer already handles.
 */

export const PERSONALIZATION_LIMITS = {
  /** Up to 10 current tiers, plus room for versions of deleted tiers. */
  maxTierEntries: 20,
  maxBlocksPerVersion: 500,
} as const;

/** Layer / category ids: generated ids and UUIDs. Never a prototype key. */
const SAFE_ID = /^[A-Za-z0-9_.:-]{1,128}$/;
const RESERVED_KEYS: ReadonlySet<string> = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);

const idSchema = z
  .string()
  .regex(SAFE_ID)
  .refine((id) => !RESERVED_KEYS.has(id), "Reserved id.");
const tierIdSchema = z.string().regex(SCORE_TIER_ID_PATTERN);

const scoreRefSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("overall") }),
  z.strictObject({ kind: z.literal("category"), categoryId: idSchema }),
]);

const visibilitySchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("nobody") }),
  z.strictObject({
    mode: z.literal("tiers"),
    score: scoreRefSchema,
    tierIds: z.array(tierIdSchema).max(PERSONALIZATION_LIMITS.maxTierEntries),
  }),
]);

const textSlotSchema = z.discriminatedUnion("type", [
  z.looseObject({
    type: z.literal("dynamic_text"),
    data: z.looseObject({ content: z.string() }),
  }),
  z.looseObject({
    type: z.literal("dynamic_rich_text"),
    data: z.looseObject({ content: z.record(z.string(), z.unknown()) }),
  }),
]);

const linkSlotSchema = z.looseObject({ type: z.string().min(1).max(32) });

const imageSlotSchema = z.looseObject({
  src: z.looseObject({ type: z.string().min(1).max(32) }),
  alt: z.looseObject({ type: z.string().min(1).max(32) }).optional(),
});

const blockOverrideSchema = z.strictObject({
  text: textSlotSchema.nullable().optional(),
  link: linkSlotSchema.nullable().optional(),
  image: imageSlotSchema.nullable().optional(),
});

const countAtMost = (max: number) => (record: object) =>
  Object.keys(record).length <= max;

const sectionVersionSchema = z.strictObject({
  blocks: z
    .record(idSchema, blockOverrideSchema)
    .refine(countAtMost(PERSONALIZATION_LIMITS.maxBlocksPerVersion), "Too many blocks."),
});

const sectionVersionsSchema = z.strictObject({
  basedOn: scoreRefSchema,
  byTier: z
    .record(tierIdSchema, sectionVersionSchema)
    .refine(countAtMost(PERSONALIZATION_LIMITS.maxTierEntries), "Too many versions."),
});

export const sectionPersonalizationSchema = z.strictObject({
  visibility: visibilitySchema.optional(),
  versions: sectionVersionsSchema.optional(),
});

export interface SanitizeResult {
  layers: Layer[];
  /** Sections whose personalization was malformed and dropped. */
  dropped: number;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validates every `personalization` in an untrusted layer tree, drops the
 * malformed ones, then prunes what the page can't use.
 */
export function sanitizeLayerPersonalization(
  layers: Layer[],
  pageType: PageType,
): SanitizeResult {
  let dropped = 0;

  const walk = (nodes: Layer[]): Layer[] => {
    let out: Layer[] | null = null;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (!isObject(node)) continue; // not ours to validate
      let next = node;

      if (hasOwn(node, "personalization") && node.personalization !== undefined) {
        const parsed = sectionPersonalizationSchema.safeParse(node.personalization);
        if (parsed.success) {
          next = { ...node, personalization: parsed.data as SectionPersonalization };
        } else {
          dropped++;
          next = { ...node };
          delete next.personalization;
        }
      }

      if (Array.isArray(node.children) && node.children.length > 0) {
        const children = walk(node.children);
        if (children !== node.children) next = { ...next, children };
      }

      if (next !== node) {
        out ??= nodes.slice();
        out[i] = next;
      }
    }
    return out ?? nodes;
  };

  const validated = Array.isArray(layers) ? walk(layers) : layers;
  return { layers: prunePersonalization(validated, pageType), dropped };
}

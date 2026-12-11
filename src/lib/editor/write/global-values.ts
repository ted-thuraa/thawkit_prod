// path: src/lib/editor/write/global-values.ts

import { z } from "zod";
import type { GlobalVariableType } from "@/types/funnel";

/**
 * Pure (no I/O, no `server-only`) format validation of a global variable's
 * stored text value, per type. Isomorphic so the manager can reuse it for
 * inline feedback later; the Server Actions remain the authority.
 *
 * It checks FORMAT only. Existence checks that need the database (does this
 * image asset exist in the organization? does this page belong to the
 * funnel?) live in global-mutations.ts, fed by `extractGlobalValueRefs`.
 *
 * Each validator accepts exactly what the editor's inputs emit — the
 * shapes were read from globalsManager.tsx and its field inputs:
 *   text      → plain string
 *   rich_text → serialized TipTap document (`{ "type": "doc", … }`)
 *   number    → what `<input type="number">` yields ("12", "-3.5", "1e3")
 *   date      → ISO-8601 instant from `localDatetimeToUTC` (…Z)
 *   color     → `#rgb` / `#rrggbb` / `#rrggbbaa` / `#rrggbb/NN` (picker
 *               opacity form) / `rgba(r,g,b,a)` / `color:var(--id)`
 *               (a reference to a color variable)
 *   image     → asset id (UUID)
 *   link      → serialized `CollectionLinkValue`
 *
 * An empty value is always valid (it means "no value") and is never passed
 * here: callers normalize "" to null first.
 */

export interface GlobalValueRefs {
  /** Asset ids the value points at (image value, or an asset link). */
  assetIds: string[];
  /** Page ids the value points at (a page link). */
  pageIds: string[];
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const NUMBER_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

// ISO-8601 instant with an explicit offset; seconds / fraction optional.
const ISO_INSTANT_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const HEX_OPACITY_COLOR_RE = /^#[0-9a-f]{6}\/(100|[1-9]?\d)$/i;
const RGBA_COLOR_RE =
  /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+|1\.0+)\s*)?\)$/i;
const COLOR_VAR_RE = /^color:var\(--[A-Za-z0-9_-]{1,64}\)$/;

const MAX_NUMBER_LENGTH = 64;
const MAX_COLOR_LENGTH = 64;
const MAX_URL_LENGTH = 2048;

/** URL schemes that execute script or embed content when used as an href. */
const UNSAFE_URL_SCHEME_RE = /^(javascript|data|vbscript|file|blob):/;

export function isUuidString(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/**
 * True for a URL whose scheme could run script when rendered as an `href`.
 * Browsers ignore ASCII whitespace/control characters inside the scheme
 * ("java\\tscript:"), so those are stripped before comparing.
 */
export function isUnsafeUrl(url: string): boolean {
  const compact = url.replace(/[\u0000-\u0020\u007f-\u009f]/g, "").toLowerCase();
  return UNSAFE_URL_SCHEME_RE.test(compact);
}

const linkValueSchema = z
  .object({
    type: z.enum(["url", "page", "asset"]),
    url: z.string().max(MAX_URL_LENGTH).optional(),
    page: z
      .object({
        id: z.string().min(1).max(128),
        collection_item_id: z.string().refine(isUuidString).nullish(),
        anchor_layer_id: z.string().max(128).nullish(),
      })
      .strict()
      .optional(),
    asset: z
      .object({ id: z.string().refine(isUuidString).nullable() })
      .strict()
      .optional(),
  })
  .strict();

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Returns a user-facing message when `value` is not a valid value of `type`,
 * or `null` when it is.
 */
export function validateGlobalValue(
  type: GlobalVariableType,
  value: string,
): string | null {
  switch (type) {
    case "text":
      return null;

    case "rich_text": {
      const doc = parseJson(value);
      if (
        !isPlainObject(doc) ||
        doc.type !== "doc" ||
        (doc.content !== undefined && !Array.isArray(doc.content))
      ) {
        return "Enter valid rich text content.";
      }
      return null;
    }

    case "number": {
      const trimmed = value.trim();
      if (
        trimmed.length > MAX_NUMBER_LENGTH ||
        !NUMBER_RE.test(trimmed) ||
        !Number.isFinite(Number(trimmed))
      ) {
        return "Enter a valid number.";
      }
      return null;
    }

    case "date": {
      if (!ISO_INSTANT_RE.test(value) || Number.isNaN(Date.parse(value))) {
        return "Enter a valid date.";
      }
      return null;
    }

    case "color": {
      if (
        value.length > MAX_COLOR_LENGTH ||
        !(
          HEX_COLOR_RE.test(value) ||
          HEX_OPACITY_COLOR_RE.test(value) ||
          RGBA_COLOR_RE.test(value) ||
          COLOR_VAR_RE.test(value)
        )
      ) {
        return "Enter a valid color.";
      }
      return null;
    }

    case "image":
      return isUuidString(value) ? null : "Select a valid image.";

    case "link": {
      const parsed = parseJson(value);
      const result = linkValueSchema.safeParse(parsed);
      if (!result.success) return "Enter a valid link.";
      if (result.data.url && isUnsafeUrl(result.data.url)) {
        return "This link type is not allowed.";
      }
      return null;
    }
  }
}

/**
 * Ids a (format-valid) value points at, so the write layer can prove they
 * exist in the caller's tenant. Never throws: an unparseable value yields no
 * refs (the format check reports it).
 */
export function extractGlobalValueRefs(
  type: GlobalVariableType,
  value: string,
): GlobalValueRefs {
  const refs: GlobalValueRefs = { assetIds: [], pageIds: [] };

  if (type === "image") {
    if (isUuidString(value)) refs.assetIds.push(value);
    return refs;
  }

  if (type === "link") {
    const parsed = linkValueSchema.safeParse(parseJson(value));
    if (!parsed.success) return refs;
    const link = parsed.data;
    if (link.type === "asset" && link.asset?.id) refs.assetIds.push(link.asset.id);
    if (link.type === "page" && link.page?.id) refs.pageIds.push(link.page.id);
  }
  return refs;
}

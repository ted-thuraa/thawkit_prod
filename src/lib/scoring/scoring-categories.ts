// path: src/lib/scoring/scoring-categories.ts

import { QUIZ_CATEGORY_EXCLUDE_KEY } from "@/lib/quiz/constants";
import type { ScoringCategory } from "./compute-scores";

/**
 * Reads a quiz's categories out of its categories collection (the CMS
 * collection the quiz's `categories` field references) for `computeScores`.
 * Pure: the editor feeds it from its stores, the renderer from the server.
 *
 * A category's name is the built-in `name` field. "Exclude from scoring" is
 * the locked `exclude_from_scoring` boolean; a collection without that field
 * (created before scoring) simply has no excluded categories.
 */

export interface CategoryCollectionField {
  id: string;
  key: string | null;
  type: string;
}

export interface CategoryCollectionItem {
  id: string;
  manual_order: number;
  /** field id → stored text */
  values: Readonly<Record<string, string | undefined>>;
}

const UNTITLED = "Untitled category";

function isTrue(value: string | undefined): boolean {
  const v = value?.trim().toLowerCase();
  return v === "true" || v === "1";
}

export function resolveScoringCategories(
  fields: readonly CategoryCollectionField[],
  items: readonly CategoryCollectionItem[],
): ScoringCategory[] {
  const nameFieldId = fields.find((f) => f.key === "name")?.id;
  const excludeFieldId = fields.find(
    (f) => f.key === QUIZ_CATEGORY_EXCLUDE_KEY && f.type === "boolean",
  )?.id;

  // Same stable order the CMS shows: manual order, then id.
  return [...items]
    .sort((a, b) => a.manual_order - b.manual_order || a.id.localeCompare(b.id))
    .map((item) => ({
      id: item.id,
      name: (nameFieldId ? item.values[nameFieldId]?.trim() : "") || UNTITLED,
      excluded: excludeFieldId ? isTrue(item.values[excludeFieldId]) : false,
    }));
}

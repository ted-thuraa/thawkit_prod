// path: src/lib/scoring/funnel-model.ts

import type { QuizItemInput } from "@/lib/quiz/normalize";
import { resolveQuizQuestions } from "@/lib/quiz/resolve";
import type { QuizQuestion } from "@/lib/quiz/types";
import type { QuizSchemaField } from "@/lib/quiz/validate";
import type { Layer, PageType } from "@/types/funnel";
import { computeScores, type ScoringCategory } from "./compute-scores";
import { resolveScoringCategories } from "./scoring-categories";

/**
 * The funnel's scoring model, assembled from its pages: every question a
 * respondent can be asked and every category they can score in, with the
 * maximum points of each.
 *
 * WHY. A result page has no quiz of its own, yet its simulator, "Based on"
 * pickers and score merge tags need the whole funnel's questions and
 * categories. Quiz data in the editor is loaded per rendered quiz layer, so
 * this builds the funnel-wide view from whatever collections are loaded and
 * reports the ones still missing, for the caller to load and recompute.
 *
 * RULES
 *  - Questions come from `quiz` layers on every page except result pages,
 *    in flow order (page order, then tree order), each layer resolved with
 *    its own mode ("single" contributes its one question). Hidden layers,
 *    and everything inside them, are skipped: their questions are never
 *    shown. A question on several layers is listed once.
 *  - Categories are the union of the categories collections those quizzes
 *    reference, in first-seen order, de-duplicated by id. Excluded
 *    categories stay in the list, flagged, exactly as `computeScores`
 *    expects them.
 *  - Maximum points come from `computeScores` itself, so they always agree
 *    with real scoring.
 *
 * Pure: the editor feeds it from its stores, a server from the database.
 */

export interface FunnelModelPage {
  id: string;
  pageType: PageType;
  /** Position in the funnel's flow (lower comes first). */
  order: number;
  layers: readonly Layer[];
}

export interface FunnelModelSources {
  /** Collection id → its fields, once loaded. */
  fields: Readonly<Record<string, readonly QuizSchemaField[] | undefined>>;
  /** Collection id → ALL of its items, once loaded. */
  items: Readonly<Record<string, readonly QuizItemInput[] | undefined>>;
}

export interface FunnelScoringModel {
  /** Every question on the funnel's quiz layers, in flow order. */
  questions: QuizQuestion[];
  /** Every known category (excluded ones flagged), in first-seen order. */
  categories: ScoringCategory[];
  maxPoints: {
    overall: number;
    /** Non-excluded category id → its maximum points. */
    categories: Record<string, number>;
  };
  /** Every collection the model reads (quizzes, then categories), loaded or not. */
  collectionIds: string[];
  /** Collections the model needs but whose fields or items aren't loaded. */
  missingCollectionIds: string[];
}

/** A `quiz` layer as the model sees it: which collection, which questions. */
export interface QuizPlacement {
  collectionId: string;
  mode: "single" | "steps";
  itemId?: string;
}

function walkQuizPlacements(
  nodes: readonly Layer[] | undefined,
  out: QuizPlacement[],
): void {
  if (!nodes) return;
  for (const layer of nodes) {
    if (layer.settings?.hidden) continue;
    const quiz = layer.name === "quiz" ? layer.settings?.quiz : undefined;
    if (quiz?.collectionId) {
      out.push({
        collectionId: quiz.collectionId,
        mode: quiz.mode ?? "steps",
        ...(quiz.itemId ? { itemId: quiz.itemId } : {}),
      });
    }
    walkQuizPlacements(layer.children, out);
  }
}

/**
 * The funnel's visible quiz layers in flow order (page order, then tree
 * order), result pages excluded. Cheap and JSON-serializable, so callers can
 * key on it and rebuild the model only when the quizzes themselves change.
 */
export function collectQuizPlacements(
  pages: readonly FunnelModelPage[],
): QuizPlacement[] {
  const placements: QuizPlacement[] = [];
  const flow = pages
    .filter((page) => page.pageType !== "result_page")
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  for (const page of flow) walkQuizPlacements(page.layers, placements);
  return placements;
}

export function collectFunnelScoringModel(
  pages: readonly FunnelModelPage[],
  sources: FunnelModelSources,
): FunnelScoringModel {
  return buildFunnelScoringModel(collectQuizPlacements(pages), sources);
}

export function buildFunnelScoringModel(
  placements: readonly QuizPlacement[],
  sources: FunnelModelSources,
): FunnelScoringModel {
  const collectionIds = new Set<string>();
  const missing = new Set<string>();
  const questions: QuizQuestion[] = [];
  const seenQuestions = new Set<string>();
  const categoriesCollectionIds: string[] = [];

  for (const placement of placements) {
    collectionIds.add(placement.collectionId);
    const fields = sources.fields[placement.collectionId];
    const items = sources.items[placement.collectionId];
    if (!fields || !items) {
      missing.add(placement.collectionId);
      continue;
    }

    const resolved = resolveQuizQuestions({
      fields,
      items,
      mode: placement.mode,
      itemId: placement.itemId,
    });
    for (const question of resolved.questions) {
      if (seenQuestions.has(question.id)) continue;
      seenQuestions.add(question.id);
      questions.push(question);
    }

    const categoriesId = resolved.schema?.categoriesCollectionId;
    if (categoriesId && !categoriesCollectionIds.includes(categoriesId)) {
      categoriesCollectionIds.push(categoriesId);
    }
  }

  const categories: ScoringCategory[] = [];
  const seenCategories = new Set<string>();
  for (const collectionId of categoriesCollectionIds) {
    collectionIds.add(collectionId);
    const fields = sources.fields[collectionId];
    const items = sources.items[collectionId];
    if (!fields || !items) {
      missing.add(collectionId);
      continue;
    }
    for (const category of resolveScoringCategories(fields, items)) {
      if (seenCategories.has(category.id)) continue;
      seenCategories.add(category.id);
      categories.push(category);
    }
  }

  // With no answers every question earns 0, but its maximum still counts.
  const maxima = computeScores({ questions, answers: {}, tiers: [], categories });

  return {
    questions,
    categories,
    maxPoints: {
      overall: maxima.overall.max,
      categories: Object.fromEntries(
        maxima.categories.map((c) => [c.categoryId, c.max]),
      ),
    },
    collectionIds: [...collectionIds],
    missingCollectionIds: [...missing],
  };
}

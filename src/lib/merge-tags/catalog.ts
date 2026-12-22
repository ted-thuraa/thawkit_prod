// path: src/lib/merge-tags/catalog.ts

/**
 * Result-page merge tags: what can be inserted, and the sample value each
 * one shows in the editor.
 *
 * `buildMergeTagCatalog` turns the funnel (questions, categories, tiers,
 * pages, name) and the simulated scores into the picker's tree:
 *
 *   Quiz answers › <question> › Question / Answer / Score / Value
 *   Scores       › Highest category name, Lowest category name,
 *                  Overall › Tier / Percent / Actual / Out of 10 / … ,
 *                  <category> › (same)
 *   Lead         › First name … Lead ID
 *   Scorecard    › Name, URL
 *   Links        › Result page URL › Dynamic / Default / <result page>,
 *                  PDF report URL › …, Landing page URL › …
 *   Other        › Question count, Response count, UTM …
 *
 * SAMPLE VALUES (editor only; the public renderer will use real data)
 *  - Scores follow the simulator: Tier is the tier the percent falls in,
 *    Percent "60%", Actual the points earned (percent × maximum, rounded),
 *    Out of 10 one decimal ("6.0"), Out of 10 rounded a whole number.
 *    Highest / lowest compare the simulated category percents, then earned
 *    points, then category order (as `computeScores` does).
 *  - Answers use the first option (or the slider start): Answer is the
 *    option's title, Value the raw answer (option title, slider or number
 *    value, typed text), Score its points (0 when the question isn't scored).
 *  - Lead: John / Smith / john@example.com.
 *  - URLs are placeholders until the public renderer defines them.
 *
 * Pure: the editor feeds it from its stores.
 */

import type { QuizQuestion } from "@/lib/quiz/types";
import type { ScoringCategory } from "@/lib/scoring/compute-scores";
import type { ScoreTier } from "@/lib/scoring/score-tier-defaults";
import { resolveScoreTier } from "@/lib/scoring/score-tiers";
import { formatDateWithPreset } from "@/lib/variable-format-utils";
import { sanitizeSlug } from "@/lib/page-utils";
import type { FieldVariable, PageType } from "@/types/funnel";
import {
  ANSWER_PARTS,
  ANSWER_PART_LABELS,
  LEAD_FIELDS,
  LEAD_FIELD_LABELS,
  MERGE_TAG_SOURCE,
  OTHER_FIELDS,
  OTHER_FIELD_LABELS,
  SCORECARD_FIELDS,
  SCORECARD_FIELD_LABELS,
  SCORE_METRICS,
  SCORE_METRIC_LABELS,
  mergeTagKey,
  type AnswerPart,
  type LeadField,
  type OtherField,
  type ScoreMetric,
  type ScoreScope,
} from "./keys";

// ─── Types ──────────────────────────────────────────────────────────────────

/** An insertable merge tag. */
export interface MergeTag {
  kind: "tag";
  key: string;
  /** Name in the picker, inside its folder (e.g. "Tier"). */
  name: string;
  /** Badge label in the text editor (e.g. "Overall · Tier"). */
  label: string;
  /** Folder names from the root, for search results (e.g. ["Scores", "Overall"]). */
  path: string[];
  fieldType: "text" | "date";
  /** Format preset for date tags (see `variable-format-utils`). */
  format?: string;
  /** What the canvas resolves the tag to (an ISO string for date tags). */
  value: string;
  /** The value as it reads (date tags formatted). */
  sample: string;
}

/** A level of the picker. */
export interface MergeTagFolder {
  kind: "folder";
  /** Unique within the catalog. */
  id: string;
  name: string;
  children: MergeTagEntry[];
}

export type MergeTagEntry = MergeTagFolder | MergeTag;

export interface MergeTagCatalog {
  /** Quiz answers, Scores, Lead, Scorecard, Links, Other. */
  groups: MergeTagFolder[];
  /** Every tag, in picker order. */
  tags: MergeTag[];
  /** Key → what the canvas shows for it. */
  values: Record<string, string>;
}

export interface MergeTagPage {
  id: string;
  name: string;
  slug: string;
  pageType: PageType;
  order: number;
}

export interface MergeTagCatalogInput {
  questions: readonly QuizQuestion[];
  /** Excluded categories are skipped (they have no score). */
  categories: readonly ScoringCategory[];
  maxPoints: {
    overall: number;
    categories: Readonly<Record<string, number>>;
  };
  tiers: readonly ScoreTier[];
  /** The simulated scores, whole percents. A missing category uses `overall`. */
  scores: {
    overall: number;
    categories: Readonly<Record<string, number>>;
  };
  funnelName: string;
  pages: readonly MergeTagPage[];
  /** Where the funnel is served, without a trailing slash. */
  baseUrl: string;
  /** The sample respondent's completion time. */
  completedAt: Date;
  /** For formatting date samples. */
  timezone?: string;
}

// ─── Sample data ────────────────────────────────────────────────────────────

const LEAD_SAMPLES: Record<Exclude<LeadField, "completed_date" | "completed_timestamp">, string> = {
  first_name: "John",
  last_name: "Smith",
  email: "john@example.com",
  lead_id: "LEAD-1042",
};

const LEAD_DATE_FORMATS: Record<"completed_date" | "completed_timestamp", string> = {
  completed_date: "date-long",
  completed_timestamp: "datetime-long",
};

const OTHER_SAMPLES: Record<Exclude<OtherField, "question_count">, string> = {
  response_count: "128",
  utm_source: "google",
  utm_medium: "cpc",
  utm_campaign: "spring_launch",
  utm_content: "hero_button",
  utm_term: "growth scorecard",
};

const TEXT_ANSWER_SAMPLE = "Sample answer";

/** Longest question title kept in a badge label. */
const LABEL_TITLE_LENGTH = 28;

function truncate(text: string, length: number): string {
  const trimmed = text.trim();
  return trimmed.length > length ? `${trimmed.slice(0, length - 1).trimEnd()}…` : trimmed;
}

/**
 * The placeholder address of a funnel: `https://<name>.<domain>`. The real
 * public URL isn't defined yet (product overview, Appendix A, item 3).
 */
export function buildSampleFunnelUrl(funnelName: string, domain: string): string {
  const sub = sanitizeSlug(funnelName || "") || "your-scorecard";
  const host = (domain || "thawkit.com").replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return `https://${sub}.${host}`;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

function scoreSamples(
  percent: number,
  maxPoints: number,
  tiers: readonly ScoreTier[],
): Record<ScoreMetric, string> {
  const p = clampPercent(percent);
  const earned = maxPoints > 0 ? Math.round((p / 100) * maxPoints) : 0;
  return {
    tier: resolveScoreTier(p, tiers)?.label ?? "",
    percent: `${p}%`,
    actual: String(earned),
    out_of_10: (p / 10).toFixed(1),
    out_of_10_rounded: String(Math.round(p / 10)),
  };
}

/**
 * The first option (or slider start) as the sample respondent's answer.
 * `title` is the question's display title (a blank one reads "Question N").
 */
function answerSamples(
  question: QuizQuestion,
  title: string,
): Record<AnswerPart, string> {
  switch (question.type) {
    case "single_choice":
    case "multiple_choice": {
      const option = question.options[0];
      const optionTitle = option?.title ?? "";
      const points = option && question.scored ? option.score : 0;
      return {
        question: title,
        answer: optionTitle,
        score: String(points),
        value: optionTitle,
      };
    }
    case "sliding_scale": {
      const value = String(question.start);
      return {
        question: title,
        answer: value,
        score: question.scored ? value : "0",
        value,
      };
    }
    case "numeric": {
      const value = String(question.min ?? 10);
      return { question: title, answer: value, score: "0", value };
    }
    case "text":
      return {
        question: title,
        answer: TEXT_ANSWER_SAMPLE,
        score: "0",
        value: TEXT_ANSWER_SAMPLE,
      };
  }
}

/** Highest / lowest by percent, then earned points, then category order. */
function pickExtreme(
  entries: readonly { name: string; percent: number; earned: number }[],
  direction: "highest" | "lowest",
): string {
  const sign = direction === "highest" ? 1 : -1;
  let best: (typeof entries)[number] | null = null;
  for (const entry of entries) {
    if (
      !best ||
      sign * (entry.percent - best.percent) > 0 ||
      (entry.percent === best.percent && sign * (entry.earned - best.earned) > 0)
    ) {
      best = entry;
    }
  }
  return best?.name ?? "";
}

// ─── Catalog ────────────────────────────────────────────────────────────────

export function buildMergeTagCatalog(input: MergeTagCatalogInput): MergeTagCatalog {
  const tags: MergeTag[] = [];
  const timezone = input.timezone ?? "UTC";

  const tag = (
    key: string,
    name: string,
    label: string,
    path: string[],
    value: string,
    options: { fieldType?: "text" | "date"; format?: string } = {},
  ): MergeTag => {
    const fieldType = options.fieldType ?? "text";
    const sample =
      fieldType === "date"
        ? formatDateWithPreset(value, options.format, timezone)
        : value;
    const entry: MergeTag = {
      kind: "tag",
      key,
      name,
      label,
      path,
      fieldType,
      ...(options.format && { format: options.format }),
      value,
      sample,
    };
    tags.push(entry);
    return entry;
  };

  // Quiz answers
  const answersGroup: MergeTagFolder = {
    kind: "folder",
    id: "answers",
    name: "Quiz answers",
    children: input.questions.map((question, index) => {
      const title = question.title.trim() || `Question ${index + 1}`;
      const samples = answerSamples(question, title);
      const path = ["Quiz answers", title];
      return {
        kind: "folder",
        id: `answers:${question.id}`,
        name: title,
        children: ANSWER_PARTS.map((part) =>
          tag(
            mergeTagKey.answer(question.id, part),
            ANSWER_PART_LABELS[part],
            `${truncate(title, LABEL_TITLE_LENGTH)} · ${ANSWER_PART_LABELS[part]}`,
            path,
            samples[part],
          ),
        ),
      };
    }),
  };

  // Scores
  const scored = input.categories.filter((category) => !category.excluded);
  const categoryEntries = scored.map((category) => {
    const percent = clampPercent(
      input.scores.categories[category.id] ?? input.scores.overall,
    );
    const max = input.maxPoints.categories[category.id] ?? 0;
    return {
      category,
      percent,
      max,
      name: category.name,
      earned: max > 0 ? Math.round((percent / 100) * max) : 0,
    };
  });

  const scoreFolder = (
    id: string,
    name: string,
    scope: ScoreScope,
    percent: number,
    max: number,
  ): MergeTagFolder => {
    const samples = scoreSamples(percent, max, input.tiers);
    const path = ["Scores", name];
    return {
      kind: "folder",
      id,
      name,
      children: SCORE_METRICS.map((metric) =>
        tag(
          mergeTagKey.score(scope, metric),
          SCORE_METRIC_LABELS[metric],
          `${truncate(name, LABEL_TITLE_LENGTH)} · ${SCORE_METRIC_LABELS[metric]}`,
          path,
          samples[metric],
        ),
      ),
    };
  };

  const scoresGroup: MergeTagFolder = {
    kind: "folder",
    id: "scores",
    name: "Scores",
    children: [
      tag(
        mergeTagKey.extreme("highest"),
        "Highest category name",
        "Highest category name",
        ["Scores"],
        pickExtreme(categoryEntries, "highest"),
      ),
      tag(
        mergeTagKey.extreme("lowest"),
        "Lowest category name",
        "Lowest category name",
        ["Scores"],
        pickExtreme(categoryEntries, "lowest"),
      ),
      scoreFolder(
        "scores:overall",
        "Overall",
        { kind: "overall" },
        input.scores.overall,
        input.maxPoints.overall,
      ),
      ...categoryEntries.map((entry) =>
        scoreFolder(
          `scores:${entry.category.id}`,
          entry.category.name.trim() || "Untitled category",
          { kind: "category", categoryId: entry.category.id },
          entry.percent,
          entry.max,
        ),
      ),
    ],
  };

  // Lead
  const completedAt = input.completedAt.toISOString();
  const leadGroup: MergeTagFolder = {
    kind: "folder",
    id: "lead",
    name: "Lead",
    children: LEAD_FIELDS.map((field) =>
      field === "completed_date" || field === "completed_timestamp"
        ? tag(mergeTagKey.lead(field), LEAD_FIELD_LABELS[field], LEAD_FIELD_LABELS[field], ["Lead"], completedAt, {
            fieldType: "date",
            format: LEAD_DATE_FORMATS[field],
          })
        : tag(mergeTagKey.lead(field), LEAD_FIELD_LABELS[field], LEAD_FIELD_LABELS[field], ["Lead"], LEAD_SAMPLES[field]),
    ),
  };

  // Scorecard
  const baseUrl = input.baseUrl.replace(/\/+$/, "");
  const funnelName = input.funnelName.trim() || "Untitled scorecard";
  const scorecardSamples: Record<(typeof SCORECARD_FIELDS)[number], string> = {
    name: funnelName,
    url: `${baseUrl}/`,
  };
  const scorecardGroup: MergeTagFolder = {
    kind: "folder",
    id: "scorecard",
    name: "Scorecard",
    children: SCORECARD_FIELDS.map((field) =>
      tag(
        mergeTagKey.scorecard(field),
        SCORECARD_FIELD_LABELS[field],
        `Scorecard ${SCORECARD_FIELD_LABELS[field] === "Name" ? "name" : "URL"}`,
        ["Scorecard"],
        scorecardSamples[field],
      ),
    ),
  };

  // Links
  const resultPages = input.pages
    .filter((page) => page.pageType === "result_page")
    .slice()
    .sort((a, b) => a.order - b.order);
  const resultPageUrl = (page: MergeTagPage | undefined) =>
    page ? `${baseUrl}/result/${page.slug || page.id}` : `${baseUrl}/`;
  const defaultResultUrl = resultPageUrl(resultPages[0]);
  const resultPagePath = ["Links", "Result page URL"];
  const linksGroup: MergeTagFolder = {
    kind: "folder",
    id: "links",
    name: "Links",
    children: [
      {
        kind: "folder",
        id: "links:result_page",
        name: "Result page URL",
        children: [
          tag(mergeTagKey.resultPage("dynamic"), "Dynamic result page", "Dynamic result page URL", resultPagePath, defaultResultUrl),
          tag(mergeTagKey.resultPage("default"), "Default result page", "Default result page URL", resultPagePath, defaultResultUrl),
          ...resultPages.map((page) => {
            const name = page.name.trim() || "Untitled result page";
            return tag(
              mergeTagKey.resultPage({ pageId: page.id }),
              name,
              `${truncate(name, LABEL_TITLE_LENGTH)} URL`,
              resultPagePath,
              resultPageUrl(page),
            );
          }),
        ],
      },
      {
        kind: "folder",
        id: "links:pdf_report",
        name: "PDF report URL",
        children: [
          tag(mergeTagKey.pdfReport(), "PDF report", "PDF report URL", ["Links", "PDF report URL"], `${defaultResultUrl}/report.pdf`),
        ],
      },
      {
        kind: "folder",
        id: "links:landing_page",
        name: "Landing page URL",
        children: [
          tag(mergeTagKey.landingPage(), "Landing page", "Landing page URL", ["Links", "Landing page URL"], `${baseUrl}/`),
        ],
      },
    ],
  };

  // Other
  const otherGroup: MergeTagFolder = {
    kind: "folder",
    id: "other",
    name: "Other",
    children: OTHER_FIELDS.map((field) =>
      tag(
        mergeTagKey.other(field),
        OTHER_FIELD_LABELS[field],
        OTHER_FIELD_LABELS[field],
        ["Other"],
        field === "question_count" ? String(input.questions.length) : OTHER_SAMPLES[field],
      ),
    ),
  };

  const groups = [answersGroup, scoresGroup, leadGroup, scorecardGroup, linksGroup, otherGroup];

  // Tags are created in the order the tree lists them, so `tags` is already
  // in picker order.
  const values: Record<string, string> = {};
  for (const entry of tags) values[entry.key] = entry.value;

  return { groups, tags, values };
}

// ─── Inserting ──────────────────────────────────────────────────────────────

/** The inline variable a tag is stored as. */
export function createMergeTagVariable(tag: MergeTag): FieldVariable {
  return {
    type: "field",
    data: {
      field_id: tag.key,
      field_type: tag.fieldType,
      relationships: [],
      source: MERGE_TAG_SOURCE,
      ...(tag.format && { format: tag.format }),
    },
  };
}

/** Find a folder by id anywhere in the tree. */
export function findMergeTagFolder(
  catalog: MergeTagCatalog,
  id: string,
): MergeTagFolder | null {
  const search = (entries: readonly MergeTagEntry[]): MergeTagFolder | null => {
    for (const entry of entries) {
      if (entry.kind !== "folder") continue;
      if (entry.id === id) return entry;
      const found = search(entry.children);
      if (found) return found;
    }
    return null;
  };
  return search(catalog.groups);
}

/**
 * Tags matching a search, best first: name or label prefix, then a word in
 * the name, label or folder path, then a substring. Empty query: none.
 */
export function searchMergeTags(
  catalog: MergeTagCatalog,
  query: string,
): MergeTag[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored: { tag: MergeTag; score: number; index: number }[] = [];
  catalog.tags.forEach((entry, index) => {
    const name = entry.name.toLowerCase();
    const label = entry.label.toLowerCase();
    const haystack = [label, ...entry.path.map((p) => p.toLowerCase())];
    const words = haystack.join(" ").split(/[\s·›/_-]+/).filter(Boolean);
    let score = 0;
    if (name === q || label === q) score = 100;
    else if (name.startsWith(q) || label.startsWith(q)) score = 80;
    else if (words.some((word) => word.startsWith(q))) score = 60;
    else if (haystack.some((text) => text.includes(q))) score = 40;
    else if (entry.sample.toLowerCase().includes(q) && q.length >= 3) score = 20;
    if (score > 0) scored.push({ tag: entry, score, index });
  });
  return scored
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.tag);
}

// path: src/lib/merge-tags/keys.ts

/**
 * Result-page merge tags: the key grammar.
 *
 * A merge tag is stored as an ordinary inline `FieldVariable` with
 * `source: "result"` and `field_id` set to one of these keys, so it rides the
 * existing badge, format and tiptap rails. The key says what to show; the
 * editor fills it with sample data, the future public renderer with the
 * respondent's real data.
 *
 *   score.overall.<metric>                 overall score
 *   score.category.<categoryId>.<metric>   one category's score
 *   score.highest.name / score.lowest.name category names
 *   answer.<questionId>.<part>             one question's answer
 *   lead.<field>                           sign-up form details
 *   scorecard.<field>                      the funnel itself
 *   link.result_page.<dynamic|default|<pageId>>
 *   link.pdf_report / link.landing_page
 *   other.<field>
 *
 * Ids (category and question item ids, page ids) never contain a dot.
 * "Relative percent" is held back until it is defined.
 */

export const MERGE_TAG_SOURCE = "result" as const;

export const SCORE_METRICS = [
  "tier",
  "percent",
  "actual",
  "out_of_10",
  "out_of_10_rounded",
] as const;
export type ScoreMetric = (typeof SCORE_METRICS)[number];

export const SCORE_METRIC_LABELS: Record<ScoreMetric, string> = {
  tier: "Tier",
  percent: "Percent",
  actual: "Actual",
  out_of_10: "Out of 10",
  out_of_10_rounded: "Out of 10 rounded",
};

export const ANSWER_PARTS = ["question", "answer", "score", "value"] as const;
export type AnswerPart = (typeof ANSWER_PARTS)[number];

export const ANSWER_PART_LABELS: Record<AnswerPart, string> = {
  question: "Question",
  answer: "Answer",
  score: "Score",
  value: "Value",
};

export const LEAD_FIELDS = [
  "first_name",
  "last_name",
  "email",
  "completed_date",
  "completed_timestamp",
  "lead_id",
] as const;
export type LeadField = (typeof LEAD_FIELDS)[number];

export const LEAD_FIELD_LABELS: Record<LeadField, string> = {
  first_name: "First name",
  last_name: "Last name",
  email: "Email",
  completed_date: "Completed date",
  completed_timestamp: "Completed timestamp",
  lead_id: "Lead ID",
};

export const SCORECARD_FIELDS = ["name", "url"] as const;
export type ScorecardField = (typeof SCORECARD_FIELDS)[number];

export const SCORECARD_FIELD_LABELS: Record<ScorecardField, string> = {
  name: "Name",
  url: "URL",
};

export const OTHER_FIELDS = [
  "question_count",
  "response_count",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
] as const;
export type OtherField = (typeof OTHER_FIELDS)[number];

export const OTHER_FIELD_LABELS: Record<OtherField, string> = {
  question_count: "Question count",
  response_count: "Response count",
  utm_source: "UTM source",
  utm_medium: "UTM medium",
  utm_campaign: "UTM campaign",
  utm_content: "UTM content",
  utm_term: "UTM term",
};

export type ScoreScope =
  | { kind: "overall" }
  | { kind: "category"; categoryId: string };

export type ResultPageTarget = "dynamic" | "default" | { pageId: string };

export type MergeTagKeyParts =
  | { group: "score"; scope: ScoreScope; metric: ScoreMetric }
  | { group: "score_extreme"; extreme: "highest" | "lowest" }
  | { group: "answer"; questionId: string; part: AnswerPart }
  | { group: "lead"; field: LeadField }
  | { group: "scorecard"; field: ScorecardField }
  | { group: "link"; link: "result_page"; target: ResultPageTarget }
  | { group: "link"; link: "pdf_report" | "landing_page" }
  | { group: "other"; field: OtherField };

// ─── Building keys ──────────────────────────────────────────────────────────

export const mergeTagKey = {
  score: (scope: ScoreScope, metric: ScoreMetric): string =>
    scope.kind === "overall"
      ? `score.overall.${metric}`
      : `score.category.${scope.categoryId}.${metric}`,
  extreme: (extreme: "highest" | "lowest"): string => `score.${extreme}.name`,
  answer: (questionId: string, part: AnswerPart): string =>
    `answer.${questionId}.${part}`,
  lead: (field: LeadField): string => `lead.${field}`,
  scorecard: (field: ScorecardField): string => `scorecard.${field}`,
  resultPage: (target: ResultPageTarget): string =>
    `link.result_page.${typeof target === "string" ? target : target.pageId}`,
  pdfReport: (): string => "link.pdf_report",
  landingPage: (): string => "link.landing_page",
  other: (field: OtherField): string => `other.${field}`,
};

// ─── Reading keys ───────────────────────────────────────────────────────────

function isOneOf<T extends string>(
  list: readonly T[],
  value: string | undefined,
): value is T {
  return value !== undefined && (list as readonly string[]).includes(value);
}

/** The parts of a merge-tag key, or null for anything that isn't one. */
export function parseMergeTagKey(key: string): MergeTagKeyParts | null {
  if (typeof key !== "string" || key.length === 0) return null;
  const parts = key.split(".");
  const [group, a, b, c] = parts;

  switch (group) {
    case "score":
      if (a === "overall" && parts.length === 3 && isOneOf(SCORE_METRICS, b)) {
        return { group: "score", scope: { kind: "overall" }, metric: b };
      }
      if (a === "category" && parts.length === 4 && b && isOneOf(SCORE_METRICS, c)) {
        return {
          group: "score",
          scope: { kind: "category", categoryId: b },
          metric: c,
        };
      }
      if ((a === "highest" || a === "lowest") && parts.length === 3 && b === "name") {
        return { group: "score_extreme", extreme: a };
      }
      return null;
    case "answer":
      return parts.length === 3 && a && isOneOf(ANSWER_PARTS, b)
        ? { group: "answer", questionId: a, part: b }
        : null;
    case "lead":
      return parts.length === 2 && isOneOf(LEAD_FIELDS, a)
        ? { group: "lead", field: a }
        : null;
    case "scorecard":
      return parts.length === 2 && isOneOf(SCORECARD_FIELDS, a)
        ? { group: "scorecard", field: a }
        : null;
    case "link":
      if (a === "result_page" && parts.length === 3 && b) {
        const target: ResultPageTarget =
          b === "dynamic" || b === "default" ? b : { pageId: b };
        return { group: "link", link: "result_page", target };
      }
      if ((a === "pdf_report" || a === "landing_page") && parts.length === 2) {
        return { group: "link", link: a };
      }
      return null;
    case "other":
      return parts.length === 2 && isOneOf(OTHER_FIELDS, a)
        ? { group: "other", field: a }
        : null;
    default:
      return null;
  }
}

/**
 * A label for a key without any funnel context (question titles, category
 * and page names): "Overall · Tier", "Category · Percent", "Question ·
 * Answer". Badges normally carry the label baked in when the tag was
 * inserted; this is the fallback when nothing better is known.
 */
export function describeMergeTagKey(key: string): string {
  const parsed = parseMergeTagKey(key);
  if (!parsed) return "Merge tag";
  switch (parsed.group) {
    case "score":
      return `${parsed.scope.kind === "overall" ? "Overall" : "Category"} · ${SCORE_METRIC_LABELS[parsed.metric]}`;
    case "score_extreme":
      return parsed.extreme === "highest"
        ? "Highest category name"
        : "Lowest category name";
    case "answer":
      return `Question · ${ANSWER_PART_LABELS[parsed.part]}`;
    case "lead":
      return LEAD_FIELD_LABELS[parsed.field];
    case "scorecard":
      return `Scorecard ${SCORECARD_FIELD_LABELS[parsed.field].replace("Name", "name")}`;
    case "link":
      if (parsed.link !== "result_page") {
        return parsed.link === "pdf_report" ? "PDF report URL" : "Landing page URL";
      }
      if (parsed.target === "dynamic") return "Dynamic result page URL";
      if (parsed.target === "default") return "Default result page URL";
      return "Result page URL";
    case "other":
      return OTHER_FIELD_LABELS[parsed.field];
  }
}

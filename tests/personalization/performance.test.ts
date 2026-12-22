// Performance pass (Phase F): what runs on every simulator tick, on a result
// page of ~260 layers in 20 sections (12 personalized, with merge tags inside
// their versions) and a 30-question funnel.
//
// Per tick the editor runs: the canvas's and the right panel's plan-key
// selectors, one visibility check per Layers badge, and the merge-tag catalog
// rebuild. The iframe re-renders only when the plan key changes (a section's
// version or visibility flips), so that should happen a handful of times over
// a full 0 → 100 → 0 drag, not on every tick.

import { describe, expect, it } from "vitest";
import {
  applyPersonalizationPlan,
  evaluateSectionVisibility,
  listSections,
  planResultPersonalization,
} from "@/lib/personalization";
import { buildMergeTagCatalog } from "@/lib/merge-tags/catalog";
import type { QuizQuestion } from "@/lib/quiz/types";
import type { DynamicRichTextVariable, Layer, SectionPersonalization } from "@/types/funnel";
import { CAT_A, CAT_B, HIGH, LOW, MEDIUM, TIERS, button, div, heading, page, section } from "./fixtures";

const SECTIONS = 20;
const HEADINGS_PER_SECTION = 9;
const TICKS = 300;

const tagged = (text: string): DynamicRichTextVariable => ({
  type: "dynamic_rich_text",
  data: {
    content: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: `${text} ` },
            {
              type: "dynamicVariable",
              attrs: {
                label: "Overall · Percent",
                variable: {
                  type: "field",
                  data: {
                    field_id: "score.overall.percent",
                    field_type: "text",
                    relationships: [],
                    source: "result",
                  },
                },
              },
            },
          ],
        },
      ],
    },
  },
});

function buildPage(): Layer[] {
  const sections: Layer[] = [];
  for (let s = 0; s < SECTIONS; s++) {
    const headings = Array.from({ length: HEADINGS_PER_SECTION }, (_, h) =>
      heading(`s${s}-h${h}`, `Section ${s} heading ${h}`),
    );
    let personalization: SectionPersonalization | undefined;
    if (s % 5 < 3) {
      // 12 of 20 sections are personalized.
      personalization =
        s % 2 === 0
          ? { visibility: { mode: "tiers", score: { kind: "category", categoryId: CAT_A }, tierIds: [LOW, MEDIUM] } }
          : {
              versions: {
                basedOn: { kind: "overall" },
                byTier: Object.fromEntries(
                  [LOW, HIGH].map((tier) => [
                    tier,
                    {
                      blocks: Object.fromEntries(
                        [0, 1, 2].map((h) => [`s${s}-h${h}`, { text: tagged(`${tier} copy`) }]),
                      ),
                    },
                  ]),
                ),
              },
            };
    }
    sections.push(
      section(
        `s${s}`,
        [div(`s${s}-wrap`, [...headings, button(`s${s}-cta`, "Book a call", "https://example.com")])],
        personalization,
      ),
    );
  }
  return page(...sections);
}

const countLayers = (nodes: readonly Layer[]): number =>
  nodes.reduce((sum, node) => sum + 1 + countLayers(node.children ?? []), 0);

const QUESTIONS = Array.from({ length: 30 }, (_, i) => ({
  id: `q${i}`,
  collectionId: "quiz",
  order: i,
  title: `Question ${i + 1}`,
  description: null,
  showDescription: false,
  required: true,
  media: null,
  scored: true,
  categoryIds: [i % 2 ? CAT_B : CAT_A],
  type: "single_choice",
  allowMultiple: false,
  options: [0, 1, 2, 3].map((o) => ({
    id: `q${i}-o${o}`,
    title: `Option ${o}`,
    description: null,
    score: o,
    categoryPoints: {},
    icon: null,
    image: null,
  })),
})) as unknown as QuizQuestion[];

describe("simulator drag on a ~260-layer result page", () => {
  const layers = buildPage();
  const personalized = listSections(layers).filter((s) => s.personalization);

  it("builds the fixture it claims to", () => {
    expect(countLayers(layers)).toBeGreaterThanOrEqual(250);
    expect(personalized).toHaveLength(12);
  });

  it("keeps per-tick work small and re-renders the canvas only on tier flips", () => {
    // 0 → 100 → 0, with the categories spread around the overall score.
    const overallAt = (tick: number) => {
      const t = tick / (TICKS - 1);
      return Math.round(t < 0.5 ? t * 200 : (1 - t) * 200);
    };

    let previousKey: string | null = null;
    let keyChanges = 0;
    let canvasWork = 0;
    const started = performance.now();
    for (let tick = 0; tick < TICKS; tick++) {
      const overall = overallAt(tick);
      const scores = {
        overall,
        categories: {
          [CAT_A]: Math.min(100, overall + 10),
          [CAT_B]: Math.max(0, overall - 10),
        },
      };
      const context = { scores, tiers: TIERS, peek: null };

      // The canvas and the right panel each run the plan-key selector.
      const key = planResultPersonalization(layers, context).key;
      planResultPersonalization(layers, context);
      // One visibility check per Layers badge.
      for (const s of personalized) {
        evaluateSectionVisibility(s.personalization!, scores, TIERS);
      }
      // The merge-tag catalog follows the scores.
      buildMergeTagCatalog({
        questions: QUESTIONS,
        categories: [
          { id: CAT_A, name: "Marketing", excluded: false },
          { id: CAT_B, name: "Sales", excluded: false },
        ],
        maxPoints: { overall: 90, categories: { [CAT_A]: 45, [CAT_B]: 45 } },
        tiers: TIERS,
        scores: { overall, categories: scores.categories },
        funnelName: "Scorecard",
        pages: [],
        baseUrl: "https://scorecard.thawkit.com",
        completedAt: new Date(0),
      });

      if (key !== previousKey) {
        keyChanges++;
        // Only now does the canvas rebuild its tree.
        const t0 = performance.now();
        applyPersonalizationPlan(layers, planResultPersonalization(layers, context));
        canvasWork += performance.now() - t0;
        previousKey = key;
      }
    }
    const perTick = (performance.now() - started) / TICKS;

    console.info(
      `[perf] ${countLayers(layers)} layers, ${TICKS} ticks: ${perTick.toFixed(3)} ms/tick, ` +
        `${keyChanges} canvas rebuilds (${canvasWork.toFixed(2)} ms total)`,
    );
    // A frame is ~16 ms; this budget leaves room for React and the browser.
    expect(perTick).toBeLessThan(4);
    // Overall crosses 40 and 80 twice each way, category A crosses 40 and 80:
    // a handful of flips, never one per tick.
    expect(keyChanges).toBeLessThanOrEqual(12);
  });

  it("an unchanged section keeps its identity, so its layers skip re-rendering", () => {
    const context = { scores: { overall: 20, categories: { [CAT_A]: 20 } }, tiers: TIERS, peek: null };
    const applied = applyPersonalizationPlan(layers, planResultPersonalization(layers, context));
    const before = listSections(layers);
    const after = listSections(applied);
    // Unpersonalized sections are the very same objects.
    for (let i = 0; i < before.length; i++) {
      if (!before[i].personalization) expect(after[i]).toBe(before[i]);
    }
    // Applying the same plan again reuses the cached sections.
    const again = applyPersonalizationPlan(layers, planResultPersonalization(layers, context));
    listSections(again).forEach((s, i) => expect(s).toBe(after[i]));
  });
});

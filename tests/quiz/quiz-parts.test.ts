import { describe, expect, it } from "vitest";

import { canDeleteLayer, canCopyLayer, canHaveChildren } from "@/lib/layer-utils";
import { canMoveLayer } from "@/lib/editor/layer-tree-utils";
import { getLayerIcon, getLayerName } from "@/lib/layer-display-utils";
import { getLayerFromTemplate } from "@/lib/templates/blocks";
import {
  QUIZ_PART_KEYS,
  QUIZ_PART_LAYER_NAME,
  createQuizPartLayers,
  createQuizPartTemplates,
  ensureQuizParts,
  extractQuizParts,
  findQuestionForPart,
  formatQuizProgress,
  getMissingQuizPartKeys,
  getQuizPartDefaultClasses,
  getQuizPartKey,
  getQuizPartKind,
  quizPartShowsControl,
  resolveQuizLabels,
  type QuizQuestion,
} from "@/lib/quiz";
import type { Layer } from "@/types/funnel";

let counter = 0;
const newId = () => `id-${counter++}`;

function quizLayer(children?: Layer[]): Layer {
  return { id: "quiz-1", name: "quiz", classes: [], children } as Layer;
}
function flatten(layers: Layer[]): Layer[] {
  return layers.flatMap((l) => [l, ...flatten(l.children ?? [])]);
}

const base = { collectionId: "c", order: 0, description: null, showDescription: true, required: true, media: null } as const;
const opt = (id: string) => ({ id, title: id, description: null, score: 1, icon: null, image: null });
const choice = (id: string): QuizQuestion => ({ ...base, id, title: id, type: "single_choice", allowMultiple: false, options: [opt("opt_aaa"), opt("opt_bbb")] });
const text = (id: string, required = true): QuizQuestion => ({ ...base, id, title: id, required, type: "text", inputType: "single_line", characterLimit: 50 });
const slider = (id: string): QuizQuestion => ({
  ...base, id, title: id, type: "sliding_scale", min: 0, max: 10, start: 5,
  labels: { left: null, center: null, right: null }, tooltip: { show: true, format: "actual" },
});

describe("part tree", () => {
  it("has a unique key per part and covers the parts Ted asked to style", () => {
    expect(new Set(QUIZ_PART_KEYS).size).toBe(QUIZ_PART_KEYS.length);
    for (const key of ["progress", "title", "description", "answers", "answer", "answerTitle", "answerDescription", "previous", "previousText", "next", "nextText", "submit", "submitText"]) {
      expect(QUIZ_PART_KEYS).toContain(key);
    }
  });

  it("builds every part as a locked, style-only quizPart layer", () => {
    const layers = flatten(createQuizPartLayers(newId));
    expect(layers).toHaveLength(QUIZ_PART_KEYS.length);
    for (const layer of layers) {
      expect(layer.name).toBe(QUIZ_PART_LAYER_NAME);
      expect(getQuizPartKey(layer)).not.toBeNull();
      expect(layer.customName).toBeTruthy();
      expect(layer.restrictions).toEqual({ copy: false, delete: false, move: false, editText: false });
    }
    expect(new Set(layers.map((l) => l.id)).size).toBe(layers.length);
  });

  it("nests text under its button and answer parts under the answer card", () => {
    const [, , actions] = [0, 0, createQuizPartLayers(newId).find((l) => l.key === "quiz.actions")!];
    const next = actions.children!.find((l) => l.key === "quiz.next")!;
    expect(next.children?.map((l) => l.key)).toEqual(["quiz.nextText"]);
    const all = flatten(createQuizPartLayers(newId));
    const answer = all.find((l) => l.key === "quiz.answer")!;
    expect(answer.children?.map((l) => l.key)).toEqual(["quiz.answerIndicator", "quiz.answerTitle", "quiz.answerDescription"]);
  });

  it("seeds each layer with the default classes the renderer falls back to", () => {
    const all = flatten(createQuizPartLayers(newId));
    for (const layer of all) {
      const key = getQuizPartKey(layer)!;
      expect((layer.classes as string[]).join(" ")).toBe(getQuizPartDefaultClasses(key).split(/\s+/).filter(Boolean).join(" "));
    }
  });

  it("seeds the right panel's design values from the classes", () => {
    const all = flatten(createQuizPartLayers(newId));
    const design = (key: string) => all.find((l) => l.key === `quiz.${key}`)!.design as Record<string, Record<string, string>>;

    expect(design("title").typography).toMatchObject({ fontSize: "24px", fontWeight: "600", color: "#171717" });
    expect(design("answer").borders).toMatchObject({ borderWidth: "1px", borderRadius: "12px", borderColor: "#d4d4d4" });
    expect(design("answer").spacing).toMatchObject({ paddingLeft: "16px", paddingTop: "12px" });
    expect(design("input").sizing).toMatchObject({ height: "44px", width: "100%" });
    expect(design("next").backgrounds).toMatchObject({ backgroundColor: "#171717" });
    expect(design("actions").layout).toMatchObject({ display: "flex", gap: "8px" });
    // A part with no classes has nothing to seed.
    expect(all.find((l) => l.key === "quiz.nextText")!.design).toBeUndefined();
  });

  it("uses explicit values only (no theme tokens, which don't exist on published pages)", () => {
    const classes = flatten(createQuizPartLayers(newId)).flatMap((l) => (l.classes as string[]) ?? []);
    const tokens = /(^|:)(bg|text|border|ring|accent|outline)-(primary|secondary|muted|accent|destructive|foreground|background|input|ring|card|popover)\b/;
    expect(classes.filter((c) => tokens.test(c))).toEqual([]);
  });

  it("template children carry no ids (they are assigned on insert)", () => {
    const templates = createQuizPartTemplates();
    expect(flatten(templates as Layer[]).every((l) => !("id" in l))).toBe(true);
  });
});

describe("the quiz template", () => {
  it("inserts with the full part tree and fresh unique ids", () => {
    const layer = getLayerFromTemplate("quiz")!;
    expect(layer.name).toBe("quiz");
    expect(getMissingQuizPartKeys(layer)).toEqual([]);
    const ids = flatten([layer]).map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    // The quiz layer lays the parts out itself.
    expect(layer.classes).toEqual(expect.arrayContaining(["flex", "flex-col", "gap-[24px]"]));
  });
});

describe("locking", () => {
  const layer = getLayerFromTemplate("quiz")!;
  const tree = [layer];
  const part = (key: string) => flatten([layer]).find((l) => l.key === `quiz.${key}`)!;

  it("cannot be copied, deleted, moved or given children", () => {
    for (const key of QUIZ_PART_KEYS) {
      const p = part(key);
      expect(canCopyLayer(p)).toBe(false);
      expect(canDeleteLayer(p)).toBe(false);
      expect(canHaveChildren(p)).toBe(false);
      expect(canMoveLayer(tree, p.id, layer.id)).toBe(false);
      expect(canMoveLayer(tree, p.id, null)).toBe(false);
    }
  });

  it("doesn't block moving ordinary layers (move defaults to allowed)", () => {
    const plain = { id: "x", name: "div", children: [] } as unknown as Layer;
    expect(canMoveLayer([plain], "x", null)).toBe(true);
  });
});

describe("extractQuizParts / ensureQuizParts", () => {
  it("reads classes, ids and hidden from the part layers", () => {
    const layers = createQuizPartLayers(newId);
    const title = flatten(layers).find((l) => l.key === "quiz.title")!;
    title.classes = ["text-3xl", "font-bold"];
    title.hidden = true;
    const parts = extractQuizParts(quizLayer(layers));
    expect(parts.title).toEqual({ layerId: title.id, className: "text-3xl font-bold", hidden: true });
    expect(parts.next?.hidden).toBe(false);
  });

  it("accepts a class string as well as an array, and ignores non-part children", () => {
    const stray = { id: "s", name: "div", classes: "p-4" } as Layer;
    const withString = { ...createQuizPartLayers(newId)[0]!, classes: "a  b" } as Layer;
    const parts = extractQuizParts(quizLayer([stray, withString]));
    expect(parts.progress?.className).toBe("a  b");
    expect(Object.keys(parts)).toEqual(["progress"]);
  });

  it("reports every part missing for a quiz layer created before parts existed", () => {
    expect(getMissingQuizPartKeys(quizLayer())).toEqual(QUIZ_PART_KEYS);
  });

  it("adds only the missing parts and keeps styling already done", () => {
    const layers = createQuizPartLayers(newId);
    const all = flatten(layers);
    const title = all.find((l) => l.key === "quiz.title")!;
    title.classes = ["custom-title"];
    // Remove "next" (as if it predated that part) and add a foreign child.
    const actions = all.find((l) => l.key === "quiz.actions")!;
    actions.children = actions.children!.filter((l) => l.key !== "quiz.next");
    const foreign = { id: "f", name: "div", classes: ["keep-me"] } as Layer;

    const input = quizLayer([...layers, foreign]);
    expect(getMissingQuizPartKeys(input).sort()).toEqual(["next", "nextText"]);

    const out = ensureQuizParts(input, newId);
    const rebuilt = quizLayer(out);
    expect(getMissingQuizPartKeys(rebuilt)).toEqual([]);
    expect(extractQuizParts(rebuilt).title?.className).toBe("custom-title");
    expect(out.some((l) => l.id === "f")).toBe(true);
    // "next" returns to its place in the buttons row, before Submit.
    const keys = flatten(out).find((l) => l.key === "quiz.actions")!.children!.map((l) => l.key);
    expect(keys).toEqual(["quiz.previous", "quiz.skip", "quiz.next", "quiz.submit"]);
  });

  it("is a no-op when nothing is missing", () => {
    const children = createQuizPartLayers(newId);
    const out = ensureQuizParts(quizLayer(children), newId);
    expect(out).toBe(children);
  });

  it("builds a full tree for a childless quiz layer", () => {
    const out = ensureQuizParts(quizLayer(), newId);
    expect(getMissingQuizPartKeys(quizLayer(out))).toEqual([]);
  });
});

describe("right-panel controls", () => {
  it("offers each kind only what suits it", () => {
    expect(quizPartShowsControl("text", "typography")).toBe(true);
    expect(quizPartShowsControl("text", "backgrounds")).toBe(false);
    expect(quizPartShowsControl("text", "layout")).toBe(false);
    expect(quizPartShowsControl("box", "layout")).toBe(true);
    expect(quizPartShowsControl("box", "borders")).toBe(true);
    expect(quizPartShowsControl("button", "backgrounds")).toBe(true);
    expect(quizPartShowsControl("input", "borders")).toBe(true);
    expect(quizPartShowsControl("box", "position")).toBe(false);
  });

  it("derives the kind from the layer", () => {
    const all = flatten(createQuizPartLayers(newId));
    expect(getQuizPartKind(all.find((l) => l.key === "quiz.title"))).toBe("text");
    expect(getQuizPartKind(all.find((l) => l.key === "quiz.next"))).toBe("button");
    expect(getQuizPartKind(all.find((l) => l.key === "quiz.answers"))).toBe("box");
    expect(getQuizPartKind({ id: "d", name: "div" } as Layer)).toBeNull();
    expect(getQuizPartKind({ id: "d", name: "quizPart", key: "quiz.bogus" } as Layer)).toBeNull();
  });
});

describe("findQuestionForPart (preview follows selection)", () => {
  const qs = [choice("c1"), text("t1"), slider("s1"), text("t2", false)];

  it("stays put when the part is already visible on the current question", () => {
    expect(findQuestionForPart("title", qs, "t1")).toBe("t1");
    expect(findQuestionForPart("answers", qs, "c1")).toBe("c1");
  });

  it("jumps to the first question where a type-bound part appears", () => {
    expect(findQuestionForPart("slider", qs, "c1")).toBe("s1");
    expect(findQuestionForPart("answerTitle", qs, "t1")).toBe("c1");
    expect(findQuestionForPart("input", qs, "c1")).toBe("t1");
  });

  it("handles position and optionality", () => {
    expect(findQuestionForPart("previous", qs, "c1")).toBe("t1"); // not the first
    expect(findQuestionForPart("submit", qs, "c1")).toBe("t2"); // the last
    expect(findQuestionForPart("next", qs, "t2")).toBe("c1"); // not the last
    expect(findQuestionForPart("skip", qs, "c1")).toBe("t2"); // optional only
  });

  it("returns null when the part appears on no question", () => {
    expect(findQuestionForPart("slider", [choice("c1")], "c1")).toBeNull();
    expect(findQuestionForPart("skip", [choice("c1")], "c1")).toBeNull();
    expect(findQuestionForPart("media", qs, "c1")).toBeNull();
  });
});

describe("labels", () => {
  it("falls back to the defaults for unset or blank labels", () => {
    expect(resolveQuizLabels()).toEqual({ progress: "Question {current} of {total}", previous: "Previous", skip: "Skip", next: "Next", submit: "Submit" });
    expect(resolveQuizLabels({ next: "Continue", submit: "   " })).toMatchObject({ next: "Continue", submit: "Submit" });
  });

  it("substitutes {current} and {total} everywhere they appear", () => {
    expect(formatQuizProgress("{current}/{total} ({current})", 2, 5)).toBe("2/5 (2)");
  });
});

describe("Layers tab", () => {
  const all = flatten(createQuizPartLayers(newId));

  it("names each part by its label, not by a generic or content-derived name", () => {
    for (const layer of all) expect(getLayerName(layer)).toBe(layer.customName);
    expect(getLayerName(all.find((l) => l.key === "quiz.answerTitle")!)).toBe("Answer title");
  });

  it("gives every part an icon matching what it is", () => {
    const icon = (key: string) => getLayerIcon(all.find((l) => l.key === `quiz.${key}`)!);
    expect(icon("answers")).toBe("box"); // a container
    expect(icon("title")).toBe(getLayerIcon({ id: "t", name: "text" } as Layer)); // text-like
    expect(icon("next")).toBe(getLayerIcon({ id: "b", name: "button" } as Layer)); // button
    expect(icon("input")).toBe(getLayerIcon({ id: "i", name: "input" } as Layer)); // input
    for (const layer of all) expect(getLayerIcon(layer)).toBeTruthy();
  });
});

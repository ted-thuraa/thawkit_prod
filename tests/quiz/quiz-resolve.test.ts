import { describe, expect, it } from "vitest";

import {
  describeQuizStatus,
  quizItemTitle,
  resolveQuizQuestions,
  type QuizItemInput,
} from "@/lib/quiz";
import { sampleFields, sampleSchema } from "./helpers";

const schema = sampleSchema();
const f = schema.fieldIdByRole;
const fields = sampleFields();

const OPTIONS = JSON.stringify([
  { id: "opt_aaa", title: "A", score: 1 },
  { id: "opt_bbb", title: "B", score: 2 },
]);

function item(
  id: string,
  order: number,
  values: Partial<Record<keyof typeof f, string>>,
): QuizItemInput {
  const v: Record<string, string> = {};
  for (const [role, value] of Object.entries(values)) v[f[role as keyof typeof f]!] = value as string;
  return { id, collection_id: "col-1", manual_order: order, values: v };
}

const q = (id: string, order: number, title = id) =>
  item(id, order, { title, questionType: "Single choice", options: OPTIONS });
/** Missing options → fails normalisation. */
const broken = (id: string, order: number) =>
  item(id, order, { title: id, questionType: "Single choice" });

describe("resolveQuizQuestions", () => {
  it("steps mode (default): every valid question, in manual order", () => {
    const r = resolveQuizQuestions({ fields, items: [q("c", 3), q("a", 1), q("b", 2)] });
    expect(r.status).toBe("ok");
    expect(r.questions.map((x) => x.id)).toEqual(["a", "b", "c"]);
  });

  it("breaks manual-order ties by id so the order never reshuffles", () => {
    const r = resolveQuizQuestions({ fields, items: [q("z", 1), q("m", 1), q("a", 1)] });
    expect(r.questions.map((x) => x.id)).toEqual(["a", "m", "z"]);
  });

  it("reports invalid items but still renders the valid ones", () => {
    const r = resolveQuizQuestions({ fields, items: [q("a", 1), broken("bad", 2), q("c", 3)] });
    expect(r.status).toBe("ok");
    expect(r.questions.map((x) => x.id)).toEqual(["a", "c"]);
    expect(r.invalid.map((x) => x.itemId)).toEqual(["bad"]);
  });

  it("single mode renders exactly the chosen item", () => {
    const r = resolveQuizQuestions({
      fields,
      items: [q("a", 1), q("b", 2)],
      mode: "single",
      itemId: "b",
    });
    expect(r.status).toBe("ok");
    expect(r.questions.map((x) => x.id)).toEqual(["b"]);
    // The picker still sees everything.
    expect(r.items.map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("single mode statuses: nothing chosen, chosen item gone, chosen item invalid", () => {
    const items = [q("a", 1), broken("bad", 2)];
    expect(resolveQuizQuestions({ fields, items, mode: "single" }).status).toBe("no_item_selected");
    expect(resolveQuizQuestions({ fields, items, mode: "single", itemId: "gone" }).status).toBe("item_not_found");
    const r = resolveQuizQuestions({ fields, items, mode: "single", itemId: "bad" });
    expect(r.status).toBe("none_valid");
    expect(r.invalid).toHaveLength(1);
  });

  it("reports a non-quiz collection, an empty quiz, and an all-invalid quiz", () => {
    const plain = [{ id: "x", key: "name", type: "text", data: null }];
    expect(resolveQuizQuestions({ fields: plain, items: [q("a", 1)] }).status).toBe("not_a_quiz");
    expect(resolveQuizQuestions({ fields, items: [] }).status).toBe("empty");
    expect(resolveQuizQuestions({ fields, items: [broken("a", 1), broken("b", 2)] }).status).toBe("none_valid");
  });

  it("resolves asset urls through the lookup", () => {
    const ASSET = "33333333-3333-4333-8333-333333333333";
    const withImage = item("img", 1, {
      title: "Img",
      questionType: "Single choice",
      options: JSON.stringify([{ id: "opt_aaa", title: "A", score: 1, image: { asset_id: ASSET } }, { id: "opt_bbb", title: "B", score: 1 }]),
    });
    const r = resolveQuizQuestions({
      fields,
      items: [withImage],
      assets: (id) => (id === ASSET ? { public_url: "https://cdn/x.png" } : null),
    });
    const question = r.questions[0];
    expect(question?.type === "single_choice" && question.options[0]?.image?.url).toBe("https://cdn/x.png");
  });
});

describe("quizItemTitle / describeQuizStatus", () => {
  it("reads the title even for an invalid item, with a fallback", () => {
    expect(quizItemTitle(schema, broken("bad", 1))).toBe("bad");
    expect(quizItemTitle(schema, item("e", 1, {}))).toBe("Untitled question");
    expect(quizItemTitle(null, q("a", 1))).toBe("Untitled question");
  });

  it("has editor copy for every non-ok status and none for ok", () => {
    expect(describeQuizStatus("ok")).toBe("");
    for (const s of ["not_a_quiz", "empty", "no_item_selected", "item_not_found", "none_valid"] as const) {
      expect(describeQuizStatus(s).length).toBeGreaterThan(0);
    }
  });
});

import { describe, expect, it } from "vitest";

import {
  readQuizAnswers,
  validateQuizAnswer,
  validateQuizAnswers,
  type QuizQuestion,
} from "@/lib/quiz";

const base = {
  collectionId: "c1",
  order: 0,
  description: null,
  showDescription: true,
  required: true,
  media: null,
} as const;

const opt = (id: string) => ({
  id,
  title: id,
  description: null,
  score: 1,
  icon: null,
  image: null,
});

const single: QuizQuestion = {
  ...base,
  id: "q-single",
  title: "Single",
  type: "single_choice",
  allowMultiple: false,
  options: [opt("a"), opt("b")],
};
const multi: QuizQuestion = {
  ...base,
  id: "q-multi",
  title: "Multi",
  type: "multiple_choice",
  allowMultiple: true,
  options: [opt("a"), opt("b"), opt("c")],
  required: false,
};
const text: QuizQuestion = {
  ...base,
  id: "q-text",
  title: "Text",
  type: "text",
  inputType: "single_line",
  characterLimit: 5,
};
const numeric: QuizQuestion = {
  ...base,
  id: "q-num",
  title: "Numeric",
  type: "numeric",
  min: 1,
  max: 10,
  allowDecimals: false,
};
const slider: QuizQuestion = {
  ...base,
  id: "q-slider",
  title: "Slider",
  type: "sliding_scale",
  min: 0,
  max: 100,
  start: 50,
  labels: { left: null, center: null, right: null },
  tooltip: { show: true, format: "actual" },
};
const all = [single, multi, text, numeric, slider];

function form(entries: Array<[string, string]>) {
  const fd = new FormData();
  for (const [k, v] of entries) fd.append(k, v);
  return fd;
}

describe("readQuizAnswers", () => {
  it("maps each control name to the matching answer shape", () => {
    const answers = readQuizAnswers(
      all,
      form([
        ["q-single", "b"],
        ["q-multi", "a"],
        ["q-multi", "c"],
        ["q-text", "  hi  "],
        ["q-num", "7"],
        ["q-slider", "42"],
      ]),
    );
    expect(answers).toEqual({
      "q-single": { type: "single_choice", optionId: "b" },
      "q-multi": { type: "multiple_choice", optionIds: ["a", "c"] },
      "q-text": { type: "text", value: "hi" },
      "q-num": { type: "numeric", value: 7 },
      "q-slider": { type: "sliding_scale", value: 42 },
    });
  });

  it("omits unanswered, blank and unparsable controls", () => {
    const answers = readQuizAnswers(
      all,
      form([
        ["q-text", "   "],
        ["q-num", "abc"],
      ]),
    );
    expect(answers).toEqual({});
  });
});

describe("validateQuizAnswer", () => {
  it("requires an answer only when the question is required", () => {
    expect(validateQuizAnswer(single, undefined)[0]?.code).toBe("required");
    expect(validateQuizAnswer(multi, undefined)).toEqual([]);
  });

  it("rejects an answer whose type does not match the question", () => {
    const [i] = validateQuizAnswer(single, { type: "text", value: "a" });
    expect(i?.code).toBe("invalid");
  });

  it("rejects unknown and duplicate options", () => {
    expect(
      validateQuizAnswer(single, { type: "single_choice", optionId: "zzz" })[0]
        ?.code,
    ).toBe("unknown_option");
    expect(
      validateQuizAnswer(multi, { type: "multiple_choice", optionIds: ["a", "a"] })[0]
        ?.code,
    ).toBe("duplicate");
  });

  it("enforces text length, numeric integer-ness and ranges", () => {
    expect(
      validateQuizAnswer(text, { type: "text", value: "toolong" })[0]?.code,
    ).toBe("too_long");
    expect(
      validateQuizAnswer(numeric, { type: "numeric", value: 2.5 })[0]?.code,
    ).toBe("invalid");
    expect(
      validateQuizAnswer(numeric, { type: "numeric", value: 11 })[0]?.code,
    ).toBe("out_of_range");
    expect(
      validateQuizAnswer(slider, { type: "sliding_scale", value: -1 })[0]?.code,
    ).toBe("out_of_range");
    expect(
      validateQuizAnswer(slider, { type: "sliding_scale", value: NaN })[0]?.code,
    ).toBe("invalid");
  });

  it("treats untrusted malformed shapes as invalid, never throws", () => {
    expect(validateQuizAnswer(single, "a")[0]?.code).toBe("invalid");
    expect(validateQuizAnswer(multi, { type: "multiple_choice", optionIds: "a" })[0]?.code).toBe("invalid");
    expect(validateQuizAnswer(text, { type: "text", value: 5 })[0]?.code).toBe("invalid");
  });
});

describe("validateQuizAnswers", () => {
  it("returns cleaned answers, dropping unknown keys and empty optional ones", () => {
    const result = validateQuizAnswers(all, {
      "q-single": { type: "single_choice", optionId: "a" },
      "q-multi": { type: "multiple_choice", optionIds: [] },
      "q-text": { type: "text", value: "ok" },
      "q-num": { type: "numeric", value: 3 },
      "q-slider": { type: "sliding_scale", value: 10 },
      "not-a-question": { type: "text", value: "x" },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.keys(result.answers).sort()).toEqual(
        ["q-num", "q-single", "q-slider", "q-text"].sort(),
      );
    }
  });

  it("collects an issue per failing question", () => {
    const result = validateQuizAnswers(all, { "q-text": { type: "text", value: "toolong" } });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.map((i) => i.questionId).sort()).toEqual(
        ["q-num", "q-single", "q-slider", "q-text"].sort(),
      );
    }
  });

  it("tolerates a non-object payload", () => {
    expect(validateQuizAnswers(all, null).ok).toBe(false);
    expect(validateQuizAnswers([multi], null)).toEqual({ ok: true, answers: {} });
  });
});

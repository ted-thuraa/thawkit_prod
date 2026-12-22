// Merge tags in stored data: detection, the component guard, and how the
// existing CMS-variable rails treat them (not CMS bindings, inline-editable,
// resolved from the canvas's merged data, labelled without a field lookup).

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  containsResultBinding,
  isMergeTagVariable,
  textUsesMergeTags,
} from "@/lib/merge-tags/binding";
import {
  getVariableLabel,
  resolveFieldFromSources,
} from "@/lib/cms-variables-utils";
import {
  getCmsFieldBinding,
  getSoleCmsFieldBinding,
  hasComponentOrVariable,
} from "@/lib/tiptap-utils";
import { renderRichText } from "@/lib/text-format-utils";
import type { DynamicRichTextVariable, FieldVariable } from "@/types/funnel";

const TAG: FieldVariable = {
  type: "field",
  data: {
    field_id: "lead.first_name",
    field_type: "text",
    relationships: [],
    source: "result",
  },
};

const CMS: FieldVariable = {
  type: "field",
  data: {
    field_id: "3b1c2f0e-0000-4000-8000-000000000000",
    field_type: "text",
    relationships: [],
    source: "page",
  },
};

const node = (variable: FieldVariable, label = "First name") => ({
  type: "dynamicVariable",
  attrs: { variable, label },
});

const doc = (...inline: unknown[]) => ({
  type: "doc",
  content: [{ type: "paragraph", content: inline }],
});

const richText = (content: object): DynamicRichTextVariable => ({
  type: "dynamic_rich_text",
  data: { content },
});

describe("detection", () => {
  it("isMergeTagVariable", () => {
    expect(isMergeTagVariable(TAG)).toBe(true);
    expect(isMergeTagVariable(CMS)).toBe(false);
    expect(isMergeTagVariable({ type: "field", data: { source: "result", field_id: "" } })).toBe(false);
    expect(isMergeTagVariable(null)).toBe(false);
  });

  it("textUsesMergeTags: rich text and legacy inline-variable strings", () => {
    expect(textUsesMergeTags(richText(doc({ type: "text", text: "Hi " }, node(TAG))))).toBe(true);
    expect(textUsesMergeTags(richText(doc(node(CMS))))).toBe(false);
    expect(
      textUsesMergeTags({
        type: "dynamic_text",
        data: {
          content: `Hi <ycode-inline-variable>${JSON.stringify(TAG)}</ycode-inline-variable>`,
        },
      }),
    ).toBe(true);
    expect(textUsesMergeTags(undefined)).toBe(false);
  });

  it("containsResultBinding: merge tags or personalization anywhere in a tree", () => {
    const layer = (extra: object) => ({
      id: "l1",
      name: "section",
      children: [{ id: "l2", name: "text", variables: { text: richText(doc(node(TAG))) }, ...extra }],
    });
    expect(containsResultBinding(layer({}))).toBe(true);
    expect(
      containsResultBinding({
        id: "s1",
        name: "section",
        personalization: { visibility: { mode: "everyone" } },
      }),
    ).toBe(true);
    expect(
      containsResultBinding({ id: "t", name: "text", variables: { text: richText(doc(node(CMS))) } }),
    ).toBe(false);
    expect(containsResultBinding(null)).toBe(false);
  });
});

describe("existing variable rails", () => {
  it("a merge tag is not a CMS field binding", () => {
    expect(getCmsFieldBinding(doc(node(TAG)))).toBeNull();
    expect(getSoleCmsFieldBinding(doc(node(TAG)))).toBeNull();
    expect(getCmsFieldBinding(doc(node(TAG), node(CMS)))?.field_id).toBe(CMS.data.field_id);
  });

  it("text with merge tags stays inline-editable; CMS variables still go to the sheet", () => {
    expect(hasComponentOrVariable(doc(node(TAG)))).toBe(false);
    expect(hasComponentOrVariable(doc(node(TAG), node(CMS)))).toBe(true);
  });

  it("labels come from the key, never '[Deleted Field]'", () => {
    expect(getVariableLabel(TAG, [])).toBe("First name");
    expect(
      getVariableLabel({ ...TAG, data: { ...TAG.data, field_id: "score.overall.tier" } }),
    ).toBe("Overall · Tier");
  });

  it("resolves from the text's own data, never page data", () => {
    expect(resolveFieldFromSources("lead.first_name", "result", { "lead.first_name": "John" })).toBe(
      "John",
    );
    expect(
      resolveFieldFromSources("lead.first_name", "result", undefined, { "lead.first_name": "Page" }),
    ).toBeUndefined();
  });

  it("renders the sample value through the real text renderer", () => {
    const content = doc({ type: "text", text: "Hi " }, node(TAG), { type: "text", text: "!" });
    const html = renderToStaticMarkup(
      createElement("div", null, renderRichText(richText(content), { "lead.first_name": "John" })),
    );
    expect(html).toContain("Hi John!");
    // Without the sample values the tag renders empty (published pages, for now).
    const empty = renderToStaticMarkup(createElement("div", null, renderRichText(richText(content))));
    expect(empty).toContain("Hi !");
  });

  it("on the editor canvas, a tag with nothing to show keeps its label", () => {
    const content = doc({ type: "text", text: "Hi " }, node(TAG, "Budget? · Answer"));
    const html = renderToStaticMarkup(
      createElement(
        "div",
        null,
        renderRichText(richText(content), {}, undefined, undefined, false, /* isEditMode */ true),
      ),
    );
    expect(html).toContain("Hi {Budget? · Answer}");
    // CMS variables are untouched: empty as before.
    const cms = renderToStaticMarkup(
      createElement(
        "div",
        null,
        renderRichText(richText(doc({ type: "text", text: "A" }, node(CMS, "Name"))), {}, undefined, undefined, false, true),
      ),
    );
    expect(cms).not.toContain("{Name}");
  });
});

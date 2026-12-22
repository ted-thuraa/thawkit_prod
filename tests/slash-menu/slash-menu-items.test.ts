// @vitest-environment jsdom
//
// The slash menu's item rules: which items each text element is offered,
// how search ranks them, and what running one does to the editor document
// and the layer. Uses a real Tiptap editor for the document-level checks.

import { afterEach, describe, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/core";
import Document from "@tiptap/extension-document";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import Heading from "@tiptap/extension-heading";
import BulletList from "@tiptap/extension-bullet-list";
import OrderedList from "@tiptap/extension-ordered-list";
import ListItem from "@tiptap/extension-list-item";
import Blockquote from "@tiptap/extension-blockquote";
import Code from "@tiptap/extension-code";
import History from "@tiptap/extension-history";
import HorizontalRule from "@tiptap/extension-horizontal-rule";
import {
  RichTextTable,
  RichTextTableRow,
  RichTextTableCell,
  RichTextTableHeader,
} from "@/lib/tiptap-extensions/rich-text-table";
import { RichTextImage } from "@/lib/tiptap-extensions/rich-text-image";
import { RichTextComponent } from "@/lib/tiptap-extensions/rich-text-component";
import { DynamicVariable } from "@/lib/tiptap-extensions/dynamic-variable";
import { buildMergeTagCatalog } from "@/lib/merge-tags/catalog";
import {
  buildMergeTagSlashItems,
  filterSlashMenuItems,
  getAvailableSlashMenuItems,
  getRichTextSlashMenuContext,
  getSlashMenuContext,
  hasSlashMenuItems,
  isSlashMenuItemCurrent,
  runSlashMenuItem,
  SLASH_MENU_ITEMS,
  type SlashMenuContext,
  type SlashMenuItem,
} from "@/lib/editor/slash-menu-items";
import { buildTextTypeUpdate, getLayerTextType } from "@/lib/layer-utils";
import type { Layer } from "@/types/funnel";

// ─── Helpers ─────────────────────────────────────────────────────────────────

const textLayer = (overrides: Partial<Layer> = {}): Layer =>
  ({ id: "layer-1", name: "text", settings: { tag: "p" }, ...overrides }) as Layer;

const headingLayer = (tag = "h2", overrides: Partial<Layer> = {}): Layer =>
  ({ id: "layer-1", name: "heading", settings: { tag }, ...overrides }) as Layer;

/** Inline text, e.g. a button caption. */
const inlineLayer = (): Layer => textLayer({ settings: { tag: "span" } });

const ids = (items: SlashMenuItem[]) => items.map((item) => item.id);
const item = (id: string) => SLASH_MENU_ITEMS.find((i) => i.id === id)!;

const ALL = [...SLASH_MENU_ITEMS];

const editors: Editor[] = [];
afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

function createEditor(content: string): Editor {
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: [
      Document,
      Paragraph,
      Text,
      Heading,
      BulletList,
      OrderedList,
      ListItem,
      Blockquote,
      Code,
      History,
    ],
    content,
  });
  editors.push(editor);
  return editor;
}

/** Put the caret right after the typed "/query" and return its range. */
function caretAfter(editor: Editor, typed: string) {
  let range: { from: number; to: number } | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (range || !node.isText || !node.text) return;
    const index = node.text.indexOf(typed);
    if (index >= 0) range = { from: pos + index, to: pos + index + typed.length };
  });
  if (!range) throw new Error(`"${typed}" not found`);
  editor.commands.setTextSelection((range as { to: number }).to);
  return range as { from: number; to: number };
}

function run(
  editor: Editor,
  layer: Layer,
  itemId: string,
  typed: string,
) {
  const onLayerUpdate = vi.fn();
  const range = caretAfter(editor, typed);
  runSlashMenuItem(item(itemId), { editor, range, layer, onLayerUpdate });
  return onLayerUpdate;
}

// ─── Availability ────────────────────────────────────────────────────────────

describe("which items each element is offered", () => {
  it("paragraph text: text types, lists and quote", () => {
    const editor = createEditor("<p>Hello</p>");
    const context = getSlashMenuContext(textLayer(), editor.state);
    expect(ids(getAvailableSlashMenuItems(context))).toEqual([
      "paragraph",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "bulletList",
      "orderedList",
      "blockquote",
    ]);
  });

  it("headings: text types only (a heading can't hold a list or quote)", () => {
    const editor = createEditor("<p>Title</p>");
    const context = getSlashMenuContext(headingLayer("h1"), editor.state);
    expect(ids(getAvailableSlashMenuItems(context))).toEqual([
      "paragraph",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
    ]);
  });

  it("paragraph text that holds a list: no heading items", () => {
    const editor = createEditor("<p>Intro</p><ul><li><p>One</p></li></ul>");
    const context = getSlashMenuContext(textLayer(), editor.state);
    expect(ids(getAvailableSlashMenuItems(context))).toEqual([
      "paragraph",
      "bulletList",
      "orderedList",
      "blockquote",
    ]);
  });

  it("inline text (e.g. a button caption): nothing, so the menu stays closed", () => {
    const editor = createEditor("<p>Buy now</p>");
    const context = getSlashMenuContext(inlineLayer(), editor.state);
    expect(getAvailableSlashMenuItems(context)).toEqual([]);
    expect(hasSlashMenuItems(context)).toBe(false);
  });

  it("no layer: nothing", () => {
    const editor = createEditor("<p>x</p>");
    expect(getSlashMenuContext(null, editor.state)).toBeNull();
    expect(hasSlashMenuItems(null)).toBe(false);
  });
});

describe("cursor context", () => {
  it("reads the innermost list and quote around the cursor", () => {
    const editor = createEditor(
      "<blockquote><ul><li><p>Outer</p><ol><li><p>Inner</p></li></ol></li></ul></blockquote>",
    );
    caretAfter(editor, "Inner");
    const context = getSlashMenuContext(textLayer(), editor.state)!;
    expect(context.activeList).toBe("orderedList");
    expect(context.inBlockquote).toBe(true);
    // The text holds a list, so it can't become a heading layer.
    expect(context.headingsAllowed).toBe(false);
  });

  it("marks the current state with a check", () => {
    const base: SlashMenuContext = {
      textTypeTarget: "layer",
      textType: "p",
      headingsAllowed: false,
      blockContentAllowed: true,
      activeList: "bulletList",
      inBlockquote: false,
      insertable: [],
    };
    expect(isSlashMenuItemCurrent(item("bulletList"), base)).toBe(true);
    expect(isSlashMenuItemCurrent(item("orderedList"), base)).toBe(false);
    // Inside a list, "Paragraph" would still change something.
    expect(isSlashMenuItemCurrent(item("paragraph"), base)).toBe(false);
    expect(
      isSlashMenuItemCurrent(item("paragraph"), { ...base, activeList: null }),
    ).toBe(true);
    expect(
      isSlashMenuItemCurrent(item("h2"), { ...base, textType: "h2" }),
    ).toBe(true);
  });
});

// ─── Search ──────────────────────────────────────────────────────────────────

describe("filterSlashMenuItems", () => {
  it("browsing lists everything except search-only H4-H6, in menu order", () => {
    expect(ids(filterSlashMenuItems(ALL, ""))).toEqual([
      "paragraph",
      "h1",
      "h2",
      "h3",
      "bulletList",
      "orderedList",
      "blockquote",
      "divider",
      "table",
      "image",
      "component",
    ]);
    expect(ids(filterSlashMenuItems(ALL, "  "))).toHaveLength(11);
  });

  it.each([
    ["h4", ["h4"]],
    ["h2", ["h2"]],
    ["heading2", ["h2"]],
    // Exact alias first, then H2 through its "subtitle" alias.
    ["title", ["h1", "h2"]],
    // Headings by label, then Divider by its "hr" alias.
    ["h", ["h1", "h2", "h3", "h4", "h5", "h6", "divider"]],
    ["HEAD", ["h1", "h2", "h3", "h4", "h5", "h6"]],
    ["eading", ["h1", "h2", "h3", "h4", "h5", "h6"]],
    ["list", ["bulletList", "orderedList"]],
    ["num", ["orderedList"]],
    ["ol", ["orderedList"]],
    ["ul", ["bulletList"]],
    ["q", ["blockquote"]],
    ["bq", ["blockquote"]],
    // Paragraph by label, then Image by its "picture"/"photo" aliases.
    ["p", ["paragraph", "image"]],
    ["text", ["paragraph"]],
    ["hr", ["divider"]],
    ["line", ["divider"]],
    ["li", ["bulletList", "orderedList", "divider"]],
    ["tab", ["table"]],
    ["img", ["image"]],
    ["photo", ["image"]],
    ["comp", ["component"]],
    ["zzz", []],
  ])("%s -> %j", (query, expected) => {
    expect(ids(filterSlashMenuItems(ALL, query))).toEqual(expected);
  });

  it("ranks best match first: label prefix before alias prefix", () => {
    // "Bulleted list" starts with b; "body" and "blockquote" are aliases.
    expect(ids(filterSlashMenuItems(ALL, "b"))).toEqual([
      "bulletList",
      "paragraph",
      "blockquote",
    ]);
  });

  it("single characters don't match mid-word", () => {
    // "Paragraph" contains an "h", but "/h" should mean headings.
    expect(ids(filterSlashMenuItems(ALL, "h"))).not.toContain("paragraph");
  });

  it("only filters what it is given (availability is applied first)", () => {
    const headingOnly = getAvailableSlashMenuItems({
      textTypeTarget: "layer",
      textType: "h1",
      headingsAllowed: true,
      blockContentAllowed: false,
      activeList: null,
      inBlockquote: false,
      insertable: [],
    });
    expect(ids(filterSlashMenuItems(headingOnly, "list"))).toEqual([]);
  });
});

// ─── Text type rules (shared with the selection toolbar) ─────────────────────

describe("text type", () => {
  it("reads the layer's text type", () => {
    expect(getLayerTextType(textLayer())).toBe("p");
    expect(getLayerTextType(headingLayer("h3"))).toBe("h3");
    expect(getLayerTextType(inlineLayer())).toBeNull();
    expect(getLayerTextType(null)).toBeNull();
  });

  it("builds the layer update for each switch", () => {
    expect(buildTextTypeUpdate(textLayer(), "h3")).toEqual({
      name: "heading",
      settings: { tag: "h3" },
    });
    expect(buildTextTypeUpdate(headingLayer("h2"), "p")).toEqual({
      name: "text",
      settings: { tag: "p" },
    });
    expect(buildTextTypeUpdate(headingLayer("h2"), "h4")).toEqual({
      settings: { tag: "h4" },
    });
  });

  it("changes nothing when the type is the same or the layer has none", () => {
    expect(buildTextTypeUpdate(textLayer(), "p")).toBeNull();
    expect(buildTextTypeUpdate(headingLayer("h2"), "h2")).toBeNull();
    expect(buildTextTypeUpdate(inlineLayer(), "h1")).toBeNull();
  });

  it("drops an auto-assigned label so the layer shows its text again", () => {
    const update = buildTextTypeUpdate(textLayer({ customName: "Text" }), "h1");
    expect(update).toHaveProperty("customName", undefined);
    const custom = buildTextTypeUpdate(textLayer({ customName: "Hero" }), "h1");
    expect(custom).not.toHaveProperty("customName");
  });
});

// ─── Running an item ─────────────────────────────────────────────────────────

describe("runSlashMenuItem", () => {
  it("turns the block into a bulleted list and removes the /query", () => {
    const editor = createEditor("<p>Intro /ul</p>");
    run(editor, textLayer(), "bulletList", "/ul");
    expect(editor.getHTML()).toBe("<ul><li><p>Intro </p></li></ul>");
  });

  it("sets rather than toggles: a list stays a list", () => {
    const editor = createEditor("<ul><li><p>Item /bullet</p></li></ul>");
    run(editor, textLayer(), "bulletList", "/bullet");
    expect(editor.getHTML()).toBe("<ul><li><p>Item </p></li></ul>");
  });

  it("converts a bulleted list into a numbered one", () => {
    const editor = createEditor("<ul><li><p>Item /ol</p></li></ul>");
    run(editor, textLayer(), "orderedList", "/ol");
    expect(editor.getHTML()).toBe("<ol><li><p>Item </p></li></ol>");
  });

  it("wraps the block in a quote", () => {
    const editor = createEditor("<p>Said /quote</p>");
    run(editor, textLayer(), "blockquote", "/quote");
    expect(editor.getHTML()).toBe("<blockquote><p>Said </p></blockquote>");
  });

  it("Paragraph lifts the block out of a list without touching the layer", () => {
    const editor = createEditor("<ul><li><p>Item /p</p></li></ul>");
    const onLayerUpdate = run(editor, textLayer(), "paragraph", "/p");
    expect(editor.getHTML()).toBe("<p>Item </p>");
    expect(onLayerUpdate).not.toHaveBeenCalled();
  });

  it("a heading item changes the layer's text type", () => {
    const editor = createEditor("<p>Welcome /h2</p>");
    const onLayerUpdate = run(editor, textLayer(), "h2", "/h2");
    expect(editor.getHTML()).toBe("<p>Welcome </p>");
    expect(onLayerUpdate).toHaveBeenCalledWith("layer-1", {
      name: "heading",
      settings: { tag: "h2" },
    });
  });

  it("Paragraph turns a heading layer back into text", () => {
    const editor = createEditor("<p>Welcome /text</p>");
    const onLayerUpdate = run(editor, headingLayer("h1"), "paragraph", "/text");
    expect(onLayerUpdate).toHaveBeenCalledWith("layer-1", {
      name: "text",
      settings: { tag: "p" },
    });
  });

  it("one undo brings the /query back", () => {
    const editor = createEditor("<p>Intro /ul</p>");
    run(editor, textLayer(), "bulletList", "/ul");
    editor.commands.undo();
    expect(editor.getHTML()).toBe("<p>Intro /ul</p>");
  });
});

// ─── Rich-text sheet editor ──────────────────────────────────────────────────

/** The sheet editor's block schema (RichTextEditor with formatting). */
function createRichTextEditor(content: string, { tables = true } = {}): Editor {
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: [
      Document,
      Paragraph,
      Text,
      Heading,
      BulletList,
      OrderedList,
      ListItem,
      Blockquote,
      Code,
      History,
      HorizontalRule,
      RichTextImage,
      RichTextComponent,
      ...(tables
        ? [RichTextTable, RichTextTableRow, RichTextTableCell, RichTextTableHeader]
        : []),
    ],
    content,
  });
  editors.push(editor);
  return editor;
}

function runRichText(editor: Editor, itemId: string, typed: string) {
  const onPickImage = vi.fn();
  const onPickComponent = vi.fn();
  const range = caretAfter(editor, typed);
  runSlashMenuItem(item(itemId), { editor, range, onPickImage, onPickComponent });
  return { onPickImage, onPickComponent };
}

describe("rich text: which items are offered", () => {
  it("everything: text types for the block, lists, quote and inserts", () => {
    const editor = createRichTextEditor("<p>Hello</p>");
    const context = getRichTextSlashMenuContext(editor.state);
    expect(context.textTypeTarget).toBe("block");
    expect(ids(filterSlashMenuItems(getAvailableSlashMenuItems(context), ""))).toEqual([
      "paragraph",
      "h1",
      "h2",
      "h3",
      "bulletList",
      "orderedList",
      "blockquote",
      "divider",
      "table",
      "image",
      "component",
    ]);
  });

  it("headings stay available next to lists (unlike a canvas text layer)", () => {
    const editor = createRichTextEditor("<ul><li><p>One</p></li></ul>");
    caretAfter(editor, "One");
    const context = getRichTextSlashMenuContext(editor.state);
    expect(ids(getAvailableSlashMenuItems(context))).toContain("h2");
  });

  it("reads the cursor block's text type", () => {
    const editor = createRichTextEditor("<h3>Title</h3><p>Body</p>");
    caretAfter(editor, "Title");
    const context = getRichTextSlashMenuContext(editor.state);
    expect(context.textType).toBe("h3");
    expect(isSlashMenuItemCurrent(item("h3"), context)).toBe(true);
    expect(isSlashMenuItemCurrent(item("paragraph"), context)).toBe(false);
  });

  it("no Table inside a table", () => {
    const editor = createRichTextEditor(
      "<table><tbody><tr><td><p>Cell</p></td></tr></tbody></table>",
    );
    caretAfter(editor, "Cell");
    const context = getRichTextSlashMenuContext(editor.state);
    expect(context.insertable).not.toContain("table");
    expect(context.insertable).toContain("divider");
  });

  it("only offers inserts the editor's schema has", () => {
    const editor = createRichTextEditor("<p>Hello</p>", { tables: false });
    const context = getRichTextSlashMenuContext(editor.state);
    expect(context.insertable).toEqual(["divider", "image", "component"]);
  });
});

describe("rich text: running an item", () => {
  it("a heading item changes the block, not a layer", () => {
    const editor = createRichTextEditor("<p>Intro</p><p>Welcome /h2</p>");
    runRichText(editor, "h2", "/h2");
    expect(editor.getHTML()).toBe("<p>Intro</p><h2>Welcome </h2>");
  });

  it("a heading item lifts the line out of a list", () => {
    const editor = createRichTextEditor("<ul><li><p>Item /h3</p></li></ul>");
    runRichText(editor, "h3", "/h3");
    expect(editor.getHTML()).toBe("<h3>Item </h3>");
  });

  it("Paragraph turns a heading back into text", () => {
    const editor = createRichTextEditor("<h1>Title /p</h1>");
    runRichText(editor, "paragraph", "/p");
    expect(editor.getHTML()).toBe("<p>Title </p>");
  });

  it("picking the current heading only removes the /query", () => {
    const editor = createRichTextEditor(
      "<blockquote><h2>Quoted /h2</h2></blockquote>",
    );
    runRichText(editor, "h2", "/h2");
    expect(editor.getHTML()).toBe("<blockquote><h2>Quoted </h2></blockquote>");
  });

  it("a list item turns a heading into a list of text", () => {
    const editor = createRichTextEditor("<h2>Title /ul</h2>");
    runRichText(editor, "bulletList", "/ul");
    expect(editor.getHTML()).toBe("<ul><li><p>Title </p></li></ul>");
  });

  it("Divider replaces an empty line and leaves a line to keep typing on", () => {
    const editor = createRichTextEditor("<p>Above</p><p>/hr</p>");
    runRichText(editor, "divider", "/hr");
    expect(editor.getHTML()).toBe("<p>Above</p><hr><p></p>");
    expect(editor.state.selection.$from.parent.type.name).toBe("paragraph");
  });

  it("Table goes in after the text and puts the cursor in its first cell", () => {
    const editor = createRichTextEditor("<p>Intro /table</p>");
    runRichText(editor, "table", "/table");
    const json = editor.getJSON();
    expect(json.content?.map((node) => node.type)).toEqual(["paragraph", "table"]);
    expect(json.content?.[0].content?.[0].text).toBe("Intro ");
    const rows = json.content?.[1].content ?? [];
    expect(rows).toHaveLength(3);
    expect(rows[0].content?.map((cell) => cell.type)).toEqual([
      "tableHeader",
      "tableHeader",
      "tableHeader",
    ]);
    const { $from } = editor.state.selection;
    expect($from.node($from.depth - 1).type.name).toBe("tableHeader");
  });

  it("Image and Component remove the /query and open their picker", () => {
    const editor = createRichTextEditor("<p>Look /img</p><p>Use /comp</p>");
    const image = runRichText(editor, "image", "/img");
    expect(image.onPickImage).toHaveBeenCalledTimes(1);
    const component = runRichText(editor, "component", "/comp");
    expect(component.onPickComponent).toHaveBeenCalledTimes(1);
    expect(editor.getHTML()).toBe("<p>Look </p><p>Use </p>");
  });

  it("one undo brings the /query back after an insert", () => {
    const editor = createRichTextEditor("<p>Above</p><p>/hr</p>");
    runRichText(editor, "divider", "/hr");
    editor.commands.undo();
    expect(editor.getHTML()).toBe("<p>Above</p><p>/hr</p>");
  });
});

// ─── Merge tags (result pages, canvas editor) ────────────────────────────────

const CATALOG = buildMergeTagCatalog({
  questions: [],
  categories: [{ id: "cat-a", name: "Marketing", excluded: false }],
  maxPoints: { overall: 10, categories: { "cat-a": 10 } },
  tiers: [
    { id: "tier_low", label: "Low", color: "#ef4444", from: 0, to: 39 },
    { id: "tier_high", label: "High", color: "#22c55e", from: 40, to: 100 },
  ],
  scores: { overall: 60, categories: { "cat-a": 70 } },
  funnelName: "Scorecard",
  pages: [],
  baseUrl: "https://scorecard.thawkit.com",
  completedAt: new Date("2026-03-26T09:38:00Z"),
});
const TAG_ITEMS = buildMergeTagSlashItems(CATALOG);

function createTagEditor(content: string): Editor {
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: [Document, Paragraph, Text, History, DynamicVariable],
    content,
  });
  editors.push(editor);
  return editor;
}

describe("merge tags in the slash menu", () => {
  it("nothing without a catalog", () => {
    expect(buildMergeTagSlashItems(null)).toEqual([]);
  });

  it("browsing shows only 'Merge tag'; searching finds tags by name", () => {
    const editor = createEditor("<p>Hello</p>");
    const context = {
      ...getSlashMenuContext(textLayer(), editor.state)!,
      extraItems: TAG_ITEMS,
    };
    const available = getAvailableSlashMenuItems(context);
    expect(ids(filterSlashMenuItems(available, "")).slice(-1)).toEqual([
      "mergeTagPicker",
    ]);
    const first = filterSlashMenuItems(available, "first");
    expect(first[0].id).toBe("mergeTag:lead.first_name");
    expect(first[0].detail).toBe("John");
    expect(ids(filterSlashMenuItems(available, "tier"))).toEqual([
      "mergeTag:score.overall.tier",
      "mergeTag:score.category.cat-a.tier",
    ]);
  });

  it("inline text (a button label) gets merge tags only", () => {
    const editor = createEditor("<p>Buy</p>");
    const context = {
      ...getSlashMenuContext(inlineLayer(), editor.state)!,
      extraItems: TAG_ITEMS,
    };
    expect(ids(filterSlashMenuItems(getAvailableSlashMenuItems(context), ""))).toEqual([
      "mergeTagPicker",
    ]);
  });

  it("inserts the tag in place of the /query, followed by a space", () => {
    const editor = createTagEditor("<p>Hi /first</p>");
    const range = caretAfter(editor, "/first");
    const tag = TAG_ITEMS.find((i) => i.id === "mergeTag:lead.first_name")!;
    runSlashMenuItem(tag, { editor, range, layer: textLayer(), onLayerUpdate: vi.fn() });
    const paragraph = editor.getJSON().content![0];
    expect(paragraph.content).toEqual([
      { type: "text", text: "Hi " },
      {
        type: "dynamicVariable",
        attrs: {
          label: "First name",
          variable: {
            type: "field",
            data: {
              field_id: "lead.first_name",
              field_type: "text",
              relationships: [],
              source: "result",
            },
          },
        },
      },
      { type: "text", text: " " },
    ]);
    // One undo brings the /query back.
    editor.commands.undo();
    expect(editor.getText()).toBe("Hi /first");
  });

  it("no extra space when one already follows", () => {
    const editor = createTagEditor("<p>Hi /first there</p>");
    const range = caretAfter(editor, "/first");
    const tag = TAG_ITEMS.find((i) => i.id === "mergeTag:lead.first_name")!;
    runSlashMenuItem(tag, { editor, range, layer: textLayer(), onLayerUpdate: vi.fn() });
    const nodes = editor.getJSON().content![0].content!;
    expect(nodes.map((n) => n.type)).toEqual(["text", "dynamicVariable", "text"]);
    expect(nodes[2].text).toBe(" there");
  });

  it("no space before punctuation", () => {
    // A comma right after the "/query": the tag sits flush against it.
    const editor = createTagEditor("<p>Hi /first</p>");
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, ", welcome");
    const range = caretAfter(editor, "/first");
    const tag = TAG_ITEMS.find((i) => i.id === "mergeTag:lead.first_name")!;
    runSlashMenuItem(tag, { editor, range, layer: textLayer(), onLayerUpdate: vi.fn() });
    const nodes = editor.getJSON().content![0].content!;
    expect(nodes.map((n) => n.text ?? "{tag}").join("")).toBe("Hi {tag}, welcome");
  });

  it("'Merge tag' removes the /query and opens the picker", () => {
    const editor = createTagEditor("<p>Hi /tag</p>");
    const range = caretAfter(editor, "/tag");
    const onOpenMergeTagPicker = vi.fn();
    runSlashMenuItem(TAG_ITEMS[0], {
      editor,
      range,
      layer: textLayer(),
      onLayerUpdate: vi.fn(),
      onOpenMergeTagPicker,
    });
    expect(editor.getText()).toBe("Hi ");
    expect(onOpenMergeTagPicker).toHaveBeenCalledTimes(1);
  });
});

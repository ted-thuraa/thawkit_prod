/**
 * Slash menu items
 *
 * What the "/" menu offers, when each item applies, how search ranks them,
 * and what choosing one does. Two editors use it:
 *
 * Inline canvas editor (Text, Heading and inline text layers)
 * - Text type (Paragraph, Heading 1-6) is a property of the *layer*, the same
 *   switch as the selection toolbar's "P" menu: heading blocks inside a
 *   text/heading layer are flattened away at render time.
 * - Lists and quote are blocks inside the text, and only paragraph text can
 *   hold them (see `NO_BLOCK_CONTENT_TAGS`).
 * - Inline text (button captions, labels) has neither, so the menu doesn't
 *   open there at all.
 *
 * On a result page the canvas editor also gets a "Dynamic data" group: a
 * "Merge tag" item that opens the `{ }` picker, and every merge tag by name
 * when searching (`buildMergeTagSlashItems`). This works in inline text too.
 *
 * Rich-text sheet editor (Rich Text layers, CMS rich-text fields, globals)
 * - Text type applies to the current *block*, like the sheet toolbar's
 *   Paragraph / Heading select.
 * - Lists and quote as on the canvas, plus an Insert group (Divider, Table,
 *   Image, Component) for the blocks the sheet toolbar can insert.
 *
 * Apart from `runSlashMenuItem`, which calls editor commands, this module only
 * reads data, so availability and ranking can be unit-tested.
 */

import type { Editor, Range } from "@tiptap/core";
import type { EditorState } from "@tiptap/pm/state";
import type { Layer } from "@/types/funnel";
import {
  createMergeTagVariable,
  type MergeTag,
  type MergeTagCatalog,
} from "@/lib/merge-tags/catalog";
import {
  buildTextTypeUpdate,
  canLayerHoldBlockContent,
  getLayerTextType,
  TEXT_TYPE_LABELS,
  type TextTypeTag,
} from "@/lib/layer-utils";

// ─── Types ───────────────────────────────────────────────────────────────────

export type SlashMenuGroup = "textType" | "blocks" | "insert" | "dynamicData";

export const SLASH_MENU_GROUP_LABELS: Record<SlashMenuGroup, string> = {
  textType: "Text type",
  blocks: "Lists & quote",
  insert: "Insert",
  dynamicData: "Dynamic data",
};

export type SlashMenuBlock = "bulletList" | "orderedList" | "blockquote";

/** Blocks the rich-text editor can insert. */
export type SlashMenuInsert = "divider" | "table" | "image" | "component";

/** The editor node each insert creates (it must be in the schema). */
const INSERT_NODE_TYPES: Record<SlashMenuInsert, string> = {
  divider: "horizontalRule",
  table: "table",
  image: "richTextImage",
  component: "richTextComponent",
};

const INSERTS = Object.keys(INSERT_NODE_TYPES) as SlashMenuInsert[];

export type SlashMenuAction =
  | { type: "textType"; tag: TextTypeTag }
  | { type: "block"; block: SlashMenuBlock }
  | { type: "insert"; insert: SlashMenuInsert }
  /** Result pages: insert this merge tag. */
  | { type: "mergeTag"; tag: MergeTag }
  /** Result pages: open the `{ }` merge-tag picker. */
  | { type: "mergeTagPicker" };

/** Icon keys; the menu maps them to icon components. */
export type SlashMenuIcon =
  | "paragraph"
  | "heading1"
  | "heading2"
  | "heading3"
  | "heading4"
  | "heading5"
  | "heading6"
  | "bulletList"
  | "orderedList"
  | "quote"
  | "divider"
  | "table"
  | "image"
  | "component"
  | "mergeTag";

export interface SlashMenuItem {
  id: string;
  label: string;
  group: SlashMenuGroup;
  icon: SlashMenuIcon;
  /** Extra search terms (abbreviations, synonyms), lower case. */
  aliases: readonly string[];
  /** Left out while browsing; listed only when a search matches it. */
  searchOnly?: boolean;
  /** Muted text after the label (a merge tag's sample value). */
  detail?: string;
  action: SlashMenuAction;
}

/** What the edited element and the cursor allow. */
export interface SlashMenuContext {
  /**
   * What a text type item changes: the whole edited layer (canvas) or the
   * block at the cursor (rich text).
   */
  textTypeTarget: "layer" | "block";
  /** The current text type (the layer's or the block's), or null for none. */
  textType: TextTypeTag | null;
  /** Whether heading items may be offered. */
  headingsAllowed: boolean;
  /** Whether lists and quotes may be offered. */
  blockContentAllowed: boolean;
  /** The innermost list around the cursor, if any. */
  activeList: "bulletList" | "orderedList" | null;
  /** Whether the cursor is inside a quote. */
  inBlockquote: boolean;
  /** Blocks that can be inserted at the cursor (rich text only). */
  insertable: readonly SlashMenuInsert[];
  /**
   * Items the host adds after the built-in ones, e.g. the canvas editor's
   * merge tags on a result page (`buildMergeTagSlashItems`).
   */
  extraItems?: readonly SlashMenuItem[];
}

// ─── Items ───────────────────────────────────────────────────────────────────

function headingItem(level: 1 | 2 | 3 | 4 | 5 | 6): SlashMenuItem {
  const tag = `h${level}` as const;
  const extraAliases = level === 1 ? ["title"] : level === 2 ? ["subtitle"] : [];
  return {
    id: tag,
    label: TEXT_TYPE_LABELS[tag],
    group: "textType",
    icon: `heading${level}`,
    aliases: [tag, ...extraAliases],
    // H4-H6 are rarely needed: keep the list short, but "/h5" still works.
    searchOnly: level > 3,
    action: { type: "textType", tag },
  };
}

/** Every item, in menu order. */
export const SLASH_MENU_ITEMS: readonly SlashMenuItem[] = [
  {
    id: "paragraph",
    label: TEXT_TYPE_LABELS.p,
    group: "textType",
    icon: "paragraph",
    aliases: ["p", "text", "body", "plain", "normal"],
    action: { type: "textType", tag: "p" },
  },
  headingItem(1),
  headingItem(2),
  headingItem(3),
  headingItem(4),
  headingItem(5),
  headingItem(6),
  {
    id: "bulletList",
    label: "Bulleted list",
    group: "blocks",
    icon: "bulletList",
    aliases: ["ul", "bullet", "bullets", "unordered", "list"],
    action: { type: "block", block: "bulletList" },
  },
  {
    id: "orderedList",
    label: "Numbered list",
    group: "blocks",
    icon: "orderedList",
    aliases: ["ol", "number", "numbered", "ordered", "list"],
    action: { type: "block", block: "orderedList" },
  },
  {
    id: "blockquote",
    label: "Quote",
    group: "blocks",
    icon: "quote",
    aliases: ["blockquote", "bq", "quotation", "citation"],
    action: { type: "block", block: "blockquote" },
  },
  {
    id: "divider",
    label: "Divider",
    group: "insert",
    icon: "divider",
    // Aliases also match as substrings, so keep them free of common
    // fragments ("rule" would answer "/ul", "columns" "/ol").
    aliases: ["hr", "line", "separator"],
    action: { type: "insert", insert: "divider" },
  },
  {
    id: "table",
    label: "Table",
    group: "insert",
    icon: "table",
    aliases: ["grid"],
    action: { type: "insert", insert: "table" },
  },
  {
    id: "image",
    label: "Image",
    group: "insert",
    icon: "image",
    aliases: ["img", "picture", "photo"],
    action: { type: "insert", insert: "image" },
  },
  {
    id: "component",
    label: "Component",
    group: "insert",
    icon: "component",
    aliases: [],
    action: { type: "insert", insert: "component" },
  },
];

// ─── Context and availability ────────────────────────────────────────────────

const BLOCK_CONTENT_NODES = new Set(["bulletList", "orderedList", "blockquote"]);

/** The innermost list and any quote around the cursor. */
function readCursorWrappers(state: EditorState) {
  let activeList: SlashMenuContext["activeList"] = null;
  let inBlockquote = false;
  let inTable = false;
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const name = $from.node(depth).type.name;
    if (!activeList && (name === "bulletList" || name === "orderedList")) {
      activeList = name;
    }
    if (name === "blockquote") inBlockquote = true;
    if (name === "table") inTable = true;
  }
  return { activeList, inBlockquote, inTable };
}

/**
 * Inline canvas editor: read what the layer and the cursor allow. Takes an
 * `EditorState` (not the editor) so it also works inside the suggestion
 * plugin's `allow` check, which runs before the editor's own state is updated.
 */
export function getSlashMenuContext(
  layer: Layer | null | undefined,
  state: EditorState,
): SlashMenuContext | null {
  if (!layer) return null;

  let hasBlockContent = false;
  state.doc.descendants((node) => {
    if (hasBlockContent) return false;
    if (BLOCK_CONTENT_NODES.has(node.type.name)) hasBlockContent = true;
    return !hasBlockContent;
  });

  const { activeList, inBlockquote } = readCursorWrappers(state);

  return {
    textTypeTarget: "layer",
    textType: getLayerTextType(layer),
    // A heading layer can't hold a list or quote, so don't offer to make one.
    headingsAllowed: !hasBlockContent,
    blockContentAllowed: canLayerHoldBlockContent(layer),
    activeList,
    inBlockquote,
    insertable: [],
  };
}

/**
 * Rich-text sheet editor: read what the cursor's block allows. Items are
 * offered only for node types the editor's schema has.
 */
export function getRichTextSlashMenuContext(
  state: EditorState,
): SlashMenuContext {
  const { nodes } = state.schema;
  const { activeList, inBlockquote, inTable } = readCursorWrappers(state);

  const block = state.selection.$from.parent;
  let textType: TextTypeTag | null = null;
  if (block.type.name === "paragraph") textType = "p";
  else if (block.type.name === "heading") {
    const level = Number(block.attrs.level);
    textType = level >= 1 && level <= 6 ? (`h${level}` as TextTypeTag) : null;
  }

  return {
    textTypeTarget: "block",
    textType,
    headingsAllowed: Boolean(nodes.heading),
    blockContentAllowed: Boolean(
      nodes.bulletList && nodes.orderedList && nodes.blockquote,
    ),
    activeList,
    inBlockquote,
    insertable: INSERTS.filter(
      (insert) =>
        Boolean(nodes[INSERT_NODE_TYPES[insert]]) &&
        // No tables inside tables.
        !(insert === "table" && inTable),
    ),
  };
}

export function isSlashMenuItemAvailable(
  item: SlashMenuItem,
  context: SlashMenuContext,
): boolean {
  const { action } = item;
  // Merge-tag items only exist where the host offers them.
  if (action.type === "mergeTag" || action.type === "mergeTagPicker") return true;
  if (action.type === "insert") return context.insertable.includes(action.insert);
  if (action.type === "block") return context.blockContentAllowed;
  if (context.textType === null) return false;
  return action.tag === "p" || context.headingsAllowed;
}

/** Whether choosing the item would change nothing (shown with a check). */
export function isSlashMenuItemCurrent(
  item: SlashMenuItem,
  context: SlashMenuContext,
): boolean {
  const { action } = item;
  if (
    action.type === "insert" ||
    action.type === "mergeTag" ||
    action.type === "mergeTagPicker"
  ) {
    return false;
  }
  if (action.type === "block") {
    return action.block === "blockquote"
      ? context.inBlockquote
      : context.activeList === action.block;
  }
  if (action.tag === "p") {
    return (
      context.textType === "p" &&
      context.activeList === null &&
      !context.inBlockquote
    );
  }
  return context.textType === action.tag;
}

export function getAvailableSlashMenuItems(
  context: SlashMenuContext | null,
): SlashMenuItem[] {
  if (!context) return [];
  const builtIn = SLASH_MENU_ITEMS.filter((item) =>
    isSlashMenuItemAvailable(item, context),
  );
  return context.extraItems?.length
    ? [...builtIn, ...context.extraItems]
    : builtIn;
}

// ─── Merge tags (result pages) ───────────────────────────────────────────────

/**
 * The canvas editor's "Dynamic data" items on a result page: "Merge tag"
 * (opens the `{ }` picker) while browsing, and every tag by name when
 * searching ("/first" → First name), showing its sample value.
 */
export function buildMergeTagSlashItems(
  catalog: MergeTagCatalog | null,
): SlashMenuItem[] {
  if (!catalog) return [];
  return [
    {
      id: "mergeTagPicker",
      label: "Merge tag",
      group: "dynamicData",
      icon: "mergeTag",
      aliases: ["merge", "tag", "data", "dynamic", "variable", "field"],
      action: { type: "mergeTagPicker" },
    },
    ...catalog.tags.map(
      (tag): SlashMenuItem => ({
        id: `mergeTag:${tag.key}`,
        label: tag.label,
        group: "dynamicData",
        icon: "mergeTag",
        aliases: [tag.name.toLowerCase()],
        searchOnly: true,
        detail: tag.sample,
        action: { type: "mergeTag", tag },
      }),
    ),
  ];
}

export function hasSlashMenuItems(context: SlashMenuContext | null): boolean {
  return getAvailableSlashMenuItems(context).length > 0;
}

// ─── Search ──────────────────────────────────────────────────────────────────

export function normalizeSlashQuery(query: string): string {
  return query.trim().toLowerCase();
}

/**
 * How well an item matches a (normalized, non-empty) query; 0 = no match.
 *
 * Exact label/alias > label prefix > alias prefix > word prefix > substring.
 * "Heading 2" also matches "heading2", because spaces close the menu.
 * Substrings only count from two characters on, so "/h" lists headings
 * rather than everything containing an "h".
 */
export function scoreSlashMenuItem(item: SlashMenuItem, query: string): number {
  const label = item.label.toLowerCase();
  const compact = label.replace(/\s+/g, "");
  const { aliases } = item;

  if (label === query || compact === query || aliases.includes(query)) {
    return 100;
  }
  if (label.startsWith(query) || compact.startsWith(query)) return 80;
  if (aliases.some((alias) => alias.startsWith(query))) return 70;
  if (label.split(/\s+/).some((word) => word.startsWith(query))) return 60;
  if (query.length < 2) return 0;
  if (compact.includes(query.replace(/\s+/g, ""))) return 40;
  if (aliases.some((alias) => alias.includes(query))) return 30;
  return 0;
}

/**
 * The items to list for a query. While browsing (empty query) that is every
 * item except search-only ones, in menu order. While searching it is every
 * matching item, best match first (ties keep menu order).
 */
export function filterSlashMenuItems(
  items: readonly SlashMenuItem[],
  query: string,
): SlashMenuItem[] {
  const normalized = normalizeSlashQuery(query);
  if (!normalized) return items.filter((item) => !item.searchOnly);

  return items
    .map((item, index) => ({
      item,
      index,
      score: scoreSlashMenuItem(item, normalized),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item);
}

// ─── Running an item ─────────────────────────────────────────────────────────

interface SlashMenuRunBase {
  editor: Editor;
  /** The typed "/query" text, removed by every item. */
  range: Range;
}

/** Inline canvas editor: text types change the edited layer. */
export interface CanvasSlashMenuRunOptions extends SlashMenuRunBase {
  layer: Layer;
  onLayerUpdate: (layerId: string, updates: Partial<Layer>) => void;
  /** Result pages: opens the `{ }` merge-tag picker. */
  onOpenMergeTagPicker?: () => void;
}

/** Rich-text editor: text types change the block at the cursor. */
export interface RichTextSlashMenuRunOptions extends SlashMenuRunBase {
  /** Opens the image library; the chosen image goes in at the cursor. */
  onPickImage?: () => void;
  /** Opens the component picker; the chosen component goes in at the cursor. */
  onPickComponent?: () => void;
}

export type SlashMenuRunOptions =
  | CanvasSlashMenuRunOptions
  | RichTextSlashMenuRunOptions;

const TABLE_SIZE = { rows: 3, cols: 3, withHeaderRow: true } as const;

/**
 * Whether an inserted inline node at `pos` needs a space after it: at the end
 * of the line (room to keep typing) or before a word or another variable,
 * but not before a space or punctuation ("{First name}, welcome").
 */
function needsSpaceAfter(state: EditorState, pos: number): boolean {
  const $pos = state.doc.resolve(pos);
  const { parent, parentOffset } = $pos;
  const next = parent.textBetween(
    parentOffset,
    Math.min(parentOffset + 1, parent.content.size),
    "",
    "￼",
  );
  return next === "" || /[\p{L}\p{N}￼]/u.test(next);
}

/**
 * Remove the typed "/query" and apply the item.
 *
 * Edits made here happen in one transaction, so a single undo brings the
 * "/query" back. Picking what is already current only removes the "/query".
 * Lists and quote *set* rather than toggle: picking "Bulleted list" inside a
 * bulleted list keeps it, while picking it inside a numbered list converts
 * the list. Image and Component open their picker, which inserts at the
 * cursor once something is chosen.
 */
export function runSlashMenuItem(
  item: SlashMenuItem,
  options: SlashMenuRunOptions,
): void {
  const { editor, range } = options;
  const canvas = "layer" in options ? options : null;
  const context = canvas
    ? getSlashMenuContext(canvas.layer, editor.state)
    : getRichTextSlashMenuContext(editor.state);
  const { action } = item;
  const chain = editor.chain().focus().deleteRange(range);

  if (action.type === "mergeTag") {
    // The tag takes the "/query"'s place, followed by a space where one is
    // needed (see `needsSpaceAfter`), so typing can go on.
    const content: Record<string, unknown>[] = [
      {
        type: "dynamicVariable",
        attrs: {
          variable: createMergeTagVariable(action.tag),
          label: action.tag.label,
        },
      },
    ];
    if (needsSpaceAfter(editor.state, range.to)) {
      content.push({ type: "text", text: " " });
    }
    chain.insertContent(content).run();
    return;
  }

  if (action.type === "mergeTagPicker") {
    chain.run();
    if (canvas) canvas.onOpenMergeTagPicker?.();
    return;
  }

  if (action.type === "insert") {
    if (canvas) return;
    const { onPickImage, onPickComponent } =
      options as RichTextSlashMenuRunOptions;
    switch (action.insert) {
      case "divider":
        chain.setHorizontalRule().run();
        return;
      case "table":
        chain.insertRichTextTable(TABLE_SIZE).run();
        return;
      case "image":
        chain.run();
        onPickImage?.();
        return;
      case "component":
        chain.run();
        onPickComponent?.();
        return;
    }
  }

  if (context && isSlashMenuItemCurrent(item, context)) {
    chain.run();
    return;
  }

  if (action.type === "block") {
    if (action.block === "bulletList") chain.toggleBulletList();
    else if (action.block === "orderedList") chain.toggleOrderedList();
    else chain.setBlockquote();
    chain.run();
    return;
  }

  // "Paragraph" turns the current block back into plain text, out of any
  // list or quote around it.
  if (action.tag === "p") {
    chain.clearNodes().run();
  } else if (canvas) {
    chain.run();
  } else {
    const level = Number(action.tag.slice(1)) as 1 | 2 | 3 | 4 | 5 | 6;
    chain.setHeading({ level }).run();
  }

  if (canvas) {
    const update = buildTextTypeUpdate(canvas.layer, action.tag);
    if (update) canvas.onLayerUpdate(canvas.layer.id, update);
  }
}

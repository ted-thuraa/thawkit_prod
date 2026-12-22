/**
 * Slash Command
 *
 * Detects a typed "/" and reports it to the slash menu. Built on Tiptap's
 * Suggestion utility, which handles the parts that are easy to get wrong:
 * trigger rules, IME composition, the "/query" decoration, mapping the range
 * through edits, Escape dismissal (a dismissed "/" stays closed until a new
 * one is typed) and cleanup when the editor is destroyed.
 *
 * This extension only detects and reports. The menu itself owns items,
 * filtering, the highlight and running the chosen item: `SlashMenu` for the
 * inline canvas editor (it lives in the parent document, outside the canvas
 * iframe) and `RichTextSlashMenu` for the rich-text sheet editor. They talk
 * through `useSlashMenuStore`. Suggestion's own `mount()` positioning is
 * deliberately not used: it positions in the parent document from
 * iframe-local, unscaled coordinates, which is wrong at any canvas offset or
 * zoom.
 *
 * Trigger rules: "/" at the start of a block or line, or after a space (not
 * mid-word, so "and/or" stays text); a space closes the menu; never inside
 * inline code; and only when the edited element has something to offer
 * (`canOpen`).
 */

import { Extension } from "@tiptap/core";
import type { Editor, Range } from "@tiptap/core";
import { PluginKey, type EditorState } from "@tiptap/pm/state";
import {
  exitSuggestion,
  Suggestion,
  type SuggestionProps,
} from "@tiptap/suggestion";
import {
  useSlashMenuStore,
  type SlashMenuSessionInput,
} from "@/stores/editor/useSlashMenuStore";
import type { Rect } from "@/lib/text-selection-anchor";

export const slashCommandPluginKey = new PluginKey("slashCommand");

/** Whether a "/" menu is open in this editor state. */
export function isSlashMenuActive(state: EditorState): boolean {
  const pluginState = slashCommandPluginKey.getState(state) as
    | { active?: boolean }
    | undefined;
  return Boolean(pluginState?.active);
}

export interface SlashCommandOptions {
  /**
   * Whether the menu has anything to offer at this point. Return false to
   * keep it closed, e.g. in inline text that has no text type or blocks.
   */
  canOpen: (state: EditorState) => boolean;
}

const QUERY_CLASS = "slash-command-query";
const STYLE_ATTRIBUTE = "data-slash-command-styles";

/**
 * The "/query" pill. On the canvas the decoration sits inside the user's page
 * (the canvas iframe), which has the site's styles, not the app's, so it is
 * styled from the text's own colour to read on light and dark sites alike
 * (and in either app theme in the sheet editor). The spread shadow pads the
 * pill without shifting the text.
 */
const QUERY_STYLES = `
.${QUERY_CLASS} {
  border-radius: 4px;
  background-color: color-mix(in srgb, currentColor 10%, transparent);
  box-shadow: 0 0 0 2px color-mix(in srgb, currentColor 10%, transparent);
}
.${QUERY_CLASS}.is-empty::after {
  content: attr(data-decoration-content);
  opacity: 0.45;
  pointer-events: none;
}
`;

/** Add the pill styles to the editor's own document (e.g. the iframe) once. */
function ensureQueryStyles(doc: Document) {
  if (!doc.head || doc.head.querySelector(`style[${STYLE_ATTRIBUTE}]`)) return;
  const style = doc.createElement("style");
  style.setAttribute(STYLE_ATTRIBUTE, "");
  style.textContent = QUERY_STYLES;
  doc.head.appendChild(style);
}

/** Where the "/" is when the decoration can't be measured (e.g. mid-update). */
function getCaretRect(editor: Editor, range: Range): Rect | null {
  try {
    if (editor.isDestroyed) return null;
    const coords = editor.view.coordsAtPos(range.from);
    return {
      top: coords.top,
      left: coords.left,
      width: 0,
      height: coords.bottom - coords.top,
    };
  } catch {
    return null;
  }
}

function toSession(props: SuggestionProps): SlashMenuSessionInput {
  const { editor, range, query, clientRect } = props;
  return {
    editor,
    range,
    query,
    getAnchorRect: () => {
      const rect = clientRect?.();
      if (rect && (rect.width > 0 || rect.height > 0)) {
        return {
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
        };
      }
      return getCaretRect(editor, range);
    },
  };
}

/** True when the "/query" is inside inline code (or a code block). */
function isInCode(state: EditorState, range: Range): boolean {
  const codeMark = state.schema.marks.code;
  if (codeMark && state.doc.rangeHasMark(range.from, range.to, codeMark)) {
    return true;
  }
  return state.doc.resolve(range.from).parent.type.spec.code === true;
}

export const SlashCommand = Extension.create<SlashCommandOptions>({
  name: "slashCommand",

  // Higher priority runs first: the open menu must get ↑ ↓ Enter Tab before
  // list and heading key bindings do.
  priority: 1000,

  addOptions() {
    return {
      canOpen: () => true,
    };
  },

  addProseMirrorPlugins() {
    const { editor, options } = this;

    return [
      Suggestion({
        editor,
        pluginKey: slashCommandPluginKey,
        char: "/",
        allowSpaces: false,
        // A typed space can arrive as a non-breaking space in contenteditable.
        allowedPrefixes: [" ", " "],
        decorationClass: QUERY_CLASS,
        decorationContent: "Filter…",
        allow: ({ state, range }) =>
          !isInCode(state, range) && options.canOpen(state),
        render: () => ({
          onStart: (props) => {
            ensureQueryStyles(props.editor.view.dom.ownerDocument);
            useSlashMenuStore.getState().open(toSession(props));
          },
          onUpdate: (props) => {
            useSlashMenuStore.getState().update(toSession(props));
          },
          onExit: (props) => {
            useSlashMenuStore.getState().close(props.editor);
          },
          onKeyDown: ({ event }) =>
            useSlashMenuStore.getState().handleKeyDown(editor, event),
        }),
      }),
    ];
  },

  // Clicking anywhere else closes the menu. Clicks on the menu itself never
  // blur the editor (the menu prevents mousedown's default).
  onBlur() {
    const { editor } = this;
    if (editor.isDestroyed || !isSlashMenuActive(editor.state)) return;
    exitSuggestion(editor.view, slashCommandPluginKey);
  },
});

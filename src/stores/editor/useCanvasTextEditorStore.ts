/**
 * Canvas Text Editor Store
 *
 * Manages the state of the inline text editor in the canvas.
 * Allows the toolbar in CenterCanvas to communicate with the editor in the iframe.
 */

import { create } from "zustand";
import type { Editor } from "@tiptap/react";
import { Selection } from "@tiptap/pm/state";
import type { InlineVariable } from "@/types/funnel";
import { getVariableLabel } from "@/lib/cms-variables-utils";
import type { CollectionField } from "@/types/funnel";
import { useEditorStore } from "./useEditorStore";
import { generateId } from "@/lib/utils";

interface CanvasTextEditorState {
  /** Whether text editing is active */
  isEditing: boolean;
  /** The Tiptap editor instance */
  editor: Editor | null;
  /** ID of the layer currently being edited */
  editingLayerId: string | null;
  /** Currently active formatting marks */
  activeMarks: {
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strike: boolean;
    subscript: boolean;
    superscript: boolean;
    /** Whether text has a link mark */
    richTextLink: boolean;
    /** Active dynamic style key (if any) */
    dynamicStyleKey: string | null;
    /** Active heading level (1-6) or null if not in a heading */
    headingLevel: 1 | 2 | 3 | 4 | 5 | 6 | null;
    /** Whether the selection is inside a blockquote */
    blockquote: boolean;
    /** Whether the selection is inside a bullet list */
    bulletList: boolean;
    /** Whether the selection is inside an ordered (numbered) list */
    orderedList: boolean;
  };
  /**
   * The dynamic style most recently created for a selection range. Lets
   * repeated design changes on the *same* selection (e.g. clicking font-size +
   * ten times) edit one style instead of stacking a new one per call.
   */
  lastAppliedStyle: { key: string; from: number; to: number } | null;
}

interface CanvasTextEditorActions {
  /** Set the editor instance when CanvasTextEditor mounts */
  setEditor: (editor: Editor | null) => void;
  /** Start editing mode */
  startEditing: (layerId: string) => void;
  /** Stop editing mode */
  stopEditing: () => void;
  /** Request to finish editing (triggers save and close) */
  requestFinish: () => void;
  /** Callback for when finish is requested (set by CanvasTextEditor) */
  onFinishCallback: (() => void) | null;
  /** Set the finish callback */
  setOnFinishCallback: (callback: (() => void) | null) => void;
  /** Callback for saving content (set by CanvasTextEditor) */
  onSaveCallback: (() => void) | null;
  /** Set the save callback */
  setOnSaveCallback: (callback: (() => void) | null) => void;
  /** Trigger a content save without finishing */
  triggerSave: () => void;
  /** Update active marks based on editor state */
  updateActiveMarks: () => void;
  /** Toggle bold formatting */
  toggleBold: () => void;
  /** Toggle italic formatting */
  toggleItalic: () => void;
  /** Toggle underline formatting */
  toggleUnderline: () => void;
  /** Toggle strikethrough formatting */
  toggleStrike: () => void;
  /** Toggle subscript formatting */
  toggleSubscript: () => void;
  /** Toggle superscript formatting */
  toggleSuperscript: () => void;
  /** Toggle a blockquote around the current block(s) */
  toggleBlockquote: () => void;
  /** Toggle a bullet list on the current block(s) */
  toggleBulletList: () => void;
  /** Toggle a numbered list on the current block(s) */
  toggleOrderedList: () => void;
  /** Toggle heading level (1-6) or set to paragraph (null) */
  setHeading: (level: 1 | 2 | 3 | 4 | 5 | 6 | null) => void;
  /** Toggle custom style formatting */
  toggleCustomStyle: () => void;
  /** Focus the editor */
  focusEditor: () => void;
  /** Add a field variable at the current cursor position */
  addFieldVariable: (
    variableData: InlineVariable,
    fields?: CollectionField[],
    allFields?: Record<string, CollectionField[]>,
    /** Badge label to store (e.g. a merge tag's); default: from the field. */
    label?: string,
  ) => void;
  /** Check if there's a text selection (not just cursor position) */
  hasTextSelection: () => boolean;
  /** Ensure dynamicStyle mark is applied to selection, returns the active text style key */
  ensureDynamicStyleApplied: () => string | null;
}

type CanvasTextEditorStore = CanvasTextEditorState & CanvasTextEditorActions;

/**
 * Ctrl/Cmd+A produces ProseMirror's `AllSelection`, which sits at document
 * depth 0. Wrapping commands (quote, lists) work with it, but *un*-wrapping
 * doesn't: there is no block range to lift, so a second click on an active
 * Quote/List button would do nothing. Swap it for the equivalent text
 * selection (first to last text position) before running block commands.
 */
function normalizeAllSelection(editor: Editor): void {
  const { selection, doc } = editor.state;
  // Compare the serialised type id rather than using `instanceof`, which is
  // unreliable if the editor and this module end up with separate copies of
  // prosemirror-state (dual ESM/CJS packages, duplicated bundles).
  if (selection.toJSON().type !== "all") return;
  editor.commands.setTextSelection({
    from: Selection.atStart(doc).from,
    to: Selection.atEnd(doc).to,
  });
}

/** A letter or digit in any script (what a variable must not run into). */
const WORD_CHARACTER = /[\p{L}\p{N}]/u;

export const useCanvasTextEditorStore = create<CanvasTextEditorStore>(
  (set, get) => ({
    // State
    isEditing: false,
    editor: null,
    editingLayerId: null,
    activeMarks: {
      bold: false,
      italic: false,
      underline: false,
      strike: false,
      subscript: false,
      superscript: false,
      richTextLink: false,
      dynamicStyleKey: null,
      headingLevel: null,
      blockquote: false,
      bulletList: false,
      orderedList: false,
    },
    lastAppliedStyle: null,
    onFinishCallback: null,
    onSaveCallback: null,

    // Actions
    setEditor: (editor) => {
      set({ editor });
      if (editor) {
        get().updateActiveMarks();
      }
    },

    startEditing: (layerId) =>
      set({
        isEditing: true,
        editingLayerId: layerId,
      }),

    stopEditing: () => {
      // NOTE: Don't reset activeTextStyleKey here because stopEditing is called
      // during editor remounts (e.g., when textStyles change). Only clear it
      // when we actually finish editing (via requestFinish).

      set({
        isEditing: false,
        editor: null,
        editingLayerId: null,
        activeMarks: {
          bold: false,
          italic: false,
          underline: false,
          strike: false,
          subscript: false,
          superscript: false,
          richTextLink: false,
          dynamicStyleKey: null,
          headingLevel: null,
      blockquote: false,
      bulletList: false,
      orderedList: false,
        },
        lastAppliedStyle: null,
        onFinishCallback: null,
        onSaveCallback: null,
      });
    },

    requestFinish: () => {
      const { onFinishCallback } = get();

      // Clear active text style key when actually finishing editing
      const setActiveTextStyleKey =
        useEditorStore.getState().setActiveTextStyleKey;
      setActiveTextStyleKey(null);

      if (onFinishCallback) {
        onFinishCallback();
      }
    },

    setOnFinishCallback: (callback) => set({ onFinishCallback: callback }),

    setOnSaveCallback: (callback) => set({ onSaveCallback: callback }),

    triggerSave: () => {
      const { onSaveCallback } = get();
      if (onSaveCallback) {
        onSaveCallback();
      }
    },

    updateActiveMarks: () => {
      const { editor } = get();
      if (!editor) return;

      // Check for dynamicStyle mark and get the last styleKey from the array
      let dynamicStyleKey: string | null = null;
      if (editor.isActive("dynamicStyle")) {
        const attrs = editor.getAttributes("dynamicStyle");
        const styleKeys: string[] = attrs?.styleKeys || [];
        // Use the last (most recently added) styleKey
        dynamicStyleKey =
          styleKeys.length > 0 ? styleKeys[styleKeys.length - 1] : null;
      }

      // Check for heading level
      let headingLevel: 1 | 2 | 3 | 4 | 5 | 6 | null = null;
      for (const level of [1, 2, 3, 4, 5, 6] as const) {
        if (editor.isActive("heading", { level })) {
          headingLevel = level;
          break;
        }
      }

      const activeMarks = {
        bold: editor.isActive("bold"),
        italic: editor.isActive("italic"),
        underline: editor.isActive("underline"),
        strike: editor.isActive("strike"),
        subscript: editor.isActive("subscript"),
        superscript: editor.isActive("superscript"),
        richTextLink: editor.isActive("richTextLink"),
        dynamicStyleKey,
        headingLevel,
        blockquote: editor.isActive("blockquote"),
        bulletList: editor.isActive("bulletList"),
        orderedList: editor.isActive("orderedList"),
      };

      set({ activeMarks });

      // Update active text style key in editor store based on active marks
      // ONLY if the editor is focused (to prevent switching styles during content refresh)
      if (!editor.isFocused) return;

      const setActiveTextStyleKey =
        useEditorStore.getState().setActiveTextStyleKey;

      // Determine which text style is active (prioritize dynamicStyle, then inline marks, then block styles)
      let textStyleKey: string | null = null;
      if (dynamicStyleKey) {
        textStyleKey = dynamicStyleKey;
      } else if (activeMarks.bold) {
        textStyleKey = "bold";
      } else if (activeMarks.italic) {
        textStyleKey = "italic";
      } else if (activeMarks.underline) {
        textStyleKey = "underline";
      } else if (activeMarks.strike) {
        textStyleKey = "strike";
      } else if (activeMarks.subscript) {
        textStyleKey = "subscript";
      } else if (activeMarks.superscript) {
        textStyleKey = "superscript";
      } else if (headingLevel) {
        textStyleKey = `h${headingLevel}`;
      }

      setActiveTextStyleKey(textStyleKey);
    },

    toggleBold: () => {
      const { editor } = get();
      if (!editor) return;
      editor.chain().focus().toggleBold().run();
      get().updateActiveMarks();
    },

    toggleItalic: () => {
      const { editor } = get();
      if (!editor) return;
      editor.chain().focus().toggleItalic().run();
      get().updateActiveMarks();
    },

    toggleUnderline: () => {
      const { editor } = get();
      if (!editor) return;
      editor.chain().focus().toggleUnderline().run();
      get().updateActiveMarks();
    },

    toggleStrike: () => {
      const { editor } = get();
      if (!editor) return;
      editor.chain().focus().toggleStrike().run();
      get().updateActiveMarks();
    },

    toggleSubscript: () => {
      const { editor } = get();
      if (!editor) return;
      editor.chain().focus().toggleSubscript().run();
      get().updateActiveMarks();
    },

    toggleSuperscript: () => {
      const { editor } = get();
      if (!editor) return;
      editor.chain().focus().toggleSuperscript().run();
      get().updateActiveMarks();
    },

    toggleBlockquote: () => {
      const { editor } = get();
      if (!editor) return;
      normalizeAllSelection(editor);
      editor.chain().focus().toggleBlockquote().run();
      get().updateActiveMarks();
    },

    toggleBulletList: () => {
      const { editor } = get();
      if (!editor) return;
      normalizeAllSelection(editor);
      editor.chain().focus().toggleBulletList().run();
      get().updateActiveMarks();
    },

    toggleOrderedList: () => {
      const { editor } = get();
      if (!editor) return;
      normalizeAllSelection(editor);
      editor.chain().focus().toggleOrderedList().run();
      get().updateActiveMarks();
    },

    setHeading: (level) => {
      const { editor } = get();
      if (!editor) return;
      if (level === null) {
        editor.chain().focus().setParagraph().run();
      } else {
        editor.chain().focus().toggleHeading({ level }).run();
      }
      get().updateActiveMarks();
    },

    toggleCustomStyle: () => {
      const { editor, activeMarks } = get();
      if (!editor) return;

      // If dynamicStyle is already active, remove it
      if (activeMarks.dynamicStyleKey) {
        editor.chain().focus().unsetMark("dynamicStyle").run();
      } else {
        // Generate a new unique style key and apply dynamicStyle
        const newKey = generateId("dts");
        editor
          .chain()
          .focus()
          .setMark("dynamicStyle", { styleKeys: [newKey] })
          .run();
      }
      get().updateActiveMarks();
    },

    focusEditor: () => {
      const { editor } = get();
      if (!editor || !editor.view) return;
      try {
        editor.commands.focus();
      } catch (error) {
        console.warn("Failed to focus editor:", error);
      }
    },

    hasTextSelection: () => {
      const { editor } = get();
      if (!editor) return false;

      const { from, to } = editor.state.selection;
      return from !== to;
    },

    ensureDynamicStyleApplied: () => {
      const { editor, activeMarks } = get();
      if (!editor) return null;

      const { from, to } = editor.state.selection;
      const hasSelection = from !== to;

      // If no selection (cursor only), return the current active style for editing
      if (!hasSelection) {
        if (activeMarks.dynamicStyleKey) return activeMarks.dynamicStyleKey;
        if (activeMarks.bold) return "bold";
        if (activeMarks.italic) return "italic";
        if (activeMarks.underline) return "underline";
        if (activeMarks.strike) return "strike";
        if (activeMarks.subscript) return "subscript";
        if (activeMarks.superscript) return "superscript";
        return null;
      }

      // Get existing styleKeys from the current mark (if any)
      let existingKeys: string[] = [];
      if (editor.isActive("dynamicStyle")) {
        const attrs = editor.getAttributes("dynamicStyle");
        existingKeys = attrs?.styleKeys || [];
      }

      // Same selection, and the style we created for it is still the last one
      // on the mark: keep editing it rather than stacking another key. Without
      // this, every +/- click or colour tweak on one selection would nest a new
      // dynamicStyle (and a new textStyles entry).
      const { lastAppliedStyle } = get();
      if (
        lastAppliedStyle &&
        lastAppliedStyle.from === from &&
        lastAppliedStyle.to === to &&
        existingKeys[existingKeys.length - 1] === lastAppliedStyle.key
      ) {
        useEditorStore
          .getState()
          .setActiveTextStyleKey(lastAppliedStyle.key);
        return lastAppliedStyle.key;
      }

      // Create a new styleKey and append it to the array
      const newKey = generateId("dts");
      const updatedKeys = [...existingKeys, newKey];

      // Remove existing mark from selection, then apply with combined styleKeys
      // This ensures the new styleKeys array is properly set instead of merged
      editor
        .chain()
        .unsetMark("dynamicStyle")
        .setMark("dynamicStyle", { styleKeys: updatedKeys })
        .run();
      get().updateActiveMarks();

      // Set the active text style key to the new one
      const setActiveTextStyleKey =
        useEditorStore.getState().setActiveTextStyleKey;
      setActiveTextStyleKey(newKey);
      set({ lastAppliedStyle: { key: newKey, from, to } });

      // Trigger a save to persist the new mark to the layer
      get().triggerSave();

      return newKey;
    },

    addFieldVariable: (variableData, fields, allFields, explicitLabel) => {
      const { editor } = get();
      if (!editor) return;

      // Save current cursor position. A highlighted range is replaced by the
      // variable, so what follows it starts at `to`.
      const { from, to } = editor.state.selection;
      const doc = editor.state.doc;

      // A space separates the variable from an adjacent word (a letter or
      // digit) or another variable, so neither runs into it. Punctuation and
      // existing spaces stay flush: "Hi {First name}, welcome".
      const touchesWord = (start: number, end: number): boolean => {
        if (start < 0 || end > doc.content.size) return false;
        if (doc.nodeAt(start)?.type.name === "dynamicVariable") return true;
        return WORD_CHARACTER.test(doc.textBetween(start, end));
      };
      const needsSpaceBefore = from > 0 && touchesWord(from - 1, from);
      // After the cursor, or after the highlighted range it replaces.
      const needsSpaceAfter =
        to < doc.content.size && touchesWord(to, to + 1);

      // Get label for the variable
      const label =
        explicitLabel ?? getVariableLabel(variableData, fields, allFields);

      // Build content to insert
      const contentToInsert: any[] = [];

      // Add space before if needed
      if (needsSpaceBefore) {
        contentToInsert.push({ type: "text", text: " " });
      }

      // Add the variable node
      contentToInsert.push({
        type: "dynamicVariable",
        attrs: {
          variable: variableData,
          label,
        },
      });

      // Add space after if needed
      if (needsSpaceAfter) {
        contentToInsert.push({ type: "text", text: " " });
      }

      // Insert content
      editor.chain().focus().insertContent(contentToInsert).run();

      // Move cursor after inserted content
      let finalPosition = from;
      if (needsSpaceBefore) finalPosition += 1;
      finalPosition += 1;
      if (needsSpaceAfter) finalPosition += 1;

      setTimeout(() => {
        editor.commands.focus(finalPosition);
      }, 0);
    },
  }),
);

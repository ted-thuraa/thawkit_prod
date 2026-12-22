/**
 * Slash Menu Store
 *
 * Bridges the "/" detector inside an editor (the `SlashCommand` extension)
 * and the menu UI that serves it: `SlashMenu` for the inline canvas editor
 * (whose editor runs in the canvas iframe) and `RichTextSlashMenu` for the
 * rich-text sheet editor.
 *
 * - The extension publishes the open session: which editor, the "/query"
 *   range and text, and how to measure where it is on screen. Only one
 *   editor has focus at a time, so there is at most one session.
 * - Each mounted menu registers a key handler for the editor it serves.
 *   While the menu is open, the extension forwards every keydown to that
 *   handler first; returning `true` means the menu handled the key and the
 *   editor must ignore it.
 */

import { create } from "zustand";
import type { Editor, Range } from "@tiptap/core";
import type { Rect } from "@/lib/text-selection-anchor";

export interface SlashMenuSession {
  /** New for every opening, so the menu can reset its highlight. */
  id: number;
  editor: Editor;
  /** The typed "/query" text, including the slash. */
  range: Range;
  /** What was typed after the slash. */
  query: string;
  /** Rect of the "/query" text, in the editor document's viewport. */
  getAnchorRect: () => Rect | null;
}

export type SlashMenuSessionInput = Omit<SlashMenuSession, "id">;

export type SlashMenuKeyHandler = (event: KeyboardEvent) => boolean;

interface SlashMenuStore {
  session: SlashMenuSession | null;
  /** A "/" was typed and the menu should open. */
  open: (input: SlashMenuSessionInput) => void;
  /** The query or its position changed. */
  update: (input: SlashMenuSessionInput) => void;
  /** The suggestion ended (closed, run, dismissed or the editor went away). */
  close: (editor: Editor) => void;
  /**
   * Register the key handler of the menu serving `editor`. Returns the
   * unregister function.
   */
  registerKeyHandler: (editor: Editor, handler: SlashMenuKeyHandler) => () => void;
  /** Called by the extension for every keydown while the menu is open. */
  handleKeyDown: (editor: Editor, event: KeyboardEvent) => boolean;
}

let nextSessionId = 1;

// Not reactive state: nothing renders from it, the extension only looks
// handlers up on keydown.
const keyHandlers = new Map<Editor, SlashMenuKeyHandler>();

export const useSlashMenuStore = create<SlashMenuStore>((set, get) => ({
  session: null,

  open: (input) => set({ session: { ...input, id: nextSessionId++ } }),

  update: (input) => {
    const current = get().session;
    // An update from another editor (e.g. after a layer switch) starts a
    // new session rather than inheriting the old one's highlight.
    const id =
      current && current.editor === input.editor
        ? current.id
        : nextSessionId++;
    set({ session: { ...input, id } });
  },

  close: (editor) => {
    // Ignore a late exit from an editor whose session was already replaced.
    if (get().session?.editor === editor) set({ session: null });
  },

  registerKeyHandler: (editor, handler) => {
    keyHandlers.set(editor, handler);
    return () => {
      if (keyHandlers.get(editor) === handler) keyHandlers.delete(editor);
    };
  },

  handleKeyDown: (editor, event) => keyHandlers.get(editor)?.(event) ?? false,
}));

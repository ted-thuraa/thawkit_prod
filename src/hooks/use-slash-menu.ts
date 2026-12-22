"use client";

/**
 * Slash menu behaviour shared by the canvas menu (`SlashMenu`) and the
 * rich-text sheet menu (`RichTextSlashMenu`): which items to list, the
 * highlight, the keyboard, closing after repeated misses and keeping the
 * highlighted option in view. The menus themselves only add positioning and
 * a look (`SlashMenuCard`).
 *
 * - Keyboard focus never leaves the editor. While the menu is open the
 *   `SlashCommand` extension forwards keydowns here first (↑ ↓ Tab Home End
 *   Enter). Handled keys stop propagating, so nothing around the editor
 *   (e.g. a dialog's focus trap on Tab) acts on them too.
 * - While browsing, items are grouped; while searching, they are one list,
 *   best match first. The first item is highlighted on open and after every
 *   keystroke; pointer movement moves the same single highlight.
 * - With no matches the menu says so, and closes itself once a few more
 *   characters still match nothing (so a typed path like "/usr/bin" doesn't
 *   keep a menu open).
 */

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { Editor } from "@tiptap/core";
import type { EditorState } from "@tiptap/pm/state";
import { exitSuggestion } from "@tiptap/suggestion";
import { slashCommandPluginKey } from "@/lib/tiptap-extensions/slash-command";
import {
  useSlashMenuStore,
  type SlashMenuSession,
} from "@/stores/editor/useSlashMenuStore";
import {
  filterSlashMenuItems,
  getAvailableSlashMenuItems,
  isSlashMenuItemCurrent,
  normalizeSlashQuery,
  type SlashMenuContext,
  type SlashMenuGroup,
  type SlashMenuItem,
} from "@/lib/editor/slash-menu-items";

/** Non-matching characters after the last match before the menu closes. */
const NO_RESULTS_GRACE = 3;

export interface SlashMenuSection {
  /** Group heading, or null for the flat search results. */
  group: SlashMenuGroup | null;
  entries: { item: SlashMenuItem; index: number }[];
}

/** Group consecutive items while browsing; one flat section while searching. */
function buildSections(
  items: SlashMenuItem[],
  grouped: boolean,
): SlashMenuSection[] {
  if (!grouped) {
    return [{ group: null, entries: items.map((item, index) => ({ item, index })) }];
  }
  const sections: SlashMenuSection[] = [];
  items.forEach((item, index) => {
    const last = sections[sections.length - 1];
    if (last && last.group === item.group) last.entries.push({ item, index });
    else sections.push({ group: item.group, entries: [{ item, index }] });
  });
  return sections;
}

interface UseSlashMenuOptions {
  /** The editor this menu serves; sessions of other editors are ignored. */
  editor: Editor | null;
  /** What the element and the cursor allow. Keep it stable (useCallback). */
  getContext: (state: EditorState) => SlashMenuContext | null;
  /** Apply the chosen item to the session. Keep it stable (useCallback). */
  run: (item: SlashMenuItem, session: SlashMenuSession) => void;
  /** The scrolling list (`SlashMenuCard`'s `listRef`). */
  listRef: RefObject<HTMLDivElement | null>;
}

export function useSlashMenu({
  editor,
  getContext,
  run,
  listRef,
}: UseSlashMenuOptions) {
  const session = useSlashMenuStore((s) => s.session);
  const ownSession =
    session && editor && session.editor === editor && !editor.isDestroyed
      ? session
      : null;
  const query = ownSession?.query ?? "";

  const context = useMemo(
    () => (ownSession ? getContext(ownSession.editor.state) : null),
    [ownSession, getContext],
  );
  const items = useMemo(
    () => filterSlashMenuItems(getAvailableSlashMenuItems(context), query),
    [context, query],
  );
  const browsing = normalizeSlashQuery(query) === "";
  const sections = useMemo(
    () => buildSections(items, browsing),
    [items, browsing],
  );
  const open = Boolean(ownSession && context);

  // ── Highlight ──────────────────────────────────────────────────────────────

  // The highlight resets to the first item for every new session and query.
  const resetKey = ownSession ? `${ownSession.id}:${query}` : "";
  const [highlight, setHighlight] = useState({ key: "", index: 0 });
  const activeIndex =
    items.length === 0
      ? -1
      : highlight.key === resetKey
        ? Math.min(highlight.index, items.length - 1)
        : 0;
  const activeItem = activeIndex >= 0 ? items[activeIndex] : null;

  const highlightIndex = useCallback(
    (index: number) => setHighlight({ key: resetKey, index }),
    [resetKey],
  );

  // ── Running an item ────────────────────────────────────────────────────────

  const runItem = useCallback(
    (item: SlashMenuItem) => {
      const current = useSlashMenuStore.getState().session;
      if (!current || current.editor !== editor || current.editor.isDestroyed) {
        return;
      }
      run(item, current);
    },
    [editor, run],
  );

  // ── Keyboard (forwarded from the editor by the extension) ─────────────────

  const latestRef = useRef({ items, activeIndex, resetKey, open, runItem });
  useLayoutEffect(() => {
    latestRef.current = { items, activeIndex, resetKey, open, runItem };
  });

  useEffect(() => {
    if (!editor) return;
    const handler = (event: KeyboardEvent): boolean => {
      const { items, activeIndex, resetKey, open, runItem } = latestRef.current;
      if (!open) return false;
      // The suggestion plugin closes the menu on Escape; just claim the key
      // so the editor doesn't also treat it as "finish editing".
      if (event.key === "Escape") return true;

      const count = items.length;
      if (
        count === 0 ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      ) {
        return false;
      }

      const claim = () => {
        event.stopPropagation();
        return true;
      };
      const moveTo = (index: number) => {
        setHighlight({ key: resetKey, index: (index + count) % count });
        return claim();
      };

      switch (event.key) {
        case "ArrowDown":
          return !event.shiftKey && moveTo(activeIndex + 1);
        case "ArrowUp":
          return !event.shiftKey && moveTo(activeIndex - 1);
        case "Tab":
          return moveTo(activeIndex + (event.shiftKey ? -1 : 1));
        case "Home":
          return !event.shiftKey && moveTo(0);
        case "End":
          return !event.shiftKey && moveTo(count - 1);
        case "Enter":
          // Shift+Enter keeps inserting a line break.
          if (event.shiftKey) return false;
          runItem(items[activeIndex]);
          return claim();
        default:
          return false;
      }
    };
    return useSlashMenuStore.getState().registerKeyHandler(editor, handler);
  }, [editor]);

  // ── No results: close after a few more non-matching characters ────────────

  const lastMatchRef = useRef({ sessionId: 0, queryLength: 0 });
  useEffect(() => {
    if (!ownSession) return;
    if (lastMatchRef.current.sessionId !== ownSession.id) {
      lastMatchRef.current = { sessionId: ownSession.id, queryLength: 0 };
    }
    if (items.length > 0) {
      lastMatchRef.current.queryLength = ownSession.query.length;
      return;
    }
    const misses = ownSession.query.length - lastMatchRef.current.queryLength;
    if (misses >= NO_RESULTS_GRACE) {
      exitSuggestion(ownSession.editor.view, slashCommandPluginKey);
    }
  }, [ownSession, items.length]);

  // ── Keep the highlighted option in view ───────────────────────────────────

  // Scrolls the list only (never the page or canvas). The first option of a
  // group brings its group label with it.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || activeIndex < 0) return;
    if (activeIndex === 0) {
      list.scrollTop = 0;
      return;
    }
    const option = list.querySelector<HTMLElement>(
      `[data-index="${activeIndex}"]`,
    );
    if (!option) return;
    const target =
      option.dataset.firstInGroup === "true" && option.parentElement
        ? option.parentElement
        : option;
    const top = target.offsetTop;
    const bottom = option.offsetTop + option.offsetHeight;
    const padding = 6;
    if (top - padding < list.scrollTop) {
      list.scrollTop = top - padding;
    } else if (bottom + padding > list.scrollTop + list.clientHeight) {
      list.scrollTop = bottom + padding - list.clientHeight;
    }
  }, [activeIndex, resetKey, open, listRef]);

  // ── Screen readers ────────────────────────────────────────────────────────

  // Focus stays in the editor (for the canvas, in another document), so
  // `aria-activedescendant` can't be used; a polite live region announces
  // the highlighted option instead.
  const announcement =
    activeItem && context
      ? `${activeItem.label}${isSlashMenuItemCurrent(activeItem, context) ? ", current" : ""}, ${activeIndex + 1} of ${items.length}`
      : "No results";

  const idPrefix = useId();

  return {
    /** The open session, if it belongs to this menu's editor. */
    session: ownSession,
    context,
    items,
    sections,
    /** Whether the menu should show (an own session with a context). */
    open,
    activeIndex,
    activeItem,
    highlightIndex,
    runItem,
    announcement,
    idPrefix,
  };
}

export type SlashMenuController = ReturnType<typeof useSlashMenu>;

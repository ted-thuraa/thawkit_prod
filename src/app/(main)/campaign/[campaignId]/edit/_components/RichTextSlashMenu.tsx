"use client";

/**
 * Rich Text Slash Menu
 *
 * The "/" command menu of the rich-text sheet editor (`RichTextEditor`, full
 * variant: Rich Text layers, CMS rich-text fields, globals). Same behaviour
 * as the canvas menu (`useSlashMenu`, `SlashMenuCard`), with items for the
 * current block plus an Insert group, in the app's light popover style.
 *
 * - Rendered in a portal with fixed positioning, so the editor's and the
 *   sheet's scroll areas don't clip it. The portal goes into the editor's
 *   dialog (the sheet) when there is one, otherwise `document.body`: a modal
 *   sheet's scroll lock only lets wheel scrolling through inside the dialog,
 *   and screen readers treat what's outside a modal as inert. The menu also
 *   re-enables pointer events, which a modal sheet turns off on the body.
 * - Escape: a host sheet or dialog listens for Escape on the document before
 *   the editor sees it and would close itself. While this menu is open it
 *   takes Escape first (window, capture phase) and only closes the menu; a
 *   dismissed "/" stays closed until a new one is typed.
 * - Placement: below the "/", flipped above when only that side fits,
 *   otherwise scrolling within the roomier side of the window (`placeMenu`).
 *   Hidden while the "/" is scrolled out of the editor's visible area.
 */

import React, { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/core";
import { exitSuggestion } from "@tiptap/suggestion";
import { useFrameScheduler } from "@/hooks/use-frame-scheduler";
import { useSlashMenu } from "@/hooks/use-slash-menu";
import {
  useSlashMenuStore,
  type SlashMenuSession,
} from "@/stores/editor/useSlashMenuStore";
import { slashCommandPluginKey } from "@/lib/tiptap-extensions/slash-command";
import { placeMenu, type Rect } from "@/lib/text-selection-anchor";
import {
  getRichTextSlashMenuContext,
  runSlashMenuItem,
  type SlashMenuItem,
} from "@/lib/editor/slash-menu-items";
import SlashMenuCard from "./SlashMenuCard";

interface RichTextSlashMenuProps {
  editor: Editor;
  /** Opens the image library; the chosen image goes in at the cursor. */
  onPickImage: () => void;
  /** Opens the component picker; the chosen component goes in at the cursor. */
  onPickComponent: () => void;
}

const HIDDEN_STYLE: React.CSSProperties = { display: "none" };

/**
 * Tallest the menu gets before its list scrolls (px). Fits every item while
 * browsing, so the Insert group isn't hidden below the fold when there's room.
 */
const MENU_MAX_HEIGHT = 440;

const CLIPPING_OVERFLOW = /(auto|scroll|hidden|clip)/;

/**
 * The part of the window where the editor's content is actually visible:
 * the window cut down by every clipping ancestor (the editor's own scroll
 * area, the sheet's, ...).
 */
function getVisibleArea(element: HTMLElement) {
  const area = {
    top: 0,
    left: 0,
    bottom: window.innerHeight,
    right: window.innerWidth,
  };
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (node === document.body || node === document.documentElement) break;
    const style = getComputedStyle(node);
    const clipsX = CLIPPING_OVERFLOW.test(style.overflowX);
    const clipsY = CLIPPING_OVERFLOW.test(style.overflowY);
    if (!clipsX && !clipsY) continue;
    const r = node.getBoundingClientRect();
    if (clipsY) {
      area.top = Math.max(area.top, r.top);
      area.bottom = Math.min(area.bottom, r.bottom);
    }
    if (clipsX) {
      area.left = Math.max(area.left, r.left);
      area.right = Math.min(area.right, r.right);
    }
  }
  return area;
}

function isAnchorVisible(anchor: Rect, element: HTMLElement): boolean {
  const area = getVisibleArea(element);
  return (
    anchor.top + anchor.height > area.top &&
    anchor.top < area.bottom &&
    anchor.left + anchor.width >= area.left &&
    anchor.left <= area.right
  );
}

export function RichTextSlashMenu({
  editor,
  onPickImage,
  onPickComponent,
}: RichTextSlashMenuProps) {
  const run = useCallback(
    (item: SlashMenuItem, session: SlashMenuSession) => {
      runSlashMenuItem(item, {
        editor: session.editor,
        range: session.range,
        onPickImage,
        onPickComponent,
      });
    },
    [onPickImage, onPickComponent],
  );

  const listRef = useRef<HTMLDivElement>(null);
  const menu = useSlashMenu({
    editor,
    getContext: getRichTextSlashMenuContext,
    run,
    listRef,
  });
  const { open, session, sections } = menu;

  // ── Escape closes the menu, not the sheet around the editor ───────────────

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      const current = useSlashMenuStore.getState().session;
      if (!current || current.editor !== editor || editor.isDestroyed) return;
      const target = event.target;
      if (!(target instanceof Node) || !editor.view.dom.contains(target)) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      exitSuggestion(editor.view, slashCommandPluginKey);
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [open, editor]);

  // ── Positioning ────────────────────────────────────────────────────────────

  const menuRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const position = useCallback(() => {
    const el = menuRef.current;
    if (!el) return;
    const hide = () => {
      if (el.style.display !== "none") el.style.display = "none";
    };

    const current = useSlashMenuStore.getState().session;
    const card = cardRef.current;
    const list = listRef.current;
    if (!current || current.editor !== editor || editor.isDestroyed || !card || !list) {
      hide();
      return;
    }

    const anchor = current.getAnchorRect();
    if (!anchor || !isAnchorVisible(anchor, editor.view.dom)) {
      hide();
      return;
    }

    // Must be displayed to be measured; both happen before the next paint.
    el.style.display = "block";
    // Where "fixed 0,0" actually lands: a transformed ancestor (e.g. a sheet
    // sliding in) moves the fixed-position origin away from the window's.
    el.style.transform = "none";
    const origin = el.getBoundingClientRect();
    // Natural height: the full list plus the card's border.
    const chrome = card.offsetHeight - list.offsetHeight;
    const natural = Math.min(list.scrollHeight + chrome, MENU_MAX_HEIGHT);
    const placement = placeMenu(
      anchor,
      { width: el.offsetWidth, height: natural },
      {
        width: document.documentElement.clientWidth,
        height: window.innerHeight,
      },
    );
    if (!placement) {
      hide();
      return;
    }
    el.style.maxHeight = `${Math.round(placement.maxHeight)}px`;
    el.style.transform = `translate3d(${Math.round(placement.left - origin.left)}px, ${Math.round(placement.top - origin.top)}px, 0)`;
    card.style.transformOrigin =
      placement.placement === "below" ? "top left" : "bottom left";
  }, [editor]);

  const { schedule } = useFrameScheduler(position);

  // Place it before paint on open and on every keystroke (the list changes
  // height), then once more on the next frame in case layout was still moving.
  useLayoutEffect(() => {
    if (!open) return;
    position();
    schedule();
  }, [open, session, sections, position, schedule]);

  // Content / layout / scroll listeners while the menu is open.
  useEffect(() => {
    if (!open || editor.isDestroyed) return;
    const editorDom = editor.view.dom;

    editor.on("transaction", schedule);
    // Capture catches every scroll container (the editor's, the sheet's).
    window.addEventListener("scroll", schedule, { passive: true, capture: true });
    window.addEventListener("resize", schedule, { passive: true });
    const resizeObserver = new ResizeObserver(schedule);
    resizeObserver.observe(editorDom);

    return () => {
      editor.off("transaction", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      resizeObserver.disconnect();
    };
  }, [open, editor, schedule]);

  if (!open || editor.isDestroyed) return null;

  // The editor is mounted while a session is open, so its DOM can be read.
  const portalContainer =
    editor.view.dom.closest<HTMLElement>('[role="dialog"]') ?? document.body;

  return createPortal(
    <div
      ref={menuRef}
      data-slash-menu
      onMouseDown={(e) => e.preventDefault()}
      className="pointer-events-auto fixed top-0 left-0 z-50 w-56 will-change-transform select-none"
      style={HIDDEN_STYLE}
    >
      <SlashMenuCard
        menu={menu}
        tone="light"
        cardRef={cardRef}
        listRef={listRef}
      />
    </div>,
    portalContainer,
  );
}

export default RichTextSlashMenu;

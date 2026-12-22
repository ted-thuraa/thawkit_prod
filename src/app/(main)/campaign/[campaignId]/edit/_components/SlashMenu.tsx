"use client";

/**
 * Slash Menu
 *
 * The "/" command menu of the inline canvas text editor: type "/" at the
 * start of a line or after a space to change the layer's text type or turn
 * the current block into a list or quote. On a result page it also inserts
 * merge tags ("Dynamic data").
 *
 * Architecture notes
 * - Detection happens inside the editor (the `SlashCommand` extension, in the
 *   canvas iframe). This menu lives in the parent document, over the canvas,
 *   like `TextSelectionToolbar`, so it uses the app's styles and is not shrunk
 *   by canvas zoom. The two talk through `useSlashMenuStore`.
 * - Items, the highlight, the keyboard and closing on repeated misses are
 *   shared with the sheet editor's menu (`useSlashMenu`, `SlashMenuCard`);
 *   availability and ranking live in `lib/editor/slash-menu-items`. Every
 *   menu mousedown is `preventDefault`-ed so clicks don't blur the editor.
 * - Position is computed from the "/query" decoration, mapped from the
 *   iframe's unscaled space to screen space (zoom-aware) and applied
 *   imperatively, so scrolling and zooming never re-render React. It opens
 *   below the "/", flips above when only that side fits, and otherwise
 *   scrolls within the roomier side (see `placeMenu`).
 */

import React, {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import type { EditorState } from "@tiptap/pm/state";
import { useFrameScheduler } from "@/hooks/use-frame-scheduler";
import { useSlashMenu } from "@/hooks/use-slash-menu";
import { useCanvasTextEditorStore } from "@/stores/editor/useCanvasTextEditorStore";
import { useEditorStore } from "@/stores/editor/useEditorStore";
import { useMergeTagStore } from "@/stores/editor/useMergeTagStore";
import {
  useSlashMenuStore,
  type SlashMenuSession,
} from "@/stores/editor/useSlashMenuStore";
import {
  mapIframeRectToContainer,
  placeMenu,
} from "@/lib/text-selection-anchor";
import {
  buildMergeTagSlashItems,
  getSlashMenuContext,
  runSlashMenuItem,
  type SlashMenuItem,
} from "@/lib/editor/slash-menu-items";
import type { Layer } from "@/types/funnel";
import SlashMenuCard from "./SlashMenuCard";

interface SlashMenuProps {
  /** The canvas iframe element */
  iframeElement: HTMLIFrameElement | null;
  /** The canvas viewport element (same box the toolbar measures against) */
  containerElement: HTMLElement | null;
  /** Current canvas zoom percentage (100 = 100%) */
  zoom: number;
  /** The layer being edited inline */
  editingLayer: Layer | null;
  /** Applies a partial update to a layer (same updater the canvas uses) */
  onLayerUpdate: (layerId: string, updates: Partial<Layer>) => void;
}

const HIDDEN_STYLE: React.CSSProperties = { display: "none" };

/** Tallest the menu gets before its list scrolls (px). */
const MENU_MAX_HEIGHT = 320;

function SlashMenuImpl({
  iframeElement,
  containerElement,
  zoom,
  editingLayer,
  onLayerUpdate,
}: SlashMenuProps) {
  // This menu serves the inline canvas editor only.
  const canvasEditor = useCanvasTextEditorStore((s) => s.editor);

  // Result pages add a "Dynamic data" group (merge tags).
  const mergeTagCatalog = useMergeTagStore((s) => s.catalog);
  const mergeTagItems = useMemo(
    () => buildMergeTagSlashItems(mergeTagCatalog),
    [mergeTagCatalog],
  );

  const getContext = useCallback(
    (state: EditorState) => {
      const context = getSlashMenuContext(editingLayer, state);
      return context && mergeTagItems.length > 0
        ? { ...context, extraItems: mergeTagItems }
        : context;
    },
    [editingLayer, mergeTagItems],
  );
  const run = useCallback(
    (item: SlashMenuItem, session: SlashMenuSession) => {
      if (!editingLayer) return;
      runSlashMenuItem(item, {
        editor: session.editor,
        range: session.range,
        layer: editingLayer,
        onLayerUpdate,
        // Nothing is highlighted, so the picker hangs from the caret.
        onOpenMergeTagPicker: () =>
          useMergeTagStore.getState().setPickerOpen(true, "caret"),
      });
    },
    [editingLayer, onLayerUpdate],
  );

  const listRef = useRef<HTMLDivElement>(null);
  const menu = useSlashMenu({ editor: canvasEditor, getContext, run, listRef });
  const { session, sections } = menu;
  const sessionEditor = session?.editor ?? null;
  const visible = menu.open && Boolean(iframeElement && containerElement);

  // ── Positioning ────────────────────────────────────────────────────────────

  const menuRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(zoom);
  /** True while something else owns the canvas (sidebar resize, context menu). */
  const blockedRef = useRef(false);

  const position = useCallback(() => {
    const el = menuRef.current;
    if (!el) return;
    const hide = () => {
      if (el.style.display !== "none") el.style.display = "none";
    };

    const current = useSlashMenuStore.getState().session;
    const card = cardRef.current;
    const list = listRef.current;
    if (
      !current ||
      current.editor !== useCanvasTextEditorStore.getState().editor ||
      !card ||
      !list ||
      !iframeElement ||
      !containerElement ||
      blockedRef.current
    ) {
      hide();
      return;
    }

    const rect = current.getAnchorRect();
    if (!rect) {
      hide();
      return;
    }

    const anchor = mapIframeRectToContainer(
      rect,
      iframeElement.getBoundingClientRect(),
      containerElement.getBoundingClientRect(),
      zoomRef.current / 100,
    );

    // Must be displayed to be measured; both happen before the next paint.
    el.style.display = "block";
    // Natural height: the full list plus the card's border.
    const chrome = card.offsetHeight - list.offsetHeight;
    const natural = Math.min(list.scrollHeight + chrome, MENU_MAX_HEIGHT);
    const placement = placeMenu(
      anchor,
      { width: el.offsetWidth, height: natural },
      {
        width: containerElement.clientWidth,
        height: containerElement.clientHeight,
      },
    );
    if (!placement) {
      hide();
      return;
    }
    el.style.maxHeight = `${Math.round(placement.maxHeight)}px`;
    el.style.transform = `translate3d(${Math.round(placement.left)}px, ${Math.round(placement.top)}px, 0)`;
    card.style.transformOrigin =
      placement.placement === "below" ? "top left" : "bottom left";
  }, [iframeElement, containerElement]);

  const { schedule } = useFrameScheduler(position);

  // Place it before paint on open and on every keystroke (the list changes
  // height), then once more on the next frame in case layout was still moving.
  useLayoutEffect(() => {
    if (!visible) return;
    position();
    schedule();
  }, [visible, session, sections, position, schedule]);

  // Zoom changes shift every rect inside the iframe; the transform may animate.
  useEffect(() => {
    zoomRef.current = zoom;
    schedule();
    const id = setTimeout(schedule, 200);
    return () => clearTimeout(id);
  }, [zoom, schedule]);

  // Content / layout / scroll listeners while a session is open.
  useEffect(() => {
    if (!sessionEditor || !iframeElement || !containerElement) return;
    const iframeDoc = iframeElement.contentDocument;
    if (!iframeDoc) return;

    let editorDom: HTMLElement;
    try {
      editorDom = sessionEditor.view.dom;
    } catch {
      return; // view not mounted yet
    }

    sessionEditor.on("transaction", schedule);
    containerElement.addEventListener("scroll", schedule, { passive: true });
    iframeDoc.addEventListener("scroll", schedule, {
      passive: true,
      capture: true,
    });
    window.addEventListener("resize", schedule, { passive: true });
    window.addEventListener("viewportChange", schedule);

    const resizeObserver = new ResizeObserver(schedule);
    resizeObserver.observe(editorDom);
    resizeObserver.observe(iframeElement);
    if (iframeDoc.body) resizeObserver.observe(iframeDoc.body);

    const syncBlocked = (state: ReturnType<typeof useEditorStore.getState>) => {
      const blocked = !!(
        state.isSidebarResizing || state.isCanvasContextMenuOpen
      );
      if (blocked === blockedRef.current) return;
      blockedRef.current = blocked;
      schedule();
    };
    syncBlocked(useEditorStore.getState());
    const unsubscribe = useEditorStore.subscribe(syncBlocked);

    return () => {
      sessionEditor.off("transaction", schedule);
      containerElement.removeEventListener("scroll", schedule);
      iframeDoc.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("viewportChange", schedule);
      resizeObserver.disconnect();
      unsubscribe();
    };
  }, [sessionEditor, iframeElement, containerElement, schedule]);

  if (!visible) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-50 overflow-hidden">
      <div
        ref={menuRef}
        data-slash-menu
        onMouseDown={(e) => e.preventDefault()}
        className="pointer-events-auto absolute top-0 left-0 w-60 will-change-transform select-none"
        style={HIDDEN_STYLE}
      >
        <SlashMenuCard
          menu={menu}
          tone="dark"
          cardRef={cardRef}
          listRef={listRef}
        />
      </div>
    </div>
  );
}

export const SlashMenu = memo(SlashMenuImpl);
export default SlashMenu;

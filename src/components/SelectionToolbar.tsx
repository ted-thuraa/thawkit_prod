"use client";

/**
 * SelectionToolbar
 *
 * Floating action bar anchored to the top of the currently selected canvas
 * element: [move] [LABEL] [←] [→] [copy] [delete] [edit].
 *
 * Phase 2: the Edit button toggles the RightPanel drawer (see
 * RightPanelDrawer). The remaining buttons are still display-only.
 *
 * Result pages append a personalize (◇) button whenever the selection is a
 * top-level section or sits inside one. It opens that SECTION's Personalize
 * popover (personalization is section-level), and is filled when the section
 * already has rules. Other pages never get it.
 *
 * Result pages also give text blocks an "Edit text" button that starts
 * inline editing (like a double-click). Merge tags are then inserted from the
 * text-formatting toolbar's `{ }` or the slash menu.
 *
 * Positioning is imperative, like the outlines in SelectionOverlay: the
 * overlay measures the selected element and calls `handle.position(anchor)`
 * from its existing scroll / resize / mutation / zoom pipeline. This keeps
 * the toolbar glued to the outline with zero React re-renders per frame.
 *
 * `anchor` is the selected element's rect in the overlay's own coordinate
 * space (the overlay root is the toolbar's offset parent).
 */

import React, {
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Diamond,
  Move,
  Pencil,
  TextCursorInput,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { usePersonalizeToggle } from "@/hooks/use-personalize-toggle";
import { useEditorStore } from "@/stores/editor/useEditorStore";

export interface SelectionToolbarAnchor {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface SelectionToolbarHandle {
  /** Re-anchor the toolbar. Pass null to hide it (e.g. during scroll). */
  position: (anchor: SelectionToolbarAnchor | null) => void;
}

interface SelectionToolbarProps {
  ref?: React.Ref<SelectionToolbarHandle>;
  /** Element identifier shown in the bar (rendered uppercase, e.g. DIV) */
  label: string;
  /** Hide without losing the last anchor (text editing, multi-select, ...) */
  hidden: boolean;
  /** Matches the outline color: green while a UI state (hover, etc.) is active */
  accent: "blue" | "green";
  /**
   * Result pages only: the section the personalize (◇) button opens (the
   * selected section, or the section around the selected block). Null or
   * absent: no button.
   */
  personalizeSectionId?: string | null;
  /**
   * Result pages: the selected text block's "Edit text" button (starts
   * inline editing). Null or absent: no button.
   */
  onEditText?: (() => void) | null;
}

/** Gap between toolbar bottom and the element's outline (outline is 1px). */
const GAP = 2;
/** Minimum distance kept from the edges of the canvas viewport. */
const EDGE = 4;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

function ToolbarButton({
  label,
  hoverClass,
  onClick,
  pressed,
  pressedClass,
  children,
  ...rest
}: {
  label: string;
  hoverClass: string;
  onClick?: () => void;
  /** Toggle state; renders aria-pressed and the pressed style when defined */
  pressed?: boolean;
  pressedClass?: string;
  children: React.ReactNode;
} & Omit<
  React.ComponentPropsWithoutRef<"button">,
  "onClick" | "children" | "className" | "type"
>) {
  return (
    <button
      {...rest}
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      tabIndex={-1}
      onClick={onClick}
      className={cn(
        "flex size-[18px] shrink-0 items-center justify-center rounded-[3px] outline-none transition-colors",
        hoverClass,
        pressed && pressedClass,
      )}
    >
      {children}
    </button>
  );
}

/** Result pages: opens the section's Personalize popover. */
function PersonalizeButton({
  sectionId,
  hoverClass,
  pressedClass,
}: {
  sectionId: string;
  hoverClass: string;
  pressedClass: string;
}) {
  const { open, personalized, toggle } = usePersonalizeToggle(sectionId);
  return (
    <ToolbarButton
      label="Personalize section"
      title={personalized ? "Personalize section (has rules)" : "Personalize section"}
      hoverClass={hoverClass}
      onClick={toggle}
      pressed={open}
      pressedClass={pressedClass}
      // The popover ignores outside clicks on its own trigger, so this
      // button's click is what closes it (instead of close-then-reopen).
      data-personalize-trigger=""
    >
      <Diamond
        className="size-3"
        strokeWidth={2.25}
        fill={personalized ? "currentColor" : "none"}
      />
    </ToolbarButton>
  );
}

export function SelectionToolbar({
  ref,
  label,
  hidden,
  accent,
  personalizeSectionId,
  onEditText,
}: SelectionToolbarProps) {
  const elRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<SelectionToolbarAnchor | null>(null);
  const hiddenRef = useRef(hidden);

  // Edit button toggles the RightPanel drawer. The action is stable; the flag
  // only drives this button's pressed state (no extra re-renders elsewhere).
  const isRightPanelOpen = useEditorStore((state) => state.isRightPanelOpen);
  const toggleRightPanel = useEditorStore((state) => state.toggleRightPanel);

  const apply = useCallback(() => {
    const el = elRef.current;
    if (!el) return;

    const bounds = el.parentElement;
    const anchor = anchorRef.current;
    if (!anchor || hiddenRef.current || !bounds) {
      el.style.display = "none";
      return;
    }

    const viewportW = bounds.clientWidth;
    const viewportH = bounds.clientHeight;

    // Element is entirely outside the canvas viewport → nothing to anchor to.
    if (
      anchor.top + anchor.height < 0 ||
      anchor.top > viewportH ||
      anchor.left + anchor.width < 0 ||
      anchor.left > viewportW
    ) {
      el.style.display = "none";
      return;
    }

    // Must be displayed to be measured.
    el.style.display = "flex";
    const toolbarW = el.offsetWidth;
    const toolbarH = el.offsetHeight;

    // 1. Preferred: above the element.
    let top = anchor.top - toolbarH - GAP;

    if (top < EDGE) {
      if (anchor.top >= EDGE) {
        // 2. No room above → flip below if it fits, else stay at the top edge.
        const below = anchor.top + anchor.height + GAP;
        top = below + toolbarH <= viewportH - EDGE ? below : EDGE;
      } else {
        // 3. Element top is scrolled off → stick to the visible top edge.
        top = EDGE;
      }
    }

    top = clamp(top, EDGE, Math.max(EDGE, viewportH - toolbarH - EDGE));
    // Left-aligned to the element, clamped inside the viewport.
    const left = clamp(
      anchor.left,
      EDGE,
      Math.max(EDGE, viewportW - toolbarW - EDGE),
    );

    el.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      position: (anchor) => {
        anchorRef.current = anchor;
        apply();
      },
    }),
    [apply],
  );

  // Re-apply when visibility, label or the button set (→ toolbar width) changes.
  const hasPersonalize = Boolean(personalizeSectionId);
  const hasEditText = Boolean(onEditText);
  useLayoutEffect(() => {
    hiddenRef.current = hidden;
    apply();
  }, [hidden, label, hasPersonalize, hasEditText, apply]);

  const isGreen = accent === "green";
  const hoverClass = isGreen ? "hover:bg-black/10" : "hover:bg-white/20";
  const pressedClass = isGreen ? "bg-black/15" : "bg-white/25";

  return (
    <div
      ref={elRef}
      role="toolbar"
      aria-label="Element actions"
      data-selection-toolbar
      // Keep focus/selection where it is; the overlay root is pointer-events-none
      // so the toolbar opts back in below.
      onMouseDown={(e) => e.preventDefault()}
      className={cn(
        "pointer-events-auto absolute top-0 left-0 z-10 h-[22px] items-center gap-px rounded-[5px] px-0.5 shadow-sm select-none will-change-transform",
        isGreen ? "bg-[#8dd92f] text-neutral-900" : "bg-blue-500 text-white",
      )}
      style={{ display: "none" }}
    >
      <ToolbarButton label="Move" hoverClass={hoverClass}>
        <Move className="size-3" strokeWidth={2.25} />
      </ToolbarButton>

      <span className="max-w-[140px] truncate px-1 text-[10px] leading-none font-bold tracking-wide uppercase">
        {label}
      </span>

      <ToolbarButton label="Move backward" hoverClass={hoverClass}>
        <ArrowLeft className="size-3" strokeWidth={2.25} />
      </ToolbarButton>
      <ToolbarButton label="Move forward" hoverClass={hoverClass}>
        <ArrowRight className="size-3" strokeWidth={2.25} />
      </ToolbarButton>
      <ToolbarButton label="Duplicate" hoverClass={hoverClass}>
        <Copy className="size-3" strokeWidth={2.25} />
      </ToolbarButton>
      <ToolbarButton label="Delete" hoverClass={hoverClass}>
        <Trash2 className="size-3" strokeWidth={2.25} />
      </ToolbarButton>
      <ToolbarButton
        label="Edit"
        hoverClass={hoverClass}
        onClick={toggleRightPanel}
        pressed={isRightPanelOpen}
        pressedClass={pressedClass}
      >
        <Pencil className="size-3" strokeWidth={2.25} />
      </ToolbarButton>
      {onEditText && (
        <ToolbarButton
          label="Edit text"
          title="Edit text"
          hoverClass={hoverClass}
          onClick={onEditText}
        >
          <TextCursorInput className="size-3" strokeWidth={2.25} />
        </ToolbarButton>
      )}
      {personalizeSectionId && (
        <PersonalizeButton
          sectionId={personalizeSectionId}
          hoverClass={hoverClass}
          pressedClass={pressedClass}
        />
      )}
    </div>
  );
}

export default SelectionToolbar;

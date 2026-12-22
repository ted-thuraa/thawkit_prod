// path: src/app/(main)/campaign/[campaignId]/edit/_components/result/VersionPill.tsx
"use client";

import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ChevronDown, Diamond, Eye } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  DEFAULT_VERSION,
  findSection,
  listReachableVersions,
  resolveShownVersion,
  type VersionKey,
} from "@/lib/personalization";
import { useEditorStore } from "@/stores/editor/useEditorStore";
import { usePagesStore } from "@/stores/editor/usePagesStore";
import {
  selectPersonalizationContext,
  useResultPreviewStore,
} from "@/stores/editor/useResultPreviewStore";
import { useScoreTiersStore } from "@/stores/editor/useScoreTiersStore";
import type { Layer } from "@/types/funnel";
import { TierDot } from "./personalize-controls";
import {
  tierLabelList,
  versionCountLabel,
  versionName,
} from "./versions-copy";

/**
 * The version pill (spec §8): above the selection's top-right corner while
 * the selected section, or the section around the selected block, has tier
 * versions. "● Low · 2 versions ⌄" names the version on the canvas and how
 * many versions respondents can get.
 *
 * PEEK. The dropdown lists those versions; picking one shows it on the
 * canvas without changing the previewed tier (`useResultPreviewStore.peek`),
 * and closing the dropdown reverts. Picking the version the preview already
 * shows ends the peek. A peeked section is view-only: edits to it are
 * dropped (`applyEditorLayerUpdate`) and inline editing can't start there.
 * The dropdown is non-modal, so the canvas can still scroll while peeking;
 * clicking into the canvas closes it.
 *
 * POSITIONING is imperative, like `SelectionToolbar`: `SelectionOverlay`
 * calls `position(anchor)` with the selected outline's rect from its scroll /
 * resize / mutation pipeline, right after the toolbar's. The pill keeps the
 * toolbar's height and flip rules, so the two always sit on the same line,
 * and it never overlaps the toolbar.
 */

export interface VersionPillAnchor {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface VersionPillHandle {
  /** Re-anchor the pill. Null hides it (e.g. during scroll). */
  position: (anchor: VersionPillAnchor | null) => void;
}

interface VersionPillProps {
  ref?: React.Ref<VersionPillHandle>;
  /** The section whose versions the pill shows; null = no pill. */
  sectionId: string | null;
  /** Hidden with the toolbar (text editing, multi-select, …). */
  hidden: boolean;
}

/** Gap between the pill's bottom and the outline (as the toolbar). */
const GAP = 2;
/** Minimum distance kept from the canvas edges. */
const EDGE = 4;
/** Space kept between the toolbar and the pill. */
const TOOLBAR_GAP = 4;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

/** Ends a peek at `sectionId`, if there is one. */
function endPeek(sectionId: string | null): void {
  if (!sectionId) return;
  const preview = useResultPreviewStore.getState();
  if (preview.peek?.sectionId === sectionId) preview.setPeek(null);
}

export function VersionPill({ ref, sectionId, hidden }: VersionPillProps) {
  const elRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<VersionPillAnchor | null>(null);
  const hiddenRef = useRef(hidden);
  const activeRef = useRef(false);

  const pageId = useEditorStore((state) => state.currentPageId);
  const tiers = useScoreTiersStore((state) => state.tiers);
  // The versions alone: block edits inside the section don't re-render this.
  const versions = usePagesStore((state) =>
    pageId && sectionId
      ? findSection(state.pagesByPageId[pageId]?.layers, sectionId)
          ?.personalization?.versions
      : undefined,
  );
  const options = useMemo(
    () => listReachableVersions(versions, tiers),
    [versions, tiers],
  );
  // Shown only once some tier has its own version (spec §7 step 5).
  const active =
    sectionId !== null && options.some((option) => option.key !== DEFAULT_VERSION);

  // What `resolveShownVersion` needs of the section.
  const sectionShape = useMemo<Layer | null>(
    () =>
      sectionId && versions
        ? { id: sectionId, name: "section", personalization: { versions } }
        : null,
    [sectionId, versions],
  );
  const shown = useResultPreviewStore((state) =>
    sectionShape
      ? resolveShownVersion(sectionShape, selectPersonalizationContext(state, tiers))
      : DEFAULT_VERSION,
  );
  const peeking = useResultPreviewStore(
    (state) => sectionId !== null && state.peek?.sectionId === sectionId,
  );

  const [open, setOpen] = useState(false);
  // A pill that is hidden (text editing, multi-select) or loses its versions
  // closes its list, so it doesn't pop open again when it comes back.
  const visible = active && !hidden;
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (!visible) setOpen(false);
  }

  // A peek never outlives the pill's section: it ends when the selection
  // moves to another section or the pill unmounts…
  useEffect(() => () => endPeek(sectionId), [sectionId]);
  // …and when the pill is hidden or loses its versions.
  useEffect(() => {
    if (!visible) endPeek(sectionId);
  }, [visible, sectionId]);

  // Closing the dropdown ends the peek.
  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) endPeek(sectionId);
  };

  const peekAt = (version: VersionKey) => {
    if (!sectionId || !sectionShape) return;
    const preview = useResultPreviewStore.getState();
    // What the preview itself shows: picking it ends the peek.
    const live = resolveShownVersion(
      sectionShape,
      selectPersonalizationContext({ ...preview, peek: null }, tiers),
    );
    preview.setPeek(version === live ? null : { sectionId, version });
  };

  const apply = useCallback(() => {
    const el = elRef.current;
    if (!el) return;
    const bounds = el.parentElement;
    const anchor = anchorRef.current;
    if (!anchor || hiddenRef.current || !activeRef.current || !bounds) {
      el.style.display = "none";
      return;
    }

    const viewportW = bounds.clientWidth;
    const viewportH = bounds.clientHeight;
    if (
      anchor.top + anchor.height < 0 ||
      anchor.top > viewportH ||
      anchor.left + anchor.width < 0 ||
      anchor.left > viewportW
    ) {
      el.style.display = "none";
      return;
    }

    el.style.display = "flex";
    const pillW = el.offsetWidth;
    const pillH = el.offsetHeight;

    // Same vertical rules as the toolbar: above, else below, else pinned.
    let top = anchor.top - pillH - GAP;
    if (top < EDGE) {
      if (anchor.top >= EDGE) {
        const below = anchor.top + anchor.height + GAP;
        top = below + pillH <= viewportH - EDGE ? below : EDGE;
      } else {
        top = EDGE;
      }
    }
    top = clamp(top, EDGE, Math.max(EDGE, viewportH - pillH - EDGE));

    // Right-aligned to the element, but never over the toolbar (positioned
    // just before this, on the same line).
    let left = anchor.left + anchor.width - pillW;
    const toolbar = bounds.querySelector<HTMLElement>("[data-selection-toolbar]");
    if (toolbar && toolbar.style.display !== "none") {
      const toolbarRight =
        toolbar.getBoundingClientRect().right - bounds.getBoundingClientRect().left;
      left = Math.max(left, toolbarRight + TOOLBAR_GAP);
    }
    left = clamp(left, EDGE, Math.max(EDGE, viewportW - pillW - EDGE));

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

  const name = versionName(shown, tiers);
  const meta = peeking ? "Peeking" : versionCountLabel(options.length);
  // Re-apply when visibility or the pill's width changes.
  useLayoutEffect(() => {
    hiddenRef.current = hidden;
    activeRef.current = active;
    apply();
  }, [hidden, active, name, meta, apply]);

  const tierById = new Map(tiers.map((tier) => [tier.id, tier]));
  const shownTier = tierById.get(shown);

  return (
    <div
      ref={elRef}
      data-version-pill
      // Keep focus where it is; the overlay root is pointer-events-none.
      onMouseDown={(event) => event.preventDefault()}
      className="pointer-events-auto absolute top-0 left-0 z-10 h-[22px] items-center will-change-transform select-none"
      style={{ display: "none" }}
    >
      {active && (
        <DropdownMenu open={open} onOpenChange={onOpenChange} modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title={
                peeking
                  ? `Peeking at ${name}. Close the list to go back.`
                  : `${name} is on the canvas. Click to peek at another version.`
              }
              className={cn(
                "inline-flex h-[22px] items-center gap-1.5 rounded-full border bg-background pr-1.5 pl-2 text-[11px] font-medium shadow-sm outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
                peeking && "border-blue-500 text-blue-600 dark:text-blue-400",
              )}
            >
              {shownTier ? (
                <TierDot color={shownTier.color} />
              ) : (
                <Diamond aria-hidden className="size-2.5" strokeWidth={2.5} fill="currentColor" />
              )}
              <span className="sr-only">Version: </span>
              <span className="max-w-28 truncate">{name}</span>
              <span className="flex items-center gap-1 text-muted-foreground">
                {peeking && <Eye aria-hidden className="size-3" />}
                {meta}
              </span>
              <ChevronDown aria-hidden className="size-3 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="w-56"
            // Hidden with the pill while the canvas scrolls.
            hideWhenDetached
            // Follows the pill, which moves by transform.
            updatePositionStrategy="always"
            // The canvas keeps focus handling of its own.
            onCloseAutoFocus={(event) => event.preventDefault()}
          >
            <DropdownMenuLabel className="text-[10px] font-semibold tracking-wider uppercase">
              Peek at a version
            </DropdownMenuLabel>
            <DropdownMenuRadioGroup value={shown} onValueChange={peekAt}>
              {options.map((option) => {
                const tier = tierById.get(option.key);
                return (
                  <DropdownMenuRadioItem
                    key={option.key}
                    value={option.key}
                    // Stay open: closing is what ends the peek.
                    onSelect={(event) => event.preventDefault()}
                  >
                    {tier ? (
                      <TierDot color={tier.color} />
                    ) : (
                      <Diamond aria-hidden className="size-3" strokeWidth={2.25} fill="currentColor" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {versionName(option.key, tiers)}
                      </span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        Seen by {tierLabelList(option.tierIds, tiers)}
                      </span>
                    </span>
                  </DropdownMenuRadioItem>
                );
              })}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

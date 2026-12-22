// path: src/app/(main)/campaign/[campaignId]/edit/_components/result/PersonalizePopover.tsx
"use client";

import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import {
  evaluateSectionVisibility,
  findSection,
  jsonEqual,
  locateInSection,
  setSectionVisibility,
  tierIdFor,
} from "@/lib/personalization";
import type { ScoringCategory } from "@/lib/scoring/compute-scores";
import { formatScoreTierRange } from "@/lib/scoring/score-tiers";
import type { ScoreTier } from "@/lib/scoring/score-tier-defaults";
import { useFunnelScoringModel } from "@/hooks/use-funnel-scoring-model";
import { useEditorStore } from "@/stores/editor/useEditorStore";
import { EMPTY_LAYERS, usePagesStore } from "@/stores/editor/usePagesStore";
import { useResultPreviewStore } from "@/stores/editor/useResultPreviewStore";
import { useScoreTiersStore } from "@/stores/editor/useScoreTiersStore";
import type { SectionVisibility } from "@/types/funnel";
import { Notice, ScoreSelect } from "./personalize-controls";
import { SectionVersionsPanel } from "./SectionVersionsPanel";
import { readableTextColor } from "./tier-style";
import {
  describePreview,
  describeVisibility,
  isScoreRefAvailable,
  selectedTiers,
  visibilityChoiceOf,
  type VisibilityChoice,
} from "./visibility-copy";

/**
 * The Personalize popover (spec §6), opened by the selection toolbar's ◇
 * button on result pages. It edits ONE section's rules; a block's ◇ opens
 * its section's popover.
 *
 *   "Who sees this?" (§6)
 *     Everyone | Some visitors | Nobody
 *     Some visitors → [By score level] [By audience, later] [Sign-up, later]
 *                     score select + tier chips, with a live status.
 *   "Different versions by score" (§7): `SectionVersionsPanel`.
 *
 * LIFECYCLE. Open state is `useResultPreviewStore.personalizeSectionId`. The
 * popover closes when its section is deleted, when the selection leaves the
 * section, on a page change, and when the canvas overlays unmount. Clicks on
 * the canvas don't close it (they can't reach this document anyway, and
 * selecting a block of the same section keeps it open on purpose).
 *
 * WRITES go through the pure `lib/personalization` operations and the pages
 * store, so they autosave like any other edit. Tier chips only ever write
 * current tier ids, which also drops ids of tiers deleted since.
 */

interface PersonalizePopoverProps {
  pageId: string;
  /** The canvas iframe: the section is measured inside it. */
  iframeElement: HTMLIFrameElement;
  /** The canvas's visible area: the popover's anchor stays inside it. */
  containerElement: HTMLElement | null;
  /** Canvas zoom, in percent. */
  zoom: number;
}

type TiersRule = Extract<SectionVisibility, { mode: "tiers" }>;

interface Measurable {
  getBoundingClientRect(): DOMRect;
}

interface AnchorGeometry {
  iframeElement: HTMLIFrameElement;
  containerElement: HTMLElement | null;
  zoom: number;
  sectionId: string | null;
}

/** How far inside the section's top-right corner the popover hangs. */
const ANCHOR_INSET = 8;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max));

function pointRect(x: number, y: number): DOMRect {
  return {
    x,
    y,
    width: 0,
    height: 0,
    top: y,
    left: x,
    right: x,
    bottom: y,
    toJSON: () => ({ x, y }),
  } as DOMRect;
}

/**
 * The anchor: a point just inside the section's top-right corner, kept within
 * the visible canvas so the popover stays on screen while the section scrolls.
 * Inner rects are in the iframe's unscaled layout space (the canvas scales
 * with a CSS transform), hence the zoom factor, as in `SelectionOverlay`.
 */
function sectionAnchorRect({
  iframeElement,
  containerElement,
  zoom,
  sectionId,
}: AnchorGeometry): DOMRect {
  const iframeRect = iframeElement.getBoundingClientRect();
  const bounds = containerElement?.getBoundingClientRect() ?? iframeRect;

  let element: Element | null = null;
  if (sectionId) {
    try {
      element =
        iframeElement.contentDocument?.querySelector(
          `[data-layer-id="${sectionId}"]`,
        ) ?? null;
    } catch {
      element = null; // an id that isn't a valid selector
    }
  }

  let right = bounds.right;
  let top = bounds.top;
  if (element) {
    const rect = element.getBoundingClientRect();
    const scale = zoom / 100;
    right = iframeRect.left + rect.right * scale;
    top = iframeRect.top + rect.top * scale;
  }

  return pointRect(
    clamp(right - ANCHOR_INSET, bounds.left + ANCHOR_INSET, bounds.right - ANCHOR_INSET),
    clamp(top + ANCHOR_INSET, bounds.top + ANCHOR_INSET, bounds.bottom - ANCHOR_INSET),
  );
}

function closePopover(): void {
  useResultPreviewStore.getState().setPersonalizeSectionId(null);
}

export function PersonalizePopover({
  pageId,
  iframeElement,
  containerElement,
  zoom,
}: PersonalizePopoverProps) {
  const sectionId = useResultPreviewStore((state) => state.personalizeSectionId);
  const sectionExists = usePagesStore((state) =>
    sectionId
      ? findSection(state.pagesByPageId[pageId]?.layers, sectionId) !== null
      : false,
  );
  const selectedLayerId = useEditorStore((state) => state.selectedLayerId);

  // A popover belongs to one page's section: close it on a page change and
  // when the canvas overlays unmount (preview mode, Pages tab, …).
  useEffect(() => closePopover, [pageId]);

  // Close when the section is gone or the selection leaves it.
  useEffect(() => {
    if (!sectionId) return;
    const layers =
      usePagesStore.getState().pagesByPageId[pageId]?.layers ?? EMPTY_LAYERS;
    const stillInSection =
      sectionExists &&
      selectedLayerId !== null &&
      locateInSection(layers, selectedLayerId)?.section.id === sectionId;
    if (!stillInSection) closePopover();
  }, [pageId, sectionId, sectionExists, selectedLayerId]);

  // The anchor reads the latest geometry when Radix measures it (every frame
  // while open, so it follows the canvas's scroll inside the iframe).
  const geometryRef = useRef<AnchorGeometry>({
    iframeElement,
    containerElement,
    zoom,
    sectionId,
  });
  useLayoutEffect(() => {
    geometryRef.current = { iframeElement, containerElement, zoom, sectionId };
  }, [iframeElement, containerElement, zoom, sectionId]);
  const [anchorRef] = useState<React.RefObject<Measurable>>(() => ({
    current: {
      getBoundingClientRect: () => sectionAnchorRect(geometryRef.current),
    },
  }));

  // Pointer-downs on the ◇ trigger (it toggles the popover itself) and focus
  // moving into the canvas iframe (selecting a block of this section) must
  // not dismiss it.
  const keepOpenFor = useCallback(
    (event: Event) => {
      const target = event.target;
      if (
        target === iframeElement ||
        (target instanceof Element &&
          target.closest("[data-personalize-trigger]"))
      ) {
        event.preventDefault();
      }
    },
    [iframeElement],
  );

  if (!sectionId || !sectionExists) return null;

  return (
    <Popover
      open
      onOpenChange={(open) => {
        if (!open) closePopover();
      }}
    >
      <PopoverAnchor virtualRef={anchorRef} />
      <PersonalizePanel
        key={sectionId}
        pageId={pageId}
        sectionId={sectionId}
        onInteractOutside={keepOpenFor}
      />
    </Popover>
  );
}

// ─── Panel ──────────────────────────────────────────────────────────────────

interface PersonalizePanelProps {
  pageId: string;
  sectionId: string;
  onInteractOutside: (event: Event) => void;
}

function PersonalizePanel({
  pageId,
  sectionId,
  onInteractOutside,
}: PersonalizePanelProps) {
  const titleId = useId();
  const headingId = useId();

  const visibility = usePagesStore(
    (state) =>
      findSection(state.pagesByPageId[pageId]?.layers, sectionId)
        ?.personalization?.visibility,
  );
  const tiers = useScoreTiersStore((state) => state.tiers);
  const model = useFunnelScoringModel();
  const scoredCategories = useMemo(
    () => model.categories.filter((category) => !category.excluded),
    [model.categories],
  );

  const writeVisibility = useCallback(
    (next: SectionVisibility | undefined) => {
      const pages = usePagesStore.getState();
      const current = findSection(pages.pagesByPageId[pageId]?.layers, sectionId);
      if (!current) return;
      const updated = setSectionVisibility(current, next);
      if (jsonEqual(updated.personalization, current.personalization)) return;
      pages.updateLayer(pageId, sectionId, {
        personalization: updated.personalization,
      });
    },
    [pageId, sectionId],
  );

  // "Some visitors" after "Everyone" brings back the last score rule set in
  // this popover, instead of starting over.
  const lastTiersRule = useRef<TiersRule | null>(
    visibility?.mode === "tiers" ? visibility : null,
  );
  useEffect(() => {
    if (visibility?.mode === "tiers") lastTiersRule.current = visibility;
  }, [visibility]);

  const choice = visibilityChoiceOf(visibility);
  const choose = (next: VisibilityChoice) => {
    if (next === choice) return;
    if (next === "everyone") writeVisibility(undefined);
    else if (next === "nobody") writeVisibility({ mode: "nobody" });
    else {
      writeVisibility(
        lastTiersRule.current ?? {
          mode: "tiers",
          score: { kind: "overall" },
          tierIds: [],
        },
      );
    }
  };

  // What the rule means for the previewed respondent. Both selectors return
  // primitives, so dragging a slider re-renders only when they change.
  const previewReason = useResultPreviewStore((state) =>
    visibility
      ? evaluateSectionVisibility(
          { visibility },
          { overall: state.overall, categories: state.categories },
          tiers,
        ).reason
      : null,
  );
  const previewTierId = useResultPreviewStore((state) =>
    visibility?.mode === "tiers"
      ? tierIdFor(
          visibility.score,
          { overall: state.overall, categories: state.categories },
          tiers,
        )
      : null,
  );
  const previewTierLabel =
    tiers.find((tier) => tier.id === previewTierId)?.label ?? null;
  const previewNote = previewReason
    ? describePreview(previewReason, previewTierLabel)
    : null;
  const status = describeVisibility(visibility, tiers, model.categories);

  return (
    <PopoverContent
      side="bottom"
      align="end"
      sideOffset={0}
      collisionPadding={8}
      // Follows the section while the canvas scrolls inside the iframe.
      updatePositionStrategy="always"
      aria-labelledby={titleId}
      onInteractOutside={onInteractOutside}
      // There is no trigger element to return focus to.
      onCloseAutoFocus={(event) => event.preventDefault()}
      className="max-h-(--radix-popover-content-available-height) w-80 gap-3 overflow-y-auto p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={titleId} className="text-sm font-semibold">
          Personalize <span className="font-normal text-muted-foreground">· Section</span>
        </h2>
        <button
          type="button"
          aria-label="Close"
          onClick={closePopover}
          className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <section aria-labelledby={headingId} className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-3">
          <h3
            id={headingId}
            className="shrink-0 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase"
          >
            Who sees this?
          </h3>
          <p
            aria-live="polite"
            className="line-clamp-2 min-w-0 text-right text-[11px] leading-snug text-muted-foreground"
            title={status}
          >
            {status}
          </p>
        </div>

        <ToggleGroupPrimitive.Root
          type="single"
          value={choice}
          onValueChange={(value) => {
            // Radix lets a single toggle group be emptied; one option is always chosen.
            if (value) choose(value as VisibilityChoice);
          }}
          aria-labelledby={headingId}
          className="grid grid-cols-3 gap-0.5 rounded-lg bg-muted p-0.5"
        >
          <SegmentItem value="everyone">Everyone</SegmentItem>
          <SegmentItem value="some">Some visitors</SegmentItem>
          <SegmentItem value="nobody">Nobody</SegmentItem>
        </ToggleGroupPrimitive.Root>

        {visibility?.mode === "tiers" && (
          <ScoreLevelRule
            rule={visibility}
            tiers={tiers}
            categories={model.categories}
            scoredCategories={scoredCategories}
            categoriesLoading={model.status === "loading"}
            onChange={writeVisibility}
          />
        )}

        {previewNote && (
          <p className="text-[11px] leading-snug text-muted-foreground">
            {previewNote}
          </p>
        )}
      </section>

      <div aria-hidden className="h-px shrink-0 bg-border" />

      <SectionVersionsPanel
        pageId={pageId}
        sectionId={sectionId}
        tiers={tiers}
        categories={model.categories}
        scoredCategories={scoredCategories}
        categoriesLoading={model.status === "loading"}
      />
    </PopoverContent>
  );
}

function SegmentItem({
  value,
  children,
}: {
  value: VisibilityChoice;
  children: React.ReactNode;
}) {
  return (
    <ToggleGroupPrimitive.Item
      value={value}
      className="h-7 truncate rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm"
    >
      {children}
    </ToggleGroupPrimitive.Item>
  );
}

// ─── "Some visitors" → By score level ───────────────────────────────────────

interface ScoreLevelRuleProps {
  rule: TiersRule;
  tiers: readonly ScoreTier[];
  /** Every known category, excluded ones included (for labels and checks). */
  categories: readonly ScoringCategory[];
  /** The categories a rule can target. */
  scoredCategories: readonly ScoringCategory[];
  categoriesLoading: boolean;
  onChange: (next: TiersRule) => void;
}

function ScoreLevelRule({
  rule,
  tiers,
  categories,
  scoredCategories,
  categoriesLoading,
  onChange,
}: ScoreLevelRuleProps) {
  const selectId = useId();
  const available = isScoreRefAvailable(rule.score, categories);
  const selected = selectedTiers(rule.tierIds, tiers);
  const selectedIds = new Set(selected.map((tier) => tier.id));

  const toggleTier = (tierId: string) => {
    const next = new Set(selectedIds);
    if (next.has(tierId)) next.delete(tierId);
    else next.add(tierId);
    // Current tiers only, in tier order.
    onChange({
      ...rule,
      tierIds: tiers.filter((tier) => next.has(tier.id)).map((tier) => tier.id),
    });
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-lg border p-2.5">
      <div role="tablist" aria-label="Choose visitors" className="flex flex-wrap gap-1">
        <MethodTab selected>By score level</MethodTab>
        <MethodTab disabled>By audience</MethodTab>
        <MethodTab disabled>Sign-up</MethodTab>
      </div>

      <div className="flex items-center justify-between gap-3">
        <label htmlFor={selectId} className="shrink-0 text-xs text-muted-foreground">
          Score
        </label>
        <ScoreSelect
          id={selectId}
          className="w-44"
          value={rule.score}
          categories={categories}
          scoredCategories={scoredCategories}
          categoriesLoading={categoriesLoading}
          onChange={(score) => onChange({ ...rule, score })}
        />
      </div>

      {tiers.length > 0 ? (
        <div role="group" aria-label="Score tiers" className="flex flex-wrap gap-1">
          {tiers.map((tier) => (
            <TierToggle
              key={tier.id}
              tier={tier}
              pressed={selectedIds.has(tier.id)}
              onToggle={() => toggleTier(tier.id)}
            />
          ))}
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground">
          This funnel has no score tiers yet.
        </p>
      )}

      {!available && !categoriesLoading && (
        <Notice tone="warning">
          This score can&apos;t be calculated: its category was removed or
          excluded from scoring. Nobody sees this section until you pick
          another score.
        </Notice>
      )}
      {available && tiers.length > 0 && selected.length === 0 && (
        <Notice tone="info">
          Pick at least one tier. Until then, nobody sees this section.
        </Notice>
      )}
    </div>
  );
}

function MethodTab({
  selected = false,
  disabled = false,
  children,
}: {
  selected?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      disabled={disabled}
      title={disabled ? "Coming later" : undefined}
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        selected ? "bg-foreground text-background" : "text-muted-foreground",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      {children}
      {disabled && (
        <span className="text-[9px] font-normal tracking-wide uppercase">Soon</span>
      )}
    </button>
  );
}

function TierToggle({
  tier,
  pressed,
  onToggle,
}: {
  tier: ScoreTier;
  pressed: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onToggle}
      className={cn(
        "inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        !pressed && "text-foreground hover:bg-muted",
      )}
      style={
        pressed
          ? {
              backgroundColor: tier.color,
              borderColor: tier.color,
              color: readableTextColor(tier.color),
            }
          : undefined
      }
    >
      <span
        aria-hidden
        className="size-2 shrink-0 rounded-full"
        style={{ backgroundColor: pressed ? "currentColor" : tier.color }}
      />
      <span className="truncate">{tier.label}</span>
      <span className="shrink-0 opacity-70 tabular-nums">
        · {formatScoreTierRange(tier)}
      </span>
    </button>
  );
}

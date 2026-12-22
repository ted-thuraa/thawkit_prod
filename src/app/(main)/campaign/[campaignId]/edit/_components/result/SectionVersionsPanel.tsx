// path: src/app/(main)/campaign/[campaignId]/edit/_components/result/SectionVersionsPanel.tsx
"use client";

import React, { useCallback, useEffect, useId, useMemo, useState } from "react";
import {
  RadioGroup as RadioGroupPrimitive,
  Switch as SwitchPrimitive,
} from "radix-ui";
import { AlertTriangle, Diamond } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DEFAULT_VERSION,
  OVERALL_SCORE,
  addTierVersion,
  countDifferingBlocks,
  disableVersions,
  enableVersions,
  findSection,
  mapSections,
  removeTierVersion,
  resolveShownVersion,
  setVersionsBasedOn,
  summarizeSectionVersions,
  type TierVersionRow,
  type VersionKey,
} from "@/lib/personalization";
import type { ScoringCategory } from "@/lib/scoring/compute-scores";
import { formatScoreTierRange } from "@/lib/scoring/score-tiers";
import type { ScoreTier } from "@/lib/scoring/score-tier-defaults";
import { usePagesStore } from "@/stores/editor/usePagesStore";
import {
  finishCanvasTextEditing,
  selectPersonalizationContext,
  useResultPreviewStore,
} from "@/stores/editor/useResultPreviewStore";
import type { Layer } from "@/types/funnel";
import { Notice, ScoreSelect, TierDot } from "./personalize-controls";
import {
  DEFAULT_VERSION_NAME,
  TURN_OFF_DESCRIPTION,
  TURN_OFF_TITLE,
  VERSIONS_HELP,
  addedVersionNotice,
  describeDefaultAudience,
  describeDifferingBlocks,
  describeTierRow,
  describeVersionsSummary,
} from "./versions-copy";
import { isScoreRefAvailable } from "./visibility-copy";

/**
 * The Personalize popover's "Different versions by score" (spec §7).
 *
 *   [toggle]  On · 1 of 3 tiers differ
 *   Based on  [Overall score ▾]
 *   ◆ Everyone else      Also seen by Medium, High            [Edit]
 *   ● Low 0–39           1 block differs · Reset              [Showing]
 *   ● Medium 40–79       Follows Everyone else          [Add version]
 *
 * A version is a sparse overlay on the section's own content ("Everyone
 * else"): "Add version" starts it empty, edits made while its tier is
 * previewed fill it (`applyEditorLayerUpdate`), "Reset" deletes it. A row's
 * "Edit" switches the preview to that tier so the canvas shows it.
 *
 * NO UNDO in the editor, so the steps that lose content ask first: turning
 * versions off (pick the version everyone keeps) and resetting or deleting a
 * version that changes blocks. Every write first closes an open inline text
 * edit, so its pending text lands where it was typed.
 */

interface SectionVersionsPanelProps {
  pageId: string;
  sectionId: string;
  tiers: readonly ScoreTier[];
  /** Every known category, excluded ones included (for labels and checks). */
  categories: readonly ScoringCategory[];
  /** The categories versions can be based on. */
  scoredCategories: readonly ScoringCategory[];
  categoriesLoading: boolean;
}

/** How long the "Added a … version" confirmation stays. */
const NOTICE_MS = 6000;

interface PendingRemoval {
  tierId: string;
  title: string;
  description: string;
  action: string;
}

function changedBlocksPhrase(count: number): string {
  return count === 1 ? "Its changed block goes" : `Its ${count} changed blocks go`;
}

export function SectionVersionsPanel({
  pageId,
  sectionId,
  tiers,
  categories,
  scoredCategories,
  categoriesLoading,
}: SectionVersionsPanelProps) {
  const headingId = useId();
  const basedOnId = useId();

  const section = usePagesStore((state) =>
    findSection(state.pagesByPageId[pageId]?.layers, sectionId),
  );
  const summary = useMemo(
    () => (section ? summarizeSectionVersions(section, tiers) : null),
    [section, tiers],
  );
  // The version on the canvas (a peek included). A string, so dragging a
  // slider re-renders the panel only when it flips.
  const shown = useResultPreviewStore((state) =>
    section
      ? resolveShownVersion(section, selectPersonalizationContext(state, tiers))
      : DEFAULT_VERSION,
  );

  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const [turnOffOpen, setTurnOffOpen] = useState(false);
  const [keep, setKeep] = useState<VersionKey>(DEFAULT_VERSION);
  const [pendingRemoval, setPendingRemoval] = useState<PendingRemoval | null>(null);

  /** Applies a pure section operation and writes the result back (autosaves). */
  const write = useCallback(
    (change: (section: Layer) => Layer) => {
      finishCanvasTextEditing();
      const pages = usePagesStore.getState();
      const layers = pages.pagesByPageId[pageId]?.layers;
      const current = findSection(layers, sectionId);
      if (!layers || !current) return;
      const next = change(current);
      if (next === current) return;
      // The whole section: turning versions off can also rewrite its blocks.
      pages.setLayers(
        pageId,
        mapSections(layers, (s) => (s === current ? next : s)),
      );
    },
    [pageId, sectionId],
  );

  if (!section || !summary) return null;

  const basedOn = summary.basedOn ?? OVERALL_SCORE;
  const basedOnAvailable = isScoreRefAvailable(basedOn, categories);
  const tierById = new Map(tiers.map((tier) => [tier.id, tier]));
  const ownRows = summary.rows.filter((row) => row.hasOwnVersion);
  const followerIds = summary.rows
    .filter((row) => !row.hasOwnVersion)
    .map((row) => row.tierId);

  const previewTier = (tier: ScoreTier) =>
    useResultPreviewStore.getState().previewScoreTier(basedOn, tier);

  const onToggle = (checked: boolean) => {
    if (checked) {
      write((s) => enableVersions(s));
      return;
    }
    // Nothing to choose between: the default content is all there is.
    if (ownRows.length === 0) {
      write((s) => disableVersions(s, DEFAULT_VERSION));
      return;
    }
    setKeep(DEFAULT_VERSION);
    setTurnOffOpen(true);
  };

  const addVersion = (tier: ScoreTier) => {
    write((s) => addTierVersion(s, tier.id));
    setNotice(addedVersionNotice(tier.label));
  };

  const requestReset = (row: TierVersionRow, tier: ScoreTier) => {
    if (row.differingBlocks === 0) {
      write((s) => removeTierVersion(s, tier.id));
      return;
    }
    setPendingRemoval({
      tierId: tier.id,
      title: `Reset the ${tier.label} version?`,
      description: `${changedBlocksPhrase(row.differingBlocks)} back to ${DEFAULT_VERSION_NAME}. This can't be undone.`,
      action: "Reset",
    });
  };

  const requestDelete = (tierId: string) => {
    const changed = countDifferingBlocks(section, tierId);
    if (changed === 0) {
      write((s) => removeTierVersion(s, tierId));
      return;
    }
    setPendingRemoval({
      tierId,
      title: "Delete this version?",
      description: `Its tier was deleted, so nobody sees it. ${describeDifferingBlocks(changed, "")} from ${DEFAULT_VERSION_NAME}. This can't be undone.`,
      action: "Delete",
    });
  };

  const editDisabledReason = basedOnAvailable
    ? undefined
    : "This score can't be calculated, so no version can be previewed";

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3
            id={headingId}
            className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase"
          >
            Different versions by score
          </h3>
          <p aria-live="polite" className="text-[11px] text-muted-foreground">
            {describeVersionsSummary(summary, tiers.length)}
          </p>
        </div>
        <SwitchPrimitive.Root
          checked={summary.enabled}
          onCheckedChange={onToggle}
          aria-labelledby={headingId}
          className="inline-flex h-4 w-7 shrink-0 items-center rounded-full border border-transparent transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[state=checked]:bg-blue-500 data-[state=unchecked]:bg-input"
        >
          <SwitchPrimitive.Thumb className="pointer-events-none block size-3 rounded-full bg-background shadow-sm transition-transform data-[state=checked]:translate-x-3.5 data-[state=unchecked]:translate-x-0.5" />
        </SwitchPrimitive.Root>
      </div>

      {summary.enabled && (
        <>
          <div className="flex items-center justify-between gap-3">
            <label
              htmlFor={basedOnId}
              className="shrink-0 text-xs text-muted-foreground"
            >
              Based on
            </label>
            <ScoreSelect
              id={basedOnId}
              className="w-44"
              value={basedOn}
              categories={categories}
              scoredCategories={scoredCategories}
              categoriesLoading={categoriesLoading}
              onChange={(score) => write((s) => setVersionsBasedOn(s, score))}
            />
          </div>

          {!basedOnAvailable && !categoriesLoading && (
            <Notice tone="warning">
              This score can&apos;t be calculated: its category was removed or
              excluded from scoring. Everyone sees {DEFAULT_VERSION_NAME} until
              you pick another score.
            </Notice>
          )}
          {notice && <Notice tone="success">{notice}</Notice>}

          {tiers.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">
              This funnel has no score tiers yet.
            </p>
          ) : (
            <ul
              aria-label="Versions"
              className="flex flex-col divide-y rounded-lg border"
            >
              {summary.defaultReachable && (
                <VersionRow
                  name={DEFAULT_VERSION_NAME}
                  marker={
                    <Diamond
                      aria-hidden
                      className="size-3 shrink-0"
                      strokeWidth={2.25}
                      fill="currentColor"
                    />
                  }
                  status={describeDefaultAudience(followerIds, tiers)}
                >
                  <ShowingOrEdit
                    showing={shown === DEFAULT_VERSION}
                    disabledReason={editDisabledReason}
                    onEdit={() => {
                      const tier = tierById.get(followerIds[0]);
                      if (tier) previewTier(tier);
                    }}
                  />
                </VersionRow>
              )}

              {summary.rows.map((row) => {
                const tier = tierById.get(row.tierId);
                if (!tier) return null;
                return (
                  <VersionRow
                    key={row.tierId}
                    name={tier.label}
                    detail={formatScoreTierRange(tier)}
                    marker={<TierDot color={tier.color} className="mt-1" />}
                    status={describeTierRow(row)}
                    statusTone={row.hasOwnVersion ? "own" : "follows"}
                    onReset={
                      row.hasOwnVersion ? () => requestReset(row, tier) : undefined
                    }
                  >
                    {row.hasOwnVersion ? (
                      <ShowingOrEdit
                        showing={shown === row.tierId}
                        disabledReason={editDisabledReason}
                        onEdit={() => previewTier(tier)}
                      />
                    ) : (
                      <RowButton onClick={() => addVersion(tier)}>
                        Add version
                      </RowButton>
                    )}
                  </VersionRow>
                );
              })}

              {summary.orphanTierIds.map((tierId) => (
                <VersionRow
                  key={tierId}
                  name="Removed tier"
                  marker={
                    <AlertTriangle
                      aria-hidden
                      className="mt-px size-3 shrink-0 text-destructive"
                    />
                  }
                  status="Its tier was deleted, so nobody sees this version."
                >
                  <RowButton onClick={() => requestDelete(tierId)}>Delete</RowButton>
                </VersionRow>
              ))}
            </ul>
          )}

          <p className="text-[11px] leading-snug text-muted-foreground">
            {VERSIONS_HELP}
          </p>
        </>
      )}

      {/* Rendered inside the popover's React tree, so interacting with the
          dialogs never counts as "outside" and closes the popover. */}
      <AlertDialog open={turnOffOpen} onOpenChange={setTurnOffOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{TURN_OFF_TITLE}</AlertDialogTitle>
            <AlertDialogDescription>{TURN_OFF_DESCRIPTION}</AlertDialogDescription>
          </AlertDialogHeader>
          <RadioGroupPrimitive.Root
            value={keep}
            onValueChange={setKeep}
            aria-label="Version everyone gets"
            className="flex flex-col gap-1.5"
          >
            <KeepOption
              value={DEFAULT_VERSION}
              name={DEFAULT_VERSION_NAME}
              detail="The default content"
              marker={
                <Diamond
                  aria-hidden
                  className="size-3 shrink-0"
                  strokeWidth={2.25}
                  fill="currentColor"
                />
              }
            />
            {ownRows.map((row) => {
              const tier = tierById.get(row.tierId);
              if (!tier) return null;
              return (
                <KeepOption
                  key={row.tierId}
                  value={row.tierId}
                  name={tier.label}
                  detail={describeDifferingBlocks(
                    row.differingBlocks,
                    `Same as ${DEFAULT_VERSION_NAME}`,
                  )}
                  marker={<TierDot color={tier.color} />}
                />
              );
            })}
          </RadioGroupPrimitive.Root>
          <AlertDialogFooter>
            <AlertDialogCancel size="sm">Cancel</AlertDialogCancel>
            <AlertDialogAction
              size="sm"
              onClick={() => write((s) => disableVersions(s, keep))}
            >
              Turn off versions
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingRemoval !== null}
        onOpenChange={(open) => {
          if (!open) setPendingRemoval(null);
        }}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>{pendingRemoval?.title}</AlertDialogTitle>
            <AlertDialogDescription>{pendingRemoval?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="sm">Cancel</AlertDialogCancel>
            <AlertDialogAction
              size="sm"
              variant="destructive"
              onClick={() => {
                const tierId = pendingRemoval?.tierId;
                if (tierId) write((s) => removeTierVersion(s, tierId));
              }}
            >
              {pendingRemoval?.action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

// ─── Rows ───────────────────────────────────────────────────────────────────

function VersionRow({
  name,
  detail,
  marker,
  status,
  statusTone = "muted",
  onReset,
  children,
}: {
  name: string;
  detail?: string;
  marker: React.ReactNode;
  status: string;
  statusTone?: "muted" | "own" | "follows";
  onReset?: () => void;
  children: React.ReactNode;
}) {
  return (
    <li aria-label={name} className="flex items-start gap-2 px-2.5 py-2">
      <span className="mt-0.5 flex w-3 shrink-0 justify-center">{marker}</span>
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-1.5 text-xs font-medium">
          <span className="truncate">{name}</span>
          {detail && (
            <span className="shrink-0 font-normal text-muted-foreground tabular-nums">
              {detail}
            </span>
          )}
        </p>
        <p
          className={cn(
            "text-[11px] leading-snug",
            statusTone === "own"
              ? "text-blue-600 dark:text-blue-400"
              : "text-muted-foreground",
          )}
        >
          {status}
          {onReset && (
            <>
              {" · "}
              <button
                type="button"
                onClick={onReset}
                className="font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                Reset
              </button>
            </>
          )}
        </p>
      </div>
      <div className="shrink-0">{children}</div>
    </li>
  );
}

function ShowingOrEdit({
  showing,
  disabledReason,
  onEdit,
}: {
  showing: boolean;
  /** Set when no version can be previewed (the score can't be calculated). */
  disabledReason?: string;
  onEdit: () => void;
}) {
  if (showing) {
    return (
      <span className="inline-flex h-6 items-center rounded-full bg-foreground px-2 text-[10px] font-semibold text-background">
        Showing
      </span>
    );
  }
  return (
    <RowButton onClick={onEdit} disabled={!!disabledReason} title={disabledReason}>
      Edit
    </RowButton>
  );
}

function RowButton({
  children,
  ...props
}: Omit<React.ComponentPropsWithoutRef<"button">, "type" | "className">) {
  return (
    <button
      {...props}
      type="button"
      className="inline-flex h-6 items-center rounded-md border px-2 text-[11px] font-medium transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function KeepOption({
  value,
  name,
  detail,
  marker,
}: {
  value: VersionKey;
  name: string;
  detail: string;
  marker: React.ReactNode;
}) {
  return (
    <RadioGroupPrimitive.Item
      value={value}
      className="group flex w-full items-center gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[state=checked]:border-foreground"
    >
      <span
        aria-hidden
        className="flex size-3.5 shrink-0 items-center justify-center rounded-full border group-data-[state=checked]:border-foreground"
      >
        <span className="size-1.5 rounded-full bg-foreground opacity-0 group-data-[state=checked]:opacity-100" />
      </span>
      <span className="flex w-3 shrink-0 justify-center">{marker}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{name}</span>
        <span className="block text-[11px] text-muted-foreground">{detail}</span>
      </span>
    </RadioGroupPrimitive.Item>
  );
}

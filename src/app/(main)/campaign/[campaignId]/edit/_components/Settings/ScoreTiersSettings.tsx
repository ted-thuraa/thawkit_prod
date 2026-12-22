"use client";

/**
 * Settings → Score tiers
 *
 * Edits the funnel's score tiers (product overview §7): the named, colored
 * percentage ranges that label overall and category scores. Edits go to the
 * store's draft and are saved explicitly; see useScoreTiersStore for the
 * draft / save / conflict model and lib/scoring/score-tier-edits.ts for how
 * each edit keeps the ranges covering 0–100.
 *
 * Removing a tier that result pages use (section rules or versions) shows
 * where, and what saving does to them (`findResultPageUsage`).
 */

import { useId, useMemo, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import Icon from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  SCORE_TIER_LIMITS,
  addScoreTier,
  canAddScoreTier,
  canRemoveScoreTier,
  removeScoreTier,
  setScoreTierFrom,
  setScoreTierTo,
  updateScoreTier,
  validateScoreTiers,
  type ScoreTier,
  type ScoreTierField,
  type ScoreTierIssue,
} from "@/lib/scoring";
import { cn } from "@/lib/utils";
import {
  selectEditableScoreTiers,
  selectHasUnsavedScoreTiers,
  useScoreTiersStore,
} from "@/stores/editor/useScoreTiersStore";
import { EMPTY_LAYERS, usePagesStore } from "@/stores/editor/usePagesStore";
import {
  findResultPageUsage,
  summarizeResultPageUsage,
  type UsageSummary,
} from "@/lib/personalization/usage";
import TierColorPicker from "./TierColorPicker";

type IssueMap = Map<string, ScoreTierIssue>;

const issueKey = (tierId: string, field: ScoreTierField) => `${tierId}:${field}`;

function indexIssues(issues: ScoreTierIssue[]): IssueMap {
  const map: IssueMap = new Map();
  for (const issue of issues) {
    if (!issue.tierId || !issue.field) continue;
    const key = issueKey(issue.tierId, issue.field);
    if (!map.has(key)) map.set(key, issue);
  }
  return map;
}

interface BoundInputProps {
  value: number;
  onCommit: (value: number) => void;
  label: string;
  invalid: boolean;
  describedBy?: string;
}

/**
 * A whole-percentage field. Each complete number is applied as it is typed
 * (so the neighbouring tier follows along and Save always reflects what is on
 * screen); an empty or partial entry stays local until it becomes a number,
 * and leaving the field shows the applied value again.
 */
function BoundInput({
  value,
  onCommit,
  label,
  invalid,
  describedBy,
}: BoundInputProps) {
  const [text, setText] = useState<string | null>(null);

  return (
    <Input
      inputMode="numeric"
      aria-label={label}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      value={text ?? String(value)}
      min={0}
      max={100}
      maxLength={3}
      className="w-20 tabular-nums"
      onFocus={() => setText(String(value))}
      onBlur={() => setText(null)}
      onChange={(e) => {
        const next = e.target.value.replace(/[^\d]/g, "");
        setText(next);
        if (next !== "") onCommit(Number(next));
      }}
    />
  );
}

/** A fixed bound (the first tier's 0, the last tier's 100). */
function LockedBound({ value, reason }: { value: number; reason: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          className="inline-flex h-8 w-20 items-center px-2 text-xs tabular-nums text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50 rounded-lg"
        >
          {value}
          <span className="sr-only"> (fixed: {reason})</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{reason}</TooltipContent>
    </Tooltip>
  );
}

interface TierRowProps {
  tier: ScoreTier;
  index: number;
  count: number;
  issues: IssueMap;
  issueIdPrefix: string;
  removable: boolean;
  /** Where result pages use this tier, if anywhere. */
  usage: UsageSummary | undefined;
  onEdit: (update: (tiers: ScoreTier[]) => ScoreTier[]) => void;
}

/** "2 sections on Results and Agency results". */
function describeTierUsage(usage: UsageSummary): string {
  const sections = `${usage.ruleSections} section${usage.ruleSections === 1 ? "" : "s"}`;
  const pages = usage.pageNames.map((name) => name || "Untitled page");
  const on =
    pages.length <= 1
      ? pages[0]
      : `${pages.slice(0, -1).join(", ")} and ${pages[pages.length - 1]}`;
  return on ? `${sections} on ${on}` : sections;
}

function TierRow({
  tier,
  index,
  count,
  issues,
  issueIdPrefix,
  removable,
  usage,
  onEdit,
}: TierRowProps) {
  const name = tier.label.trim() || `Tier ${index + 1}`;
  const issueFor = (field: ScoreTierField) => issues.get(issueKey(tier.id, field));
  const describedBy = (field: ScoreTierField) =>
    issueFor(field) ? `${issueIdPrefix}-${tier.id}-${field}` : undefined;

  return (
    <tr className="border-t first:border-t-0">
      <td className="py-2 pl-4 pr-2">
        <TierColorPicker
          value={tier.color}
          label={`Color for ${name}`}
          invalid={!!issueFor("color")}
          onChange={(color) =>
            onEdit((tiers) => updateScoreTier(tiers, tier.id, { color }))
          }
        />
      </td>
      <td className="px-2 py-2">
        <Input
          aria-label={`Label for tier ${index + 1}`}
          aria-invalid={!!issueFor("label") || undefined}
          aria-describedby={describedBy("label")}
          value={tier.label}
          maxLength={SCORE_TIER_LIMITS.labelMax}
          disableKeyboardStep
          placeholder="Label"
          onChange={(e) => {
            const label = e.target.value;
            onEdit((tiers) => updateScoreTier(tiers, tier.id, { label }));
          }}
        />
      </td>
      <td className="px-2 py-2">
        {index === 0 ? (
          <LockedBound value={tier.from} reason="The first tier always starts at 0%." />
        ) : (
          <BoundInput
            value={tier.from}
            label={`${name}: score % from`}
            invalid={!!issueFor("from")}
            describedBy={describedBy("from")}
            onCommit={(value) =>
              onEdit((tiers) => setScoreTierFrom(tiers, tier.id, value))
            }
          />
        )}
      </td>
      <td className="px-2 py-2">
        {index === count - 1 ? (
          <LockedBound value={tier.to} reason="The last tier always ends at 100%." />
        ) : (
          <BoundInput
            value={tier.to}
            label={`${name}: score % to`}
            invalid={!!issueFor("to")}
            describedBy={describedBy("to")}
            onCommit={(value) =>
              onEdit((tiers) => setScoreTierTo(tiers, tier.id, value))
            }
          />
        )}
      </td>
      <td className="py-2 pl-2 pr-4 text-right">
        <Tooltip>
          <TooltipTrigger asChild>
            {/* span: a disabled button fires no pointer events, so the tooltip needs a wrapper */}
            <span className="inline-flex">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${name}`}
                disabled={!removable}
                onClick={() => onEdit((tiers) => removeScoreTier(tiers, tier.id))}
              >
                <Icon name="trash" className="size-3.5" />
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent>
            {removable
              ? "Remove — the tier above takes over this range"
              : "The first tier can't be removed"}
            {removable && usage && (
              <>
                <br />
                Result pages use it: {describeTierUsage(usage)}.
              </>
            )}
          </TooltipContent>
        </Tooltip>
      </td>
    </tr>
  );
}

export default function ScoreTiersSettings() {
  const tiers = useScoreTiersStore(selectEditableScoreTiers);
  const isDirty = useScoreTiersStore(selectHasUnsavedScoreTiers);
  const hasLoaded = useScoreTiersStore((s) => s.hasLoaded);
  const isSaving = useScoreTiersStore((s) => s.isSaving);
  const saveError = useScoreTiersStore((s) => s.saveError);
  const conflict = useScoreTiersStore((s) => s.conflict);
  const editDraft = useScoreTiersStore((s) => s.editDraft);
  const discardDraft = useScoreTiersStore((s) => s.discardDraft);
  const saveDraft = useScoreTiersStore((s) => s.saveDraft);

  const idPrefix = useId();
  const issues = useMemo(() => validateScoreTiers(tiers), [tiers]);
  const issueMap = useMemo(() => indexIssues(issues), [issues]);
  const canSave = isDirty && issues.length === 0 && !isSaving;
  const canAdd = canAddScoreTier(tiers);

  // Where result pages use each saved tier (rules and versions), from every
  // page's working layers, unsaved edits included.
  const savedTiers = useScoreTiersStore((s) => s.tiers);
  const pages = usePagesStore((s) => s.pages);
  const pagesByPageId = usePagesStore((s) => s.pagesByPageId);
  const tierUsage = useMemo(() => {
    const usagePages = pages.map((page) => ({
      id: page.id,
      name: page.name,
      pageType: page.pageType,
      layers: pagesByPageId[page.id]?.layers ?? EMPTY_LAYERS,
    }));
    const byTier = new Map<string, UsageSummary>();
    for (const tier of savedTiers) {
      const summary = summarizeResultPageUsage(
        findResultPageUsage(usagePages, { kind: "tier", id: tier.id }),
      );
      if (summary.ruleSections > 0) byTier.set(tier.id, summary);
    }
    return byTier;
  }, [pages, pagesByPageId, savedTiers]);
  // Saved tiers this draft removes that result pages still use.
  const removedInUse = savedTiers.filter(
    (saved) => tierUsage.has(saved.id) && !tiers.some((t) => t.id === saved.id),
  );

  const handleSave = async () => {
    if (!canSave) return;
    const result = await saveDraft();
    if (result.ok) toast.success("Score tiers saved");
    // Conflicts and failures are explained inline (saveError); an invalid
    // draft can't reach here because Save is disabled while issues exist.
  };

  if (!hasLoaded) {
    return (
      <div className="flex justify-center py-16" role="status">
        <Spinner />
        <span className="sr-only">Loading score tiers…</span>
      </div>
    );
  }

  const labelFor = (tierId: string | null) => {
    const index = tiers.findIndex((t) => t.id === tierId);
    if (index === -1) return null;
    return tiers[index].label.trim() || `Tier ${index + 1}`;
  };

  return (
    <div
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          void handleSave();
        }
      }}
    >
      <h1 className="text-lg font-semibold">Score tiers</h1>

      <Separator className="my-6" />

      <section aria-labelledby={`${idPrefix}-heading`}>
        <h2
          id={`${idPrefix}-heading`}
          className="text-xs font-semibold uppercase tracking-wide"
        >
          Score tiers
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          When scores are displayed they&apos;re often color coded, like a
          traffic light. Tiers name each score range and give it a color; they
          label the overall score and every category score.
        </p>

        <div className="mt-4 rounded-2xl bg-secondary/40 p-5">
          <fieldset disabled={isSaving} className="min-w-0">
            <legend className="sr-only">Score tiers</legend>
            <div className="overflow-x-auto rounded-xl border bg-background">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wide text-muted-foreground">
                    <th scope="col" className="w-16 py-2.5 pl-4 pr-2 text-left font-medium">
                      Color
                    </th>
                    <th scope="col" className="px-2 py-2.5 text-left font-medium">
                      Label
                    </th>
                    <th scope="col" className="w-28 px-2 py-2.5 text-left font-medium">
                      Score % – from
                    </th>
                    <th scope="col" className="w-28 px-2 py-2.5 text-left font-medium">
                      Score % – to
                    </th>
                    <th scope="col" className="w-14 py-2.5 pl-2 pr-4">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="border-t">
                  {tiers.map((tier, index) => (
                    <TierRow
                      key={tier.id}
                      tier={tier}
                      index={index}
                      count={tiers.length}
                      issues={issueMap}
                      issueIdPrefix={idPrefix}
                      removable={canRemoveScoreTier(tiers, tier.id)}
                      usage={tierUsage.get(tier.id)}
                      onEdit={editDraft}
                    />
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-3 flex items-center gap-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-blue-500 hover:text-blue-600"
                disabled={!canAdd}
                onClick={() => editDraft((current) => addScoreTier(current))}
              >
                <Icon name="plus" />
                Add tier
              </Button>
              {tiers.length >= SCORE_TIER_LIMITS.maxTiers && (
                <span className="text-xs text-muted-foreground">
                  You can have up to {SCORE_TIER_LIMITS.maxTiers} tiers.
                </span>
              )}
            </div>
          </fieldset>

          {issues.length > 0 && (
            <ul
              aria-label="Problems to fix before saving"
              className="mt-3 flex flex-col gap-1 text-xs text-destructive"
            >
              {issues.map((issue, i) => {
                const tierName = labelFor(issue.tierId);
                return (
                  <li
                    key={`${issue.tierId ?? "list"}-${issue.field ?? "row"}-${i}`}
                    id={
                      issue.tierId && issue.field
                        ? `${idPrefix}-${issue.tierId}-${issue.field}`
                        : undefined
                    }
                  >
                    {tierName ? `${tierName}: ` : ""}
                    {issue.message}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      <Separator className="my-6" />

      {removedInUse.length > 0 && (
        <Alert className="mb-4 border-amber-500/40 text-amber-900 dark:text-amber-200">
          <TriangleAlert className="size-4" />
          <AlertTitle>
            {removedInUse.length === 1
              ? "Result pages use the tier you're removing"
              : "Result pages use the tiers you're removing"}
          </AlertTitle>
          <AlertDescription>
            <ul className="mt-1 list-disc pl-4">
              {removedInUse.map((tier) => (
                <li key={tier.id}>
                  {tier.label.trim() || "Untitled tier"}:{" "}
                  {describeTierUsage(tierUsage.get(tier.id)!)}
                </li>
              ))}
            </ul>
            <p className="mt-1">
              After you save, rules lose the removed tier: its score range
              belongs to the tier above, so those respondents see a section
              only if its rule includes that tier (a rule left with no tiers
              shows the section to nobody). A removed tier&apos;s section
              versions are kept but never shown. The Layers panel flags each
              affected section.
            </p>
          </AlertDescription>
        </Alert>
      )}

      {saveError && (
        <Alert variant="destructive" className="mb-4">
          <AlertTitle>
            {conflict ? "Changed in another session" : "Couldn't save your changes"}
          </AlertTitle>
          <AlertDescription>{saveError}</AlertDescription>
        </Alert>
      )}

      <div className="flex items-center justify-end gap-2">
        {isDirty && (
          <>
            <span className="mr-auto text-xs text-muted-foreground" role="status">
              Unsaved changes
            </span>
            <Button
              type="button"
              variant="ghost"
              disabled={isSaving}
              onClick={discardDraft}
            >
              Discard changes
            </Button>
          </>
        )}
        <Button
          type="button"
          size="default"
          disabled={!canSave}
          onClick={() => void handleSave()}
          className={cn(isSaving && "cursor-wait")}
        >
          {isSaving && <Spinner className="size-3.5" />}
          Save
        </Button>
      </div>
    </div>
  );
}

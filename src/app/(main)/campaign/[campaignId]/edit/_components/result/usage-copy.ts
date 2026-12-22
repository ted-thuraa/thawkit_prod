// path: src/app/(main)/campaign/[campaignId]/edit/_components/result/usage-copy.ts

import {
  findResultPageUsage,
  summarizeResultPageUsage,
  type ResultUsage,
  type UsagePage,
} from "@/lib/personalization/usage";
import type { Layer, Page } from "@/types/funnel";

/**
 * What deleting CMS items (quiz categories, quiz questions) does to the
 * funnel's result pages, as one sentence for the delete confirmation, or null
 * when no result page uses them. Pure.
 */

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

function joinNames(names: readonly string[]): string {
  const named = names.map((name) => name || "Untitled page");
  if (named.length <= 1) return named[0] ?? "";
  return `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}`;
}

/** The scan's input from the pages store's metadata and working layers. */
export function toUsagePages(
  pages: readonly Page[],
  layersByPageId: Readonly<Record<string, { layers?: Layer[] } | undefined>>,
): UsagePage[] {
  return pages.map((page) => ({
    id: page.id,
    name: page.name,
    pageType: page.pageType,
    layers: layersByPageId[page.id]?.layers ?? [],
  }));
}

export function describeItemDeletionImpact(
  pages: readonly UsagePage[],
  itemIds: Iterable<string>,
): string | null {
  const ids = [...new Set(itemIds)];
  const usages: ResultUsage[] = [];
  for (const id of ids) {
    // Item ids are unique, so an id only ever matches its own kind.
    usages.push(...findResultPageUsage(pages, { kind: "category", id }));
    usages.push(...findResultPageUsage(pages, { kind: "question", id }));
  }
  const summary = summarizeResultPageUsage(usages);
  if (summary.ruleSections === 0 && summary.mergeTagBlocks === 0) return null;

  const subject = ids.length === 1 ? "this item" : "these items";
  const parts = [
    summary.ruleSections > 0
      ? plural(summary.ruleSections, "section rule", "section rules")
      : null,
    summary.mergeTagBlocks > 0
      ? `merge tags in ${plural(summary.mergeTagBlocks, "text block", "text blocks")}`
      : null,
  ].filter(Boolean);

  const effects = [
    summary.ruleSections > 0
      ? "sections whose rule reads its score are hidden, and versions based on it show Everyone else"
      : null,
    summary.mergeTagBlocks > 0 ? "those merge tags show nothing" : null,
  ].filter(Boolean);

  return `Result pages use ${subject}: ${parts.join(" and ")} on ${joinNames(summary.pageNames)}. After deleting, ${effects.join("; ")}.`;
}

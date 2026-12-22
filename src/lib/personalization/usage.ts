// path: src/lib/personalization/usage.ts

/**
 * Where a score tier, a category or a quiz question is used on the funnel's
 * result pages, so deleting one can say what it affects:
 *
 *  - a section's "Who sees this?" rule (its tiers, or the category whose
 *    score it reads),
 *  - a section's versions (a tier's own version, or the category they're
 *    based on),
 *  - merge tags in text (a category's score tags, a question's answer tags),
 *    including text inside sections' tier versions.
 *
 * Only result pages are scanned: personalization and merge tags do nothing
 * anywhere else. Pure; the editor feeds it every page's working layers
 * (unsaved edits included).
 */

import type { Layer, PageType } from "@/types/funnel";
import { collectMergeTagKeys } from "@/lib/merge-tags/binding";
import { parseMergeTagKey } from "@/lib/merge-tags/keys";
import { listSections } from "./model";

export type UsageTarget =
  | { kind: "tier"; id: string }
  | { kind: "category"; id: string }
  | { kind: "question"; id: string };

export type ResultUsageKind = "visibility" | "versions" | "mergeTag";

export interface ResultUsage {
  pageId: string;
  pageName: string;
  /** The section the use is in (null for text outside any section). */
  sectionId: string | null;
  /** The section (rules, versions) or the text layer (merge tags). */
  layerId: string;
  kind: ResultUsageKind;
}

export interface UsagePage {
  id: string;
  name: string;
  pageType: PageType;
  layers: readonly Layer[];
}

function mergeTagMatches(key: string, target: UsageTarget): boolean {
  const parsed = parseMergeTagKey(key);
  if (!parsed) return false;
  if (target.kind === "category") {
    return (
      parsed.group === "score" &&
      parsed.scope.kind === "category" &&
      parsed.scope.categoryId === target.id
    );
  }
  if (target.kind === "question") {
    return parsed.group === "answer" && parsed.questionId === target.id;
  }
  return false;
}

function usesTarget(textVariable: unknown, target: UsageTarget): boolean {
  return collectMergeTagKeys(textVariable).some((key) =>
    mergeTagMatches(key, target),
  );
}

/** Every use of `target` on the funnel's result pages, in page and tree order. */
export function findResultPageUsage(
  pages: readonly UsagePage[],
  target: UsageTarget,
): ResultUsage[] {
  const found: ResultUsage[] = [];
  if (!target.id) return found;

  for (const page of pages) {
    if (page.pageType !== "result_page") continue;
    const add = (
      sectionId: string | null,
      layerId: string,
      kind: ResultUsageKind,
    ) =>
      found.push({ pageId: page.id, pageName: page.name, sectionId, layerId, kind });

    // Sections: rules and versions (including text inside versions).
    const sectionIds = new Set<string>();
    for (const section of listSections(page.layers)) {
      sectionIds.add(section.id);
      const { visibility, versions } = section.personalization ?? {};

      if (visibility?.mode === "tiers") {
        const usesRule =
          target.kind === "tier"
            ? visibility.tierIds.includes(target.id)
            : target.kind === "category" &&
              visibility.score.kind === "category" &&
              visibility.score.categoryId === target.id;
        if (usesRule) add(section.id, section.id, "visibility");
      }

      if (versions) {
        const usesVersions =
          target.kind === "tier"
            ? Object.prototype.hasOwnProperty.call(versions.byTier, target.id)
            : target.kind === "category" &&
              versions.basedOn.kind === "category" &&
              versions.basedOn.categoryId === target.id;
        if (usesVersions) add(section.id, section.id, "versions");

        if (target.kind !== "tier") {
          const blocksWithTags = new Set<string>();
          for (const version of Object.values(versions.byTier)) {
            for (const [blockId, override] of Object.entries(version.blocks ?? {})) {
              if (usesTarget(override?.text, target)) blocksWithTags.add(blockId);
            }
          }
          for (const blockId of blocksWithTags) add(section.id, blockId, "mergeTag");
        }
      }
    }

    // Merge tags in every text layer's own (default) content.
    if (target.kind === "tier") continue;
    const walk = (nodes: readonly Layer[] | undefined, sectionId: string | null) => {
      if (!Array.isArray(nodes)) return;
      for (const node of nodes) {
        if (typeof node !== "object" || node === null) continue;
        const inSection = sectionIds.has(node.id) ? node.id : sectionId;
        if (
          usesTarget(node.variables?.text, target) &&
          !found.some(
            (use) =>
              use.pageId === page.id && use.kind === "mergeTag" && use.layerId === node.id,
          )
        ) {
          add(inSection, node.id, "mergeTag");
        }
        walk(node.children, inSection);
      }
    };
    walk(page.layers, null);
  }
  return found;
}

export interface UsageSummary {
  /** Sections whose rule or versions use the target. */
  ruleSections: number;
  /** Text blocks with merge tags that use the target. */
  mergeTagBlocks: number;
  /** Names of the result pages involved, in order, without duplicates. */
  pageNames: string[];
}

export function summarizeResultPageUsage(
  usages: readonly ResultUsage[],
): UsageSummary {
  const ruleSections = new Set<string>();
  const mergeTagBlocks = new Set<string>();
  const pageNames: string[] = [];
  for (const use of usages) {
    const key = `${use.pageId}:${use.layerId}`;
    if (use.kind === "mergeTag") mergeTagBlocks.add(key);
    else ruleSections.add(key);
    if (!pageNames.includes(use.pageName)) pageNames.push(use.pageName);
  }
  return {
    ruleSections: ruleSections.size,
    mergeTagBlocks: mergeTagBlocks.size,
    pageNames,
  };
}

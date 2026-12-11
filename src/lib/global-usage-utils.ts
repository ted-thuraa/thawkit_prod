// path: src/lib/global-usage-utils.ts

/**
 * Global variable usage detection (server-only, Drizzle).
 *
 * Answers "what breaks if I delete this global?" — which pages and components
 * still bind to it. The reference discovery is the same pure, key-aware deep
 * walk that backs the collection / field checks (`collection-usage-scan.ts`);
 * this file only loads the rows, tenant-scoped by `CampaignScope`.
 *
 * SCOPE
 *   - pages:      the funnel's draft pages (layers + settings),
 *   - components: the organization's components (layers, variants, variables).
 *     Components are organization-wide while globals are funnel-scoped, so a
 *     component can only reference this global if it was edited inside this
 *     funnel; scanning them is what stops that binding from dangling.
 *
 * NOT SCANNED: published snapshots. They are immutable history; until globals
 * are compiled into `funnel_versions.compiledSchema` (roadmap Phase 7) a
 * published page does not read this table, so deleting a global cannot change
 * what a visitor sees.
 *
 * The scope is always derived from the authorized campaign, never from client
 * input. The caller must already have proven the global belongs to
 * `scope.funnelId` (`requireGlobalInFunnel`).
 */

import "server-only";
import {
  loadComponentRows,
  loadPageRows,
} from "@/lib/collection-usage-utils";
import {
  scanRows,
  type GlobalUsageResult,
} from "@/lib/collection-usage-scan";
import type { CampaignScope } from "@/lib/editor/read/guards";

export type { GlobalUsageResult } from "@/lib/collection-usage-scan";

export async function getGlobalUsage(
  scope: CampaignScope,
  globalId: string,
): Promise<GlobalUsageResult> {
  const target = { kind: "global", id: globalId } as const;
  const [pageRows, componentRows] = await Promise.all([
    loadPageRows(scope.funnelId),
    loadComponentRows(scope.organizationId),
  ]);

  const pages = scanRows(pageRows, target);
  const components = scanRows(componentRows, target);
  return { pages, components, total: pages.length + components.length };
}

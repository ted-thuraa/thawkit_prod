// path: src/actions/editor/global-actions.ts

"use server";

import { z } from "zod";
import { toErrorResult } from "@/lib/editor/read/action-result";
import { requireCampaignScope } from "@/lib/editor/read/guards";
import type { ActionResult } from "@/lib/editor/read/types";
import {
  createGlobalVariable,
  deleteGlobalVariable,
  listGlobalVariables,
  requireGlobalInFunnel,
  updateGlobalVariable,
} from "@/lib/editor/write/global-mutations";
import {
  createGlobalVariableSchema,
  updateGlobalVariableSchema,
} from "@/lib/editor/write/global-schemas";
import { uuidSchema } from "@/lib/editor/write/schemas";
import type { GlobalUsageResult } from "@/lib/collection-usage-scan";
import { getGlobalUsage } from "@/lib/global-usage-utils";
import type { GlobalVariable } from "@/types/funnel";

/**
 * Typed Server Actions for CMS Global Variables — replacing the dead
 * `/ycode/api/globals/*` calls the Ycode-ported store still makes.
 *
 * Every action, in this order:
 *   1. authenticates the caller and derives the tenant scope from the
 *      campaign (`requireCampaignScope` → Better Auth session +
 *      `editCampaignContent` permission; the funnel id comes from the DB,
 *      never from the client),
 *   2. validates the payload with strict zod schemas,
 *   3. runs a mutation that re-proves the global belongs to that funnel.
 * Failures come back as `ActionResult` (known app errors keep their message;
 * anything else is logged and replaced by a generic one).
 *
 * Authorization is enforced HERE on the server for every operation — reads
 * included, since globals are editor content — and client-side UI gating is
 * cosmetic.
 */

const campaignIdSchema = z.string().min(1).max(64);

async function authorize(campaignId: string) {
  return requireCampaignScope(campaignIdSchema.parse(campaignId));
}

export async function listGlobalVariablesAction(
  campaignId: string,
): Promise<ActionResult<GlobalVariable[]>> {
  try {
    const scope = await authorize(campaignId);
    return { success: true, data: await listGlobalVariables(scope) };
  } catch (error) {
    return toErrorResult(error, "Failed to load global variables.");
  }
}

export async function createGlobalVariableAction(
  campaignId: string,
  input: unknown,
): Promise<ActionResult<GlobalVariable>> {
  try {
    const scope = await authorize(campaignId);
    const data = await createGlobalVariable(
      scope,
      createGlobalVariableSchema.parse(input),
    );
    return { success: true, data };
  } catch (error) {
    return toErrorResult(error, "Failed to create the global variable.");
  }
}

export async function updateGlobalVariableAction(
  campaignId: string,
  globalId: string,
  input: unknown,
): Promise<ActionResult<GlobalVariable>> {
  try {
    const scope = await authorize(campaignId);
    const data = await updateGlobalVariable(
      scope,
      uuidSchema.parse(globalId),
      updateGlobalVariableSchema.parse(input),
    );
    return { success: true, data };
  } catch (error) {
    return toErrorResult(error, "Failed to update the global variable.");
  }
}

export async function deleteGlobalVariableAction(
  campaignId: string,
  globalId: string,
): Promise<ActionResult<{ id: string }>> {
  try {
    const scope = await authorize(campaignId);
    const id = uuidSchema.parse(globalId);
    await deleteGlobalVariable(scope, id);
    return { success: true, data: { id } };
  } catch (error) {
    return toErrorResult(error, "Failed to delete the global variable.");
  }
}

export async function getGlobalUsageAction(
  campaignId: string,
  globalId: string,
): Promise<ActionResult<GlobalUsageResult>> {
  try {
    const scope = await authorize(campaignId);
    const id = uuidSchema.parse(globalId);
    // Prove ownership first: usage of another funnel's global is not ours to tell.
    await requireGlobalInFunnel(scope, id);
    return { success: true, data: await getGlobalUsage(scope, id) };
  } catch (error) {
    return toErrorResult(error, "Failed to check where the global variable is used.");
  }
}

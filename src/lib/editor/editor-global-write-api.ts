// path: src/lib/editor/editor-global-write-api.ts

import {
  createGlobalVariableAction,
  deleteGlobalVariableAction,
  listGlobalVariablesAction,
  updateGlobalVariableAction,
} from "@/actions/editor/global-actions";
import { callEditorAction } from "@/lib/editor/editor-read-api";
import type {
  CreateGlobalVariableData,
  UpdateGlobalVariableData,
} from "@/types/funnel";

/**
 * Client adapter for the Global Variables server actions — the successor of
 * the Ycode-ported `globalVariablesApi` in lib/api.ts (which called
 * `/ycode/api/globals/*` routes that don't exist in ThawKit). Method names and
 * the `{ data?, error? }` contract match it, so `useGlobalsStore` can switch
 * over by changing one import. Like the other editor adapters it never throws
 * and drops results that arrive after the editor moved to another campaign.
 *
 * Values are passed as-is: the server validates them against the variable's
 * type and proves any asset / page they reference belongs to the caller.
 */
export const globalVariablesActionsApi = {
  getAll: () => callEditorAction((c) => listGlobalVariablesAction(c)),

  create: (data: CreateGlobalVariableData) =>
    callEditorAction((c) => createGlobalVariableAction(c, data)),

  update: (id: string, data: UpdateGlobalVariableData) =>
    callEditorAction((c) => updateGlobalVariableAction(c, id, data)),

  delete: (id: string) =>
    callEditorAction((c) => deleteGlobalVariableAction(c, id)),
};

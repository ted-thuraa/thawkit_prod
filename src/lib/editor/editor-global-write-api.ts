// path: src/lib/editor/editor-global-write-api.ts

import {
  createGlobalVariableAction,
  deleteGlobalVariableAction,
  getGlobalUsageAction,
  listGlobalVariablesAction,
  updateGlobalVariableAction,
} from "@/actions/editor/global-actions";
import { callEditorAction } from "@/lib/editor/editor-read-api";
import type {
  CreateGlobalVariableData,
  UpdateGlobalVariableData,
} from "@/types/funnel";

/**
 * Client adapter for the Global Variables server actions — it replaced the
 * Ycode-ported `globalVariablesApi` that lib/api.ts used to carry (it called
 * `/ycode/api/globals/*` routes that don't exist in ThawKit); `useGlobalsStore`
 * and the delete-global dialog (usage check) are its consumers. Like the other editor adapters it never throws and
 * drops results that arrive after the editor moved to another campaign.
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

  /** Which pages / components still bind to this global (delete is refused while any do). */
  getUsage: (id: string) =>
    callEditorAction((c) => getGlobalUsageAction(c, id)),
};

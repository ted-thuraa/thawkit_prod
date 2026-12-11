"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Spinner } from "@/components/ui/spinner";
import { globalVariablesActionsApi } from "@/lib/editor/editor-global-write-api";
import type { GlobalUsageResult } from "@/lib/collection-usage-scan";
import { useGlobalsStore } from "@/stores/editor/useGlobalsStore";
import { usePagesStore } from "@/stores/editor/usePagesStore";
import { GlobalUsageSections } from "./UsageSections";

type UsageCheck =
  | { status: "loading" }
  | { status: "ready"; usage: GlobalUsageResult }
  | { status: "unavailable"; message: string };

interface DeleteGlobalDialogProps {
  /** The global pending deletion. Mount the dialog only while a delete is pending. */
  globalId: string;
  onClose: () => void;
}

/**
 * Single owner of the delete-global flow. Usage is checked when the dialog
 * opens and a global that pages or components still bind to cannot be deleted
 * from here. The server re-checks on delete and is authoritative, so a failed
 * or stale check can never let a bound global through.
 *
 * Unsaved page edits are flushed BEFORE the check: the server reads saved
 * layers, so a binding the user just removed (still in the 2 s autosave
 * window) must not be reported as in use, and one they just added must not be
 * missed. If the flush fails the check still runs; the server decides.
 */
export default function DeleteGlobalDialog({
  globalId,
  onClose,
}: DeleteGlobalDialogProps) {
  const name = useGlobalsStore(
    (s) => s.globals.find((g) => g.id === globalId)?.name,
  );
  const deleteGlobal = useGlobalsStore((s) => s.deleteGlobal);
  const [check, setCheck] = useState<UsageCheck>({ status: "loading" });

  const runCheck = useCallback(async (): Promise<UsageCheck> => {
    try {
      await usePagesStore.getState().flushPendingSaves();
    } catch {
      // The server check below is still authoritative.
    }
    try {
      const response = await globalVariablesActionsApi.getUsage(globalId);
      if (response.data) return { status: "ready", usage: response.data };
      return {
        status: "unavailable",
        message: response.error ?? "Could not check where it is used.",
      };
    } catch {
      return { status: "unavailable", message: "Could not check where it is used." };
    }
  }, [globalId]);

  useEffect(() => {
    let cancelled = false;
    void runCheck().then((result) => {
      if (!cancelled) setCheck(result);
    });
    return () => {
      cancelled = true;
    };
  }, [runCheck]);

  const loading = check.status === "loading";
  const usage = check.status === "ready" ? check.usage : null;
  const inUse = usage !== null && usage.total > 0;

  const handleConfirm = async () => {
    if (inUse) return;
    const result = await deleteGlobal(globalId);
    if (result.ok) {
      toast.success("Global variable deleted");
      return;
    }
    toast.error(result.error);
    // The server may have refused because a binding appeared since the check:
    // look again so the dialog shows where, instead of a bare error.
    setCheck({ status: "loading" });
    setCheck(await runCheck());
    throw new Error(result.error); // keep the dialog open
  };

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={inUse ? "Global variable in use" : "Delete global variable"}
      confirmLabel="Delete"
      confirmVariant="destructive"
      disableConfirm={loading || inUse}
      onConfirm={handleConfirm}
    >
      {loading ? (
        <span className="flex items-center gap-2">
          <Spinner />
          Checking where it is used...
        </span>
      ) : inUse && usage ? (
        <div className="space-y-3">
          <p>
            <span className="text-foreground">
              {name ?? "This global variable"}
            </span>{" "}
            cannot be deleted because it is still used. Remove its bindings
            from the places below first, then delete it.
          </p>
          <GlobalUsageSections usage={usage} />
        </div>
      ) : (
        <div className="space-y-2">
          {check.status === "unavailable" && (
            <p role="alert" className="text-destructive">
              Couldn&apos;t check where this is used ({check.message}). You can
              still try to delete it &mdash; it will be refused if anything
              uses it.
            </p>
          )}
          <p>
            Are you sure you want to delete &quot;
            {name ?? "this global variable"}&quot;? This action cannot be
            undone.
          </p>
        </div>
      )}
    </ConfirmDialog>
  );
}

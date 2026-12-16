// path: src/hooks/use-unsaved-settings-guard.ts

"use client";

import { useEffect } from "react";
import {
  selectHasUnsavedScoreTiers,
  useScoreTiersStore,
} from "@/stores/editor/useScoreTiersStore";

/**
 * Settings are saved explicitly (unlike pages, which autosave), so closing or
 * reloading the browser tab with unsaved settings would lose them. While any
 * are pending, ask the browser to confirm before leaving.
 *
 * Mounted once in the editor shell, not in the Settings view: unsaved edits
 * survive switching to another editor area, so the guard must too.
 */
export function useUnsavedSettingsGuard(): void {
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!selectHasUnsavedScoreTiers(useScoreTiersStore.getState())) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);
}

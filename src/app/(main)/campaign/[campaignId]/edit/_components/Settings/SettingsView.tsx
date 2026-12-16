"use client";

/**
 * The Settings editor area (`/campaign/{id}/edit/settings[/{section}]`):
 * campaign-wide settings, laid out as vertical tabs — a section list on the
 * left, the open section on the right.
 *
 * The URL picks the section (lib/editor/settings-url.ts); an unknown section
 * is replaced with the default. Only Score tiers has an editor so far; the
 * other sections show a placeholder.
 */

import Link from "next/link";
import { useEffect } from "react";
import { useCampaignEditorUrl } from "@/hooks/use-editor-url";
import {
  DEFAULT_SETTINGS_SECTION,
  SETTINGS_SECTIONS,
  SETTINGS_SECTION_LABELS,
  buildSettingsUrl,
  type SettingsSection,
} from "@/lib/editor/settings-url";
import { cn } from "@/lib/utils";
import {
  selectHasUnsavedScoreTiers,
  useScoreTiersStore,
} from "@/stores/editor/useScoreTiersStore";
import ScoreTiersSettings from "./ScoreTiersSettings";
import SettingsSectionPlaceholder from "./SettingsSectionPlaceholder";

function SectionContent({ section }: { section: SettingsSection }) {
  switch (section) {
    case "score-tiers":
      return <ScoreTiersSettings />;
    default:
      return <SettingsSectionPlaceholder section={section} />;
  }
}

export default function SettingsView({ campaignId }: { campaignId: string }) {
  const { urlState, navigateToSettingsSection } =
    useCampaignEditorUrl(campaignId);
  const requested = urlState.settingsSection;
  const active = requested ?? DEFAULT_SETTINGS_SECTION;

  // `/settings/<unknown>` → the default section, without a history entry.
  useEffect(() => {
    if (requested === null) {
      navigateToSettingsSection(DEFAULT_SETTINGS_SECTION, { replace: true });
    }
  }, [requested, navigateToSettingsSection]);

  const unsaved: Partial<Record<SettingsSection, boolean>> = {
    "score-tiers": useScoreTiersStore(selectHasUnsavedScoreTiers),
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 bg-background">
      <nav
        aria-label="Settings"
        className="flex w-60 shrink-0 flex-col overflow-y-auto border-r px-4 py-6"
      >
        <h2 className="px-3 pb-3 text-base font-semibold">Settings</h2>
        <ul className="flex flex-col gap-0.5">
          {SETTINGS_SECTIONS.map((section) => {
            const isActive = section === active;
            return (
              <li key={section}>
                <Link
                  href={buildSettingsUrl(campaignId, section)}
                  prefetch={false}
                  scroll={false}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex h-8 w-full items-center justify-between gap-2 rounded-lg px-3 text-sm outline-none",
                    "focus-visible:ring-2 focus-visible:ring-ring/50",
                    isActive
                      ? "bg-secondary font-medium text-foreground"
                      : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground",
                  )}
                >
                  <span className="truncate">
                    {SETTINGS_SECTION_LABELS[section]}
                  </span>
                  {unsaved[section] && (
                    <span className="flex items-center">
                      <span
                        aria-hidden
                        className="size-1.5 rounded-full bg-blue-500"
                      />
                      <span className="sr-only">(unsaved changes)</span>
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-8 py-10">
          <SectionContent section={active} />
        </div>
      </main>
    </div>
  );
}

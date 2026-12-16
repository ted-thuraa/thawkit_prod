"use client";

import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty";
import { Separator } from "@/components/ui/separator";
import {
  SETTINGS_SECTION_LABELS,
  type SettingsSection,
} from "@/lib/editor/settings-url";

/** Stand-in for a settings section whose editor isn't built yet. */
export default function SettingsSectionPlaceholder({
  section,
}: {
  section: SettingsSection;
}) {
  const label = SETTINGS_SECTION_LABELS[section];
  return (
    <div>
      <h1 className="text-lg font-semibold">{label}</h1>
      <Separator className="my-6" />
      <Empty className="rounded-2xl bg-secondary/40 py-12">
        <EmptyTitle>Coming soon</EmptyTitle>
        <EmptyDescription>
          {label} settings aren&apos;t available in the editor yet.
        </EmptyDescription>
      </Empty>
    </div>
  );
}

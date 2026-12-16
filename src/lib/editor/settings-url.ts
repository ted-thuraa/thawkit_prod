// path: src/lib/editor/settings-url.ts

/**
 * Pure URL contract for the Settings editor area (no React, no stores).
 *
 *   /campaign/{campaignId}/edit/settings              → the default section (General)
 *   /campaign/{campaignId}/edit/settings/{section}    → that section
 *
 * The URL is the single source of truth for which section is open, so a
 * refresh, back/forward or a shared link lands on the same tab. An unknown
 * section parses as `null`; the Settings view then replaces the URL with the
 * default section.
 */

import { buildAreaUrl } from "./editor-areas";

/** Sidebar order. */
export const SETTINGS_SECTIONS = [
  "general",
  "notifications",
  "score-tiers",
  "result-email",
  "abandon-email",
  "cookie-consent",
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export const DEFAULT_SETTINGS_SECTION: SettingsSection = "general";

export const SETTINGS_SECTION_LABELS: Record<SettingsSection, string> = {
  general: "General",
  notifications: "Notifications",
  "score-tiers": "Score tiers",
  "result-email": "Result email",
  "abandon-email": "Abandon email",
  "cookie-consent": "Cookie consent",
};

export function isSettingsSection(value: unknown): value is SettingsSection {
  return (
    typeof value === "string" &&
    (SETTINGS_SECTIONS as readonly string[]).includes(value)
  );
}

/**
 * The section a `settings/<segment>` URL selects: the default for the bare
 * `/settings` route, null for an unknown segment.
 */
export function parseSettingsSection(
  segment: string | null | undefined,
): SettingsSection | null {
  if (!segment) return DEFAULT_SETTINGS_SECTION;
  return isSettingsSection(segment) ? segment : null;
}

/** Canonical URL of a settings section. */
export function buildSettingsUrl(
  campaignId: string,
  section: SettingsSection,
): string {
  return `${buildAreaUrl(campaignId, "settings")}/${section}`;
}

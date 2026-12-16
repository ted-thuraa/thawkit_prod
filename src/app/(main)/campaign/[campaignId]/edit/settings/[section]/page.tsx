/**
 * Settings section route — /campaign/[campaignId]/edit/settings/[section]
 *
 * Renders nothing — same pattern as `edit/settings/page.tsx`: the persistent
 * client layout owns all editor content and reads the section from the URL
 * via `useCampaignEditorUrl()` (see lib/editor/settings-url.ts). This file
 * only makes the segment a matchable route; without it a deep link to a
 * section would 404.
 */
export default function SettingsSectionRoute() {
  return null;
}

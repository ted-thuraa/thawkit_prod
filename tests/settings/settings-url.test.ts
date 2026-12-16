// URL contract of the Settings editor area (lib/editor/settings-url.ts).
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS_SECTION,
  SETTINGS_SECTIONS,
  SETTINGS_SECTION_LABELS,
  buildSettingsUrl,
  parseSettingsSection,
} from "@/lib/editor/settings-url";
import { parseEditorRoute } from "@/lib/editor/editor-areas";

describe("settings sections", () => {
  it("are listed in sidebar order", () => {
    expect(SETTINGS_SECTIONS.map((s) => SETTINGS_SECTION_LABELS[s])).toEqual([
      "General",
      "Notifications",
      "Score tiers",
      "Result email",
      "Abandon email",
      "Cookie consent",
    ]);
  });

  it("default to General", () => {
    expect(DEFAULT_SETTINGS_SECTION).toBe("general");
  });
});

describe("parseSettingsSection", () => {
  it("resolves the bare route to the default section", () => {
    expect(parseSettingsSection(null)).toBe("general");
    expect(parseSettingsSection("")).toBe("general");
  });

  it("accepts every known section and nothing else", () => {
    for (const section of SETTINGS_SECTIONS) expect(parseSettingsSection(section)).toBe(section);
    for (const bad of ["Score-Tiers", "score_tiers", "billing", "constructor", "general/"]) {
      expect(parseSettingsSection(bad)).toBeNull();
    }
  });
});

describe("buildSettingsUrl", () => {
  it("round-trips through the editor route parser", () => {
    for (const section of SETTINGS_SECTIONS) {
      const url = buildSettingsUrl("camp_1", section);
      expect(url).toBe(`/campaign/camp_1/edit/settings/${section}`);
      const route = parseEditorRoute(url);
      expect(route.type).toBe("settings");
      expect(parseSettingsSection(route.resourceId)).toBe(section);
    }
  });
});

// @vitest-environment jsdom
/**
 * The REAL Settings view + Score tiers editor over the REAL score-tiers store
 * and REAL useCampaignEditorUrl, with an in-memory router. Only navigation,
 * the network adapter and toasts are stubbed.
 */
import "../file-manager/jsdom-polyfills";
import { createElement as h, useSyncExternalStore, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = { url: "/campaign/camp_1/edit/settings", history: [] as Array<{ kind: string; url: string }> };
  const set = (kind: string, url: string) => {
    state.url = url;
    state.history.push({ kind, url });
    listeners.forEach((l) => l());
  };
  return { state, set, subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)), get: () => state.url };
});

vi.mock("next/navigation", () => {
  const snapshot = () => nav.get();
  const useUrl = () => useSyncExternalStore(nav.subscribe, snapshot, snapshot);
  return {
    usePathname: () => new URL(useUrl(), "http://x").pathname,
    useSearchParams: () => new URL(useUrl(), "http://x").searchParams,
    useRouter: () => ({
      push: (u: string) => nav.set("push", u),
      replace: (u: string) => nav.set("replace", u),
      back: () => {},
      prefetch: () => {},
    }),
  };
});

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch: _p, scroll: _s, ...rest }: { href: string; children: ReactNode; prefetch?: boolean; scroll?: boolean }) =>
    h(
      "a",
      { ...rest, href, onClick: (e: MouseEvent) => (e.preventDefault(), nav.set("push", href)) },
      children,
    ),
}));

const { update, toast } = vi.hoisted(() => ({
  update: vi.fn(),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), message: vi.fn() }),
}));
// useCampaignEditorUrl → useEditorStore pulls in modules that load the auth
// config / UploadThing server module, which validate production env vars.
vi.mock("@/lib/auth/auth", () => ({ auth: {}, getServerSession: vi.fn() }));
vi.mock("@/lib/editor/editor-read-api", () => ({
  assetsReadApi: { fetchPage: vi.fn(), getByIds: vi.fn(), getFolders: vi.fn() },
  collectionsReadApi: new Proxy({}, { get: () => vi.fn() }),
  pagesReadApi: { getLayers: vi.fn() },
  callEditorAction: vi.fn(),
}));
vi.mock("@/lib/editor/editor-asset-write-api", () => ({
  assetsWriteApi: { delete: vi.fn() },
  assetFoldersApi: { create: vi.fn(), update: vi.fn() },
  assetsApi: { createSvg: vi.fn(), getFolderCounts: vi.fn(), getUsage: vi.fn() },
}));
vi.mock("@/lib/editor/editor-score-tier-write-api", () => ({
  scoreTiersActionsApi: { update: (...a: unknown[]) => update(...a) },
}));
vi.mock("sonner", () => ({ toast }));

import { TooltipProvider } from "@/components/ui/tooltip";
import SettingsView from "@/app/(main)/campaign/[campaignId]/edit/_components/Settings/SettingsView";
import { useScoreTiersStore } from "@/stores/editor/useScoreTiersStore";
import { createDefaultScoreTiers, updateScoreTier } from "@/lib/scoring";

const go = (url: string) => act(() => nav.set("push", url));
const renderView = () =>
  render(h(TooltipProvider, null, h(SettingsView, { campaignId: "camp_1" })));

const rows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1); // minus header
const saveButton = () => screen.getByRole("button", { name: "Save" });

beforeEach(() => {
  nav.state.url = "/campaign/camp_1/edit/settings";
  nav.state.history = [];
  update.mockReset();
  toast.success.mockReset();
  useScoreTiersStore.getState().hydrateFromBootstrap(createDefaultScoreTiers());
});
afterEach(cleanup);

describe("Settings view", () => {
  it("lists the sections in order and opens General by default", () => {
    renderView();
    const nav = screen.getByRole("navigation", { name: "Settings" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual([
      "General",
      "Notifications",
      "Score tiers",
      "Result email",
      "Abandon email",
      "Cookie consent",
    ]);
    expect(links[0]).toHaveProperty("ariaCurrent", "page");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("General");
    expect(screen.getByText("Coming soon")).toBeTruthy();
  });

  it("navigates between sections through the URL", async () => {
    renderView();
    fireEvent.click(screen.getByRole("link", { name: "Score tiers" }));
    expect(nav.state.url).toBe("/campaign/camp_1/edit/settings/score-tiers");
    await waitFor(() => expect(screen.getByRole("table")).toBeTruthy());
  });

  it("replaces an unknown section with the default one", async () => {
    nav.state.url = "/campaign/camp_1/edit/settings/billing";
    renderView();
    await waitFor(() =>
      expect(nav.state.history).toContainEqual({ kind: "replace", url: "/campaign/camp_1/edit/settings/general" }),
    );
  });
});

describe("Score tiers editor", () => {
  beforeEach(() => {
    nav.state.url = "/campaign/camp_1/edit/settings/score-tiers";
  });

  it("shows the default tiers with fixed ends and nothing to save", () => {
    renderView();
    expect(rows()).toHaveLength(3);
    expect(
      rows().map((r) => (within(r).getByRole("textbox", { name: /^Label/ }) as HTMLInputElement).value),
    ).toEqual(["Low", "Medium", "High"]);
    expect(screen.getByText("(fixed: The first tier always starts at 0%.)")).toBeTruthy();
    expect(screen.getByText("(fixed: The last tier always ends at 100%.)")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Remove Low" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Remove Medium" }) as HTMLButtonElement).disabled).toBe(false);
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("moves the neighbouring bound when a bound changes, and marks the tab unsaved", () => {
    renderView();
    const lowTo = screen.getByRole("textbox", { name: "Low: score % to" });
    fireEvent.focus(lowTo);
    fireEvent.change(lowTo, { target: { value: "49" } });
    expect((screen.getByRole("textbox", { name: "Medium: score % from" }) as HTMLInputElement).value).toBe("50");
    expect((saveButton() as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText("(unsaved changes)")).toBeTruthy();
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
  });

  it("adds a tier by splitting the last range, and removes one into the tier above", () => {
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "Add tier" }));
    expect(rows()).toHaveLength(4);
    expect((screen.getByRole("textbox", { name: "High: score % to" }) as HTMLInputElement).value).toBe("90");

    fireEvent.click(screen.getByRole("button", { name: "Remove Medium" }));
    expect(rows()).toHaveLength(3);
    expect((screen.getByRole("textbox", { name: "Low: score % to" }) as HTMLInputElement).value).toBe("79");
  });

  it("explains problems and blocks saving until they are fixed", () => {
    renderView();
    const label = screen.getByRole("textbox", { name: "Label for tier 2" });
    fireEvent.change(label, { target: { value: "low" } });
    expect(screen.getByText(/"low" is already used by another tier\./)).toBeTruthy();
    expect(label.getAttribute("aria-invalid")).toBe("true");
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(label, { target: { value: "Okay" } });
    expect(screen.queryByRole("list", { name: "Problems to fix before saving" })).toBeNull();
    expect((saveButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("saves the draft, confirms, and is clean afterwards", async () => {
    update.mockImplementation(async (tiers) => ({ data: { status: "saved", tiers } }));
    renderView();
    fireEvent.change(screen.getByRole("textbox", { name: "Label for tier 1" }), { target: { value: "Beginner " } });

    fireEvent.click(saveButton());

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Score tiers saved"));
    const [sent, expected] = update.mock.calls[0];
    expect(sent[0].label).toBe("Beginner");
    expect(expected).toEqual(createDefaultScoreTiers());
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText("Unsaved changes")).toBeNull();
  });

  it("explains a conflict with another session and keeps the user's edits", async () => {
    const theirs = updateScoreTier(createDefaultScoreTiers(), "tier_high", { label: "Top" });
    update.mockResolvedValue({ data: { status: "conflict", tiers: theirs } });
    renderView();
    fireEvent.change(screen.getByRole("textbox", { name: "Label for tier 1" }), { target: { value: "Beginner" } });

    fireEvent.click(saveButton());

    await waitFor(() => expect(screen.getByText("Changed in another session")).toBeTruthy());
    expect((screen.getByRole("textbox", { name: "Label for tier 1" }) as HTMLInputElement).value).toBe("Beginner");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("changes a tier's color from the palette or a typed hex value", async () => {
    renderView();
    const draftColor = () => useScoreTiersStore.getState().draft?.[0].color;

    fireEvent.click(screen.getByRole("button", { name: "Color for Low" }));
    fireEvent.click(await screen.findByRole("option", { name: "#3b82f6" }));
    expect(draftColor()).toBe("#3b82f6");

    fireEvent.click(screen.getByRole("button", { name: "Color for Low" }));
    const hex = await screen.findByRole("textbox", { name: "Hex color" });
    fireEvent.change(hex, { target: { value: "#ABC" } });
    fireEvent.keyDown(hex, { key: "Enter" });
    expect(draftColor()).toBe("#aabbcc");

    fireEvent.change(hex, { target: { value: "not a color" } });
    fireEvent.keyDown(hex, { key: "Enter" });
    expect(draftColor()).toBe("#aabbcc"); // invalid input is ignored
  });

  it("discards unsaved edits", () => {
    renderView();
    fireEvent.change(screen.getByRole("textbox", { name: "Label for tier 1" }), { target: { value: "Beginner" } });
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect((screen.getByRole("textbox", { name: "Label for tier 1" }) as HTMLInputElement).value).toBe("Low");
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps unsaved edits when switching to another section and back", async () => {
    renderView();
    fireEvent.change(screen.getByRole("textbox", { name: "Label for tier 1" }), { target: { value: "Beginner" } });
    await go("/campaign/camp_1/edit/settings/general");
    expect(screen.queryByRole("table")).toBeNull();
    await go("/campaign/camp_1/edit/settings/score-tiers");
    expect((screen.getByRole("textbox", { name: "Label for tier 1" }) as HTMLInputElement).value).toBe("Beginner");
  });
});

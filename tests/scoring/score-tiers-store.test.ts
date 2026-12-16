// useScoreTiersStore: draft / dirty tracking, server-confirmed saves,
// conflicts, and campaign-switch safety. Only the network adapter is mocked.
import { beforeEach, describe, expect, it, vi } from "vitest";

const update = vi.fn();
vi.mock("@/lib/editor/editor-score-tier-write-api", () => ({
  scoreTiersActionsApi: { update: (...a: unknown[]) => update(...a) },
}));

import {
  SCORE_TIERS_CONFLICT_MESSAGE,
  selectEditableScoreTiers,
  selectHasUnsavedScoreTiers,
  useScoreTiersStore,
} from "@/stores/editor/useScoreTiersStore";
import {
  createDefaultScoreTiers,
  setScoreTierTo,
  updateScoreTier,
  type ScoreTier,
} from "@/lib/scoring";

const store = () => useScoreTiersStore.getState();
const dirty = () => selectHasUnsavedScoreTiers(store());
const rename = (label: string) => (tiers: ScoreTier[]) =>
  updateScoreTier(tiers, "tier_low", { label });

beforeEach(() => {
  update.mockReset();
  store().hydrateFromBootstrap(createDefaultScoreTiers());
});

describe("draft", () => {
  it("starts clean, showing the saved tiers", () => {
    expect(dirty()).toBe(false);
    expect(selectEditableScoreTiers(store())).toEqual(createDefaultScoreTiers());
  });

  it("becomes dirty on an edit and clean again when the edit is undone", () => {
    store().editDraft(rename("Beginner"));
    expect(dirty()).toBe(true);
    expect(store().tiers[0].label).toBe("Low"); // saved list untouched
    store().editDraft(rename("Low"));
    expect(dirty()).toBe(false);
  });

  it("discards back to the saved tiers", () => {
    store().editDraft(rename("Beginner"));
    store().discardDraft();
    expect(dirty()).toBe(false);
    expect(selectEditableScoreTiers(store())[0].label).toBe("Low");
  });
});

describe("saveDraft", () => {
  it("sends the normalized draft plus the saved list it was based on", async () => {
    update.mockImplementation(async (tiers) => ({ data: { status: "saved", tiers } }));
    store().editDraft(rename("  Beginner  "));

    const result = await store().saveDraft();

    expect(result).toEqual({ ok: true });
    const [sent, expected] = update.mock.calls[0];
    expect(sent[0].label).toBe("Beginner");
    expect(expected).toEqual(createDefaultScoreTiers());
    expect(store().tiers[0].label).toBe("Beginner");
    expect(dirty()).toBe(false);
    expect(store().isSaving).toBe(false);
  });

  it("does nothing when there is nothing to save", async () => {
    expect(await store().saveDraft()).toEqual({ ok: true });
    expect(update).not.toHaveBeenCalled();
  });

  it("refuses an invalid draft without calling the server", async () => {
    store().editDraft((t) => setScoreTierTo(t, "tier_low", 90)); // Medium becomes 91–79
    const result = await store().saveDraft();
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(update).not.toHaveBeenCalled();
  });

  it("keeps the draft and reports the reason when the save fails", async () => {
    update.mockResolvedValue({ error: "You don't have access to this campaign." });
    store().editDraft(rename("Beginner"));

    const result = await store().saveDraft();

    expect(result).toEqual({ ok: false, reason: "error", error: "You don't have access to this campaign." });
    expect(dirty()).toBe(true);
    expect(store().saveError).toBe("You don't have access to this campaign.");
    expect(store().isSaving).toBe(false);
  });

  it("on a conflict adopts the stored tiers, keeps the user's draft, and saving again overwrites", async () => {
    const theirs = updateScoreTier(createDefaultScoreTiers(), "tier_high", { label: "Top" });
    update.mockResolvedValueOnce({ data: { status: "conflict", tiers: theirs } });
    store().editDraft(rename("Beginner"));

    const first = await store().saveDraft();

    expect(first).toMatchObject({ ok: false, reason: "conflict" });
    expect(store()).toMatchObject({ conflict: true, saveError: SCORE_TIERS_CONFLICT_MESSAGE });
    expect(store().tiers).toEqual(theirs);
    expect(selectEditableScoreTiers(store())[0].label).toBe("Beginner");

    update.mockImplementationOnce(async (tiers) => ({ data: { status: "saved", tiers } }));
    expect(await store().saveDraft()).toEqual({ ok: true });
    expect(update.mock.calls[1][1]).toEqual(theirs); // now based on their version
    expect(store()).toMatchObject({ conflict: false, saveError: null });
  });

  it("keeps edits made while a save was in flight", async () => {
    let resolve!: (v: unknown) => void;
    update.mockReturnValue(new Promise((r) => (resolve = r)));
    store().editDraft(rename("Beginner"));
    const sent = selectEditableScoreTiers(store());

    const pending = store().saveDraft();
    store().editDraft(rename("Novice"));
    resolve({ data: { status: "saved", tiers: sent } });
    await pending;

    expect(store().tiers[0].label).toBe("Beginner");
    expect(selectEditableScoreTiers(store())[0].label).toBe("Novice");
    expect(dirty()).toBe(true);
  });

  it("shares one request between concurrent saves", async () => {
    update.mockImplementation(async (tiers) => ({ data: { status: "saved", tiers } }));
    store().editDraft(rename("Beginner"));
    await Promise.all([store().saveDraft(), store().saveDraft()]);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("ignores a response that arrives after the editor switched campaigns", async () => {
    let resolve!: (v: unknown) => void;
    update.mockReturnValue(new Promise((r) => (resolve = r)));
    store().editDraft(rename("Beginner"));
    const pending = store().saveDraft();

    const otherCampaign = updateScoreTier(createDefaultScoreTiers(), "tier_low", { label: "Other" });
    store().hydrateFromBootstrap(otherCampaign);
    resolve({ data: { status: "saved", tiers: selectEditableScoreTiers(store()) } });
    await pending;

    expect(store().tiers).toEqual(otherCampaign);
    expect(store().isSaving).toBe(false);
  });
});

describe("reset", () => {
  it("drops the tiers and any draft", () => {
    store().editDraft(rename("Beginner"));
    store().reset();
    expect(store()).toMatchObject({ tiers: [], draft: null, hasLoaded: false });
  });
});

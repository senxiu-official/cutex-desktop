// Owner rule: an upgrade never drops or changes the owner's settings (public-release defaults audit, 2026-12-21).
// Every UI pref with a migration: a stored value of a current option loads unchanged, with the current rev or without
// any (a value saved before a rev cannot tell the old default from a choice, so it is not taken for either), and a
// save of some other pref followed by a reload keeps it. A migration only fills what is missing. Exceptions, each
// asserted below: options that no longer exist map to the same look (Shelf 让位 → 并排, hidden sidebar → the rail,
// an untinted header band → 图标下竖线), 系统行 rev 2 was an owner-ordered reset, and @ 排序 "agents" was never a choice
// before its rev (no setting existed).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FLIPS, pinFlippedDefaults } from "../src/renderer/src/modules/defaultFlips";
import { MODULES_PREFS_KEY } from "../src/renderer/src/modules/types";

const storage = new Map<string, string>();
beforeEach(() => {
  storage.clear();
  vi.resetModules();
  vi.stubGlobal("localStorage", { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k) });
});
const KEY = "cutex-desktop.ui";
const load = async () => (await import("../src/renderer/src/lib/prefs"));

/** Pref → every current option, and its rev key (if any). */
const MIGRATED: Array<{ key: string; values: unknown[]; rev?: string; revless?: "kept" | "reset" }> = [
  { key: "rowPreview", values: ["off", "director", "all"], rev: "rowPreviewRev", revless: "kept" },
  { key: "reasoningView", values: ["expanded", "collapsed", "hidden"], rev: "reasoningViewRev", revless: "kept" },
  { key: "sidePreview", values: ["replace", "links-new-tab", "new-tab"], rev: "sidePreviewRev", revless: "kept" },
  { key: "projectSeparation", values: ["none", "iconLine", "rail", "tint", "header"], rev: "projectSeparationRev", revless: "kept" },
  { key: "runningAgents", values: ["compact", "full", "avatars"], rev: "runningAgentsRev", revless: "kept" },
  { key: "agentAvatarDefault", values: ["emoji", "letter", "important"], rev: "agentAvatarDefaultRev", revless: "kept" },
  { key: "systemRows", values: ["plain", "band", "line"], rev: "systemRowsRev", revless: "reset" },
  { key: "atMentionOrder", values: ["profiles", "agents"], rev: "atMentionOrderRev", revless: "reset" },
  { key: "sideMode", values: ["push", "float"] },
  { key: "sidebarRail", values: [true, false] },
];

// Each case imports lib/prefs afresh (up to three times): its first, cold import can take several seconds under load.
describe("UI prefs: an explicit value survives the upgrade", { timeout: 30_000 }, () => {
  it.each(MIGRATED.flatMap(({ key, values, rev }) => values.map((value) => [key, value, rev] as const)))("%s = %s with the current rev: unchanged, also after another save and a reload", async (key, value, rev) => {
    const revs = (await load()).getUiPrefs() as unknown as Record<string, unknown>;
    vi.resetModules();
    storage.set(KEY, JSON.stringify({ [key]: value, ...(rev ? { [rev]: revs[rev] } : {}) }));
    let prefs = await load();
    expect((prefs.getUiPrefs() as unknown as Record<string, unknown>)[key]).toEqual(value);
    prefs.setUiPref("showMyAvatar", true);
    vi.resetModules();
    prefs = await load();
    expect((prefs.getUiPrefs() as unknown as Record<string, unknown>)[key]).toEqual(value);
  });

  it.each(MIGRATED.filter((m) => m.revless === "kept").flatMap(({ key, values }) => values.map((value) => [key, value] as const)))("%s = %s saved before its rev: kept (not taken for the old default)", async (key, value) => {
    storage.set(KEY, JSON.stringify({ [key]: value }));
    const prefs = await load();
    expect((prefs.getUiPrefs() as unknown as Record<string, unknown>)[key]).toEqual(value);
  });

  it("消息预览 never widens: a stored narrower scope stays, whatever its rev", async () => {
    const { migrateRowPreview } = await load();
    for (const rev of [undefined, 0, 1, 99]) {
      expect(migrateRowPreview("off", rev)).toBe("off");
      expect(migrateRowPreview("director", rev)).toBe("director");
    }
  });

  it("missing values are filled with the defaults", async () => {
    storage.set(KEY, JSON.stringify({}));
    const prefs = (await load()).getUiPrefs();
    expect(prefs).toMatchObject({ rowPreview: "all", reasoningView: "collapsed", sidePreview: "replace", projectSeparation: "none", runningAgents: "compact", agentAvatarDefault: "important", systemRows: "plain", atMentionOrder: "profiles", sideMode: "push", sidebarRail: false });
  });

  it("the exceptions: removed options keep their look; 系统行 before rev 2 and @ 排序 before rev 1 were never kept", async () => {
    storage.set(KEY, JSON.stringify({ sideMode: "yield", sidebarOpen: false, projectSeparation: "header", projectHeaderTint: false, systemRows: "band", atMentionOrder: "agents" }));
    const prefs = (await load()).getUiPrefs();
    expect(prefs).toMatchObject({ sideMode: "push", sidebarOpen: true, sidebarRail: true, projectSeparation: "iconLine", systemRows: "plain", atMentionOrder: "profiles" });
  });
});

describe("module switches: a saved choice survives every default flip", () => {
  it.each(DEFAULT_FLIPS.flatMap((flip) => [true, false].map((on) => [flip.id, on] as const)))("%s saved %s on an existing install stays", (id, on) => {
    const data = new Map<string, string>([[MODULES_PREFS_KEY, JSON.stringify({ v: 1, enabled: { [id]: on }, place: {} })]]);
    for (const flip of DEFAULT_FLIPS) if (flip.previousStartupMarker) data.set(flip.previousStartupMarker, "1");
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    pinFlippedDefaults(store);
    expect(JSON.parse(data.get(MODULES_PREFS_KEY)!).enabled[id]).toBe(on);
  });
});

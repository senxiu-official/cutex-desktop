// @vitest-environment jsdom
// 主管改成员设置 (cutex project-member-settings-v1, owner 2026-12-02): the event parser, who may undo what, where the rows
// go between turns, and the row — who / what / before → after, 撤销 naming the event, a refusal in plain words, an
// unconfirmed request with nothing to undo.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ revert: vi.fn(), owner: true }));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { on: () => () => {} }, apiFor: () => ({ revertMemberSettings: fx.revert }) }));
vi.mock("../src/renderer/src/store", () => ({ useApp: (select: (s: unknown) => unknown) => select({}), sidebarOf: () => ({ active: [{ cutexSessionId: "eva", displayName: "Eva" }], retired: [] }), featuresOf: () => new Set(fx.owner ? [] : ["users-self"]) }));
vi.mock("../src/shared/users", () => ({ isOwnerFeatures: () => fx.owner }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}(${Object.values(vars).join(",")})` : key) }) }));
import { memberSettingsRecordOf, memberSettingsUndoable, MEMBER_SETTINGS_CHANGED, MEMBER_SETTINGS_UNKNOWN, type MemberSettingsRecord } from "../src/shared/memberSettings";
import { placeMemberSettings } from "../src/renderer/src/lib/memberSettingsLive";
import { MemberSettingsRow } from "../src/renderer/src/components/MemberSettingsRow";
import { zhCN } from "../src/renderer/src/modules/projects/i18n";
import { en } from "../src/renderer/src/modules/projects/i18n.en";

const envelope = (eventId: string, method: string, params: Record<string, unknown>) => ({ eventId, cutexSessionId: "lead", receivedAt: "2026-12-02T01:00:00Z", cutex: { method, params } });
const director = { kind: "director", sessionId: "eva", displayName: "Eva" };
const base = { projectId: "desktop", targetSessionId: "lead", actor: director, effectiveWhen: "nextTurn", actionId: "a" };
const changed = (id = "e1", at = "2026-12-02T01:00:00Z", extra: Record<string, unknown> = {}) =>
  memberSettingsRecordOf(envelope(id, MEMBER_SETTINGS_CHANGED, { ...base, changedAt: at, changes: { model: { before: "gpt-5.5", after: "gpt-6.1-sol" }, serviceTier: { before: "default", after: "ultrafast" } }, ...extra }))!;

describe("member settings events", () => {
  it("reads a change, an unconfirmed request and an undo; ignores other events", () => {
    expect(changed()).toEqual({
      eventId: "e1", sessionId: "lead", projectId: "desktop", actor: { kind: "director", sessionId: "eva", displayName: "Eva" }, changedAt: "2026-12-02T01:00:00Z",
      effectiveWhen: "nextTurn", changes: { model: { before: "gpt-5.5", after: "gpt-6.1-sol" }, serviceTier: { before: "default", after: "ultrafast" } }, outcome: "applied", revertsEventId: null,
    });
    const unknown = memberSettingsRecordOf(envelope("e2", MEMBER_SETTINGS_UNKNOWN, { ...base, changedAt: "t", code: "member_settings_outcome_unknown", requestedChanges: { reasoningEffort: { before: "high", after: null } } }))!;
    expect(unknown).toMatchObject({ outcome: "unknown", changes: { reasoningEffort: { before: "high", after: null } } });
    expect(memberSettingsRecordOf(envelope("e3", "cutex/session/defaultsUpdated", {}))).toBeNull();
    expect(memberSettingsRecordOf(envelope("e4", MEMBER_SETTINGS_CHANGED, { ...base, changes: {} }))).toBeNull();
  });

  it("only an applied Director change not undone yet can be undone", () => {
    const a = changed("e1");
    const undo = changed("u1", "2026-12-02T01:01:00Z", { actor: { kind: "owner" }, revertsEventId: "e1" });
    const unknown = { ...changed("e2"), outcome: "unknown" as const };
    expect(memberSettingsUndoable(a, [a])).toBe(true);
    expect(memberSettingsUndoable(a, [a, undo])).toBe(false);
    expect(memberSettingsUndoable(undo, [a, undo])).toBe(false);
    expect(memberSettingsUndoable(unknown, [unknown])).toBe(false);
  });

  it("places a change after the turn before it; turns without times put it last; older ones at the head", () => {
    const turns = [{ id: "t1", startedAt: Date.parse("2026-12-02T00:00:00Z") / 1000 }, { id: "t2", startedAt: Date.parse("2026-12-02T02:00:00Z") / 1000 }];
    const rows = ["t1", "t1", "t2", "t2"];
    const p = placeMemberSettings([changed("e1", "2026-12-02T01:00:00Z"), changed("e2", "2026-12-02T03:00:00Z"), changed("e0", "2026-12-01T23:00:00Z")], rows, turns, { olderHistory: false });
    expect([...p.after.entries()].map(([i, list]) => [i, list.map((r) => r.eventId)])).toEqual([[1, ["e1"]], [3, ["e2"]]]);
    expect(p.head.map((r) => r.eventId)).toEqual(["e0"]);
    expect(placeMemberSettings([changed("e0", "2026-12-01T23:00:00Z")], rows, turns, { olderHistory: true }).head).toEqual([]);
    const untimed = placeMemberSettings([changed("e1")], ["t1", "t2"], [{ id: "t1", startedAt: null }, { id: "t2", startedAt: null }], { olderHistory: true });
    expect([...untimed.after.keys()]).toEqual([1]);
  });

  it("every string has zh-CN and en", () => {
    const keys = Object.keys(zhCN).filter((k) => k.startsWith("projects.memberSettings.") || k.startsWith("projects.directorUltrafast"));
    expect(keys.length).toBeGreaterThan(20);
    for (const k of keys) expect((en as Record<string, string>)[k], k).toBeTruthy();
  });
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const render = (record: MemberSettingsRecord, all: MemberSettingsRecord[] = [record]) => act(async () => root.render(h(MemberSettingsRow, { record, all, hostId: "h", sessionId: "lead" })));

describe("member settings row", () => {
  beforeEach(() => {
    fx.revert.mockReset();
    fx.owner = true;
    div = document.createElement("div");
    document.body.append(div);
    root = createRoot(div);
  });
  afterEach(() => { act(() => root.unmount()); div.remove(); });

  it("says who changed what, before → after, and when it applies", async () => {
    await render(changed());
    const row = div.querySelector("[data-member-settings]")!;
    expect(row.textContent).toContain("projects.memberSettings.changed(projects.memberSettings.director(Eva))");
    expect(row.querySelector('[data-member-settings-change="model"]')!.textContent).toBe("projects.memberSettings.key.model gpt-5.5  Sol 6.1");
    expect(row.querySelector('[data-member-settings-change="model"] [data-icon="to"]')).not.toBeNull();
    expect(row.querySelector('[data-member-settings-change="serviceTier"]')!.textContent).toBe("projects.memberSettings.key.serviceTier speed.standard  speed.ultrafast");
    expect(row.textContent).toContain("projects.memberSettings.nextTurn");
  });

  it("撤销 names the event; a refusal says why in words", async () => {
    fx.revert.mockResolvedValue({ ok: false, code: "member_settings_revert_conflict", message: "" });
    await render(changed("e7"));
    await act(async () => (div.querySelector("[data-member-settings-undo]") as HTMLButtonElement).click());
    expect(fx.revert).toHaveBeenCalledWith("lead", "e7");
    expect(div.querySelector('[role="alert"]')!.textContent).toBe("projects.memberSettings.error.member_settings_revert_conflict");
  });

  it("shows the PA's name and lets only the owner undo the applied change", async () => {
    const record = changed("pa-change", "2026-12-02T01:00:00Z", {
      actor: { kind: "personalAssistant", sessionId: "pa-session", displayName: "Kai" },
    });
    fx.revert.mockResolvedValue({ ok: true });
    await render(record);
    expect(div.textContent).toContain("projects.memberSettings.changed(projects.memberSettings.assistant(Kai))");
    await act(async () => div.querySelector<HTMLButtonElement>("[data-member-settings-undo]")!.click());
    expect(fx.revert).toHaveBeenCalledWith("lead", "pa-change");

    const undo = changed("u1", "2026-12-02T01:01:00Z", { actor: { kind: "owner" }, revertsEventId: record.eventId });
    await render(record, [record, undo]);
    expect(div.querySelector("[data-member-settings-undo]")).toBeNull();
    expect(div.querySelector("[data-member-settings-undone]")).not.toBeNull();
    await render({ ...record, outcome: "unknown" });
    expect(div.querySelector("[data-member-settings-undo]")).toBeNull();
    fx.owner = false;
    await render(record);
    expect(div.querySelector("[data-member-settings-undo]")).toBeNull();
  });

  it("an undone change, an unconfirmed request and a non-owner window offer no 撤销", async () => {
    const a = changed("e1");
    await render(a, [a, changed("u1", "2026-12-02T01:01:00Z", { actor: { kind: "owner" }, revertsEventId: "e1" })]);
    expect(div.querySelector("[data-member-settings-undo]")).toBeNull();
    expect(div.querySelector("[data-member-settings-undone]")).not.toBeNull();
    const unknown = { ...changed("e2"), outcome: "unknown" as const };
    await render(unknown);
    expect(div.querySelector("[data-member-settings-unknown]")).not.toBeNull();
    expect(div.querySelector("[data-member-settings-undo]")).toBeNull();
    fx.owner = false;
    await render(changed("e3"));
    expect(div.querySelector("[data-member-settings-undo]")).toBeNull();
  });
});

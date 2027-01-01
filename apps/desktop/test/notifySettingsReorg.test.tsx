// @vitest-environment jsdom
// Settings › 通知 reorganised (owner 2026-12-07, D:/at/notify-settings-study/REPORT.md): 回合完成 first with what
// its level does (cutex r325 `effective.eventMethods`: 你的回合已完成 is an in-app mark only by default; an explicit
// level uses the level's 通知方式, ↺ returns to the recommendation; older hosts: the level's row), the matrix and the
// other events on the 高级规则 sub-page, and every popup's settings entry landing on its host and event row.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decideLocally, eventMethodRow, hasEventMethods, pickedLevelValue, recommendedLevel, type NotificationLevelsPatch, type NotificationLevelsView } from "../src/shared/notificationLevels";
import { alertSettingsTarget, sanitizeNotifySettingsTarget, type OwnerAlertItem } from "../src/shared/ownerAlert";
import { deliveredNotifyTarget, eventAnchor, notifySettingsPlace, reasonEvent, rememberNotifyTarget } from "../src/renderer/src/lib/notifyTargets";
import { zhCN as zh } from "../src/renderer/src/modules/notifications/i18n";
import { en } from "../src/renderer/src/modules/notifications/i18n.en";

const { I18nProvider } = await import("../src/renderer/src/i18n");
const { EventsSection, MatrixSection, SafetyBlockSection, TurnsSection } = await import("../src/renderer/src/modules/notifications/NotificationsPage");
const { mock } = await import("../src/renderer/src/modules/notifications/mock");
const { default: notificationsModule } = await import("../src/renderer/src/modules/notifications/index");
type TargetLevels = import("../src/renderer/src/modules/notifications/targetLevels").TargetLevels;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const api = mock.api!({ legacy: false } as never) as { notificationLevels(): Promise<NotificationLevelsView>; patchNotificationLevels(p: NotificationLevelsPatch): Promise<NotificationLevelsView> };
const OWNER = "turn.owner.completed";
const OTHER = "turn.other.completed";

/** Without r325: no `eventMethods` (an older host). */
const older = (v: NotificationLevelsView): NotificationLevelsView => ({ ...v, effective: { ...v.effective, eventMethods: undefined } });

describe("r325 eventMethods (shared)", () => {
  it("你的回合已完成 drops the desktop notification by default (saved cells kept); the level's row stays the level's", async () => {
    const v = await api.notificationLevels();
    expect(v.effective.eventLevels[OWNER]).toBe("inform");
    expect(hasEventMethods(v, OWNER)).toBe(true);
    expect(hasEventMethods(v, OTHER)).toBe(false);
    const row = eventMethodRow(v, OWNER, "inform");
    // The recommendation overrides only `desktop`; the mock's saved inform · sound cell stays.
    expect(Object.entries(row).filter(([, on]) => on).map(([m]) => m)).toEqual(["mark", "sound"]);
    // The matrix itself is untouched: inform still shows a desktop notification for the other events.
    expect(v.effective.methods.inform?.desktop).toBe(true);
    expect(decideLocally(v, [OWNER]).actions).toEqual(["mark", "sound"]);
    expect(decideLocally(v, [OWNER]).channels).toEqual([]);
    // Without saved cells (r325's recommended preset): the in-app mark only.
    const plain = { ...v, effective: { ...v.effective, eventMethods: { [OWNER]: { needsYou: false, mark: true, desktop: false, phone: false, sound: false, bigAlert: false } } } };
    expect(decideLocally(plain, [OWNER])).toMatchObject({ level: "inform", actions: ["mark"], channels: [] });
  });

  it("older hosts (no eventMethods): the level's row, as before", async () => {
    const v = older(await api.notificationLevels());
    expect(hasEventMethods(v, OWNER)).toBe(false);
    expect(decideLocally(v, [OWNER]).actions).toContain("desktop");
  });

  it("a mute that lowers the level drops the event's own row (cutex applies it after scope handling)", async () => {
    const v = await api.notificationLevels();
    const muted = { ...v, settings: { ...v.settings, projectOverrides: { p1: "mute" as const } } };
    expect(decideLocally(muted, [OWNER], { projectId: "p1" })).toMatchObject({ level: "record", actions: [] });
  });

  it("an explicit inform opts into the level's row; null returns to the recommendation", async () => {
    let v = await api.patchNotificationLevels({ events: { levels: { [OWNER]: "inform" } } });
    expect(v.events.find((e) => e.id === OWNER)?.overridden).toBe(true);
    expect(hasEventMethods(v, OWNER)).toBe(false);
    expect(decideLocally(v, [OWNER]).actions).toContain("desktop");
    v = await api.patchNotificationLevels({ events: { levels: { [OWNER]: null } } });
    expect(v.events.find((e) => e.id === OWNER)?.overridden).toBe(false);
    expect(decideLocally(v, [OWNER]).actions).toEqual(["mark", "sound"]);
  });
});

describe("picking the recommended level restores the recommendation (r49 round trip)", () => {
  it("the preset's level is sent as null, any other level as itself", async () => {
    const v = await api.notificationLevels();
    expect(recommendedLevel(v, OWNER)).toBe("inform");
    expect(pickedLevelValue(v, OWNER, "inform")).toBeNull();
    expect(pickedLevelValue(v, OWNER, "record")).toBe("record");
  });
});

describe("where a notification's settings are", () => {
  it("回合完成 rows are on the page; every other event (主人通知's too) on 高级规则; none: the page", () => {
    expect(notifySettingsPlace(OWNER)).toEqual({ anchor: `event-${OWNER}` });
    expect(notifySettingsPlace("ownerNotify.urgent")).toEqual({ sub: "advanced", anchor: "event-ownerNotify.urgent" });
    expect(notifySettingsPlace("native.approval")).toEqual({ sub: "advanced", anchor: "event-native.approval" });
    expect(notifySettingsPlace(undefined)).toEqual({});
  });

  it("a 通知中心 row's one reason names its event; others open the page", () => {
    expect(reasonEvent("approval")).toBe("native.approval");
    expect(reasonEvent("confirm")).toBe("native.approval");
    expect(reasonEvent("question")).toBe("native.question");
    expect(reasonEvent("review")).toBe("delegation.pendingReview");
    expect(reasonEvent("ownerReply")).toBe("ownerNotify.needsReply");
    // A safety block's settings are its switch on the page.
    expect(reasonEvent("safetyBlock")).toBe("system.safetyBlock");
    expect(notifySettingsPlace("system.safetyBlock")).toEqual({ anchor: "event-system.safetyBlock" });
    expect(reasonEvent("check")).toBeUndefined();
    expect(reasonEvent(undefined)).toBeUndefined();
  });

  it("remembers the latest 200 deliveries' host and event by key", () => {
    rememberNotifyTarget("k0", { hostId: "h0", event: OWNER });
    expect(deliveredNotifyTarget("k0")).toEqual({ hostId: "h0", event: OWNER });
    for (let i = 1; i <= 200; i++) rememberNotifyTarget(`k${i}`, { event: "runtime.error" });
    expect(deliveredNotifyTarget("k0")).toBeNull();
    expect(deliveredNotifyTarget("k200")).toEqual({ event: "runtime.error" });
  });

  it("an alert's target: owner_notify → its host and message type; event alert → its key; demo → none", () => {
    const base: OwnerAlertItem = { notificationId: "ntf-1", agentId: "a", agentName: "A", level: "attention", text: "", createdAt: "", needsReply: false, delegation: null, job: null, hostId: "h2" };
    expect(alertSettingsTarget(base)).toEqual({ hostId: "h2", event: "ownerNotify.attention" });
    expect(alertSettingsTarget({ ...base, needsReply: true })).toEqual({ hostId: "h2", event: "ownerNotify.needsReply" });
    expect(alertSettingsTarget({ ...base, kind: "event", notificationId: "evt:turn:a:1" })).toEqual({ alertKey: "turn:a:1" });
    expect(alertSettingsTarget({ ...base, demo: true })).toEqual({});
    expect(alertSettingsTarget(undefined)).toEqual({});
    expect(sanitizeNotifySettingsTarget({ hostId: "h 2", event: "x.y", alertKey: "../" })).toEqual({ event: "x.y" });
    expect(sanitizeNotifySettingsTarget({})).toBeUndefined();
    expect(sanitizeNotifySettingsTarget("x")).toBeUndefined();
  });

  it("old links to 通知方式 / 事件分级 land on the 高级规则 sub-page", () => {
    const page = notificationsModule.contributes!["settings.page"]![0]!;
    expect(page.subPages?.advanced?.anchors).toEqual(["levels", "events"]);
    expect(page.sections?.map((s) => s.anchor)).toEqual(["device", "turns", "safetyBlock", "levels", "events"]);
  });
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

/** A host answering at once (the mock's PATCH). */
function liveHost(view: NotificationLevelsView) {
  let current = view;
  const calls: NotificationLevelsPatch[] = [];
  let draw = () => {};
  const levels = (): TargetLevels => ({
    view: current,
    error: null,
    patch: async (patch) => {
      calls.push(patch);
      current = await api.patchNotificationLevels(patch);
      act(draw);
      return current;
    },
  });
  return { calls, levels, bind: (f: () => void) => (draw = f) };
}

const effect = (id: string) => host.querySelector(`[data-event-effect="${id}"]`)?.textContent ?? "";
const either = (key: keyof typeof zh) => [zh[key], en[key]];

describe("安全检查 card (owner 2026-12-16)", () => {
  const SAFETY = "system.safetyBlock";
  const toggle = () => host.querySelector<HTMLButtonElement>(`#settings-${CSS.escape(eventAnchor(SAFETY))} [role=switch]`);
  it("switches the event between 需要你 (the recommendation) and 仅记录", async () => {
    const live = liveHost(await api.notificationLevels());
    const draw = () => root.render(h(I18nProvider, null, h(SafetyBlockSection, { levels: live.levels() })));
    live.bind(draw);
    act(draw);
    await flush();
    expect(toggle()?.getAttribute("aria-checked")).toBe("true");
    await act(async () => toggle()!.click());
    await flush();
    expect(live.calls.at(-1)).toEqual({ events: { levels: { [SAFETY]: "record" } } });
    expect(toggle()?.getAttribute("aria-checked")).toBe("false");
    await act(async () => toggle()!.click());
    await flush();
    // Back on: the recommended level (needsYou), saved as no override.
    expect(live.calls.at(-1)).toEqual({ events: { levels: { [SAFETY]: null } } });
    expect(toggle()?.getAttribute("aria-checked")).toBe("true");
  });

  it("is absent on a host that does not list the event", async () => {
    const v = await api.notificationLevels();
    act(() => root.render(h(I18nProvider, null, h(SafetyBlockSection, { levels: liveHost({ ...v, events: v.events.filter((e) => e.id !== SAFETY) }).levels() }))));
    await flush();
    expect(host.innerHTML).toBe("");
  });
});

describe("回合完成 card", () => {
  it("shows both completion events with their effect; 你的回合 offers the level's methods, ↺ returns", async () => {
    const live = liveHost(await api.notificationLevels());
    const draw = () => root.render(h(I18nProvider, null, h(TurnsSection, { levels: live.levels() })));
    live.bind(draw);
    act(draw);
    await flush();
    expect(host.querySelector(`#settings-${CSS.escape(eventAnchor(OWNER))}`)).not.toBeNull();
    expect(host.querySelector(`#settings-${CSS.escape(eventAnchor(OTHER))}`)).not.toBeNull();
    expect(either("notifications.method.desktop").some((s) => effect(OWNER).includes(s))).toBe(false);
    expect(either("notifications.method.sound").some((s) => effect(OWNER).includes(s))).toBe(true);
    // The mock's 其他回合 is set to inform explicitly: the level's methods (desktop among them).
    expect(either("notifications.method.desktop").some((s) => effect(OTHER).includes(s))).toBe(true);

    const useLevel = [...host.querySelectorAll<HTMLButtonElement>(`[data-event-effect="${OWNER}"] button`)][0]!;
    expect(either("notifications.turns.useLevel")).toContain(useLevel.textContent);
    await act(async () => useLevel.click());
    await flush();
    expect(live.calls.at(-1)).toEqual({ events: { levels: { [OWNER]: "inform" } } });
    expect(either("notifications.method.desktop").some((s) => effect(OWNER).includes(s))).toBe(true);
    expect(host.querySelector(`[data-event-effect="${OWNER}"] button`)).toBeNull();
    // The explicit level is shown as such (and ↺ is offered below).
    expect(either("notifications.turns.explicit").some((s) => effect(OWNER).includes(s))).toBe(true);

    // ↺ (the row's reset) returns to the recommendation.
    const reset = host.querySelector<HTMLButtonElement>(`#settings-${CSS.escape(eventAnchor(OWNER))} button:not(:disabled)[title]`);
    expect(reset).not.toBeNull();
    await act(async () => reset!.click());
    await flush();
    expect(live.calls.at(-1)).toEqual({ events: { levels: { [OWNER]: null } } });
    expect(either("notifications.method.desktop").some((s) => effect(OWNER).includes(s))).toBe(false);
    expect(either("notifications.method.sound").some((s) => effect(OWNER).includes(s))).toBe(true);
  });

  it("r325's recommended row with only the mark: 「仅在应用内标记」", async () => {
    const v = await api.notificationLevels();
    const plain = { ...v, effective: { ...v.effective, eventMethods: { [OWNER]: { needsYou: false, mark: true, desktop: false, phone: false, sound: false, bigAlert: false } } } };
    act(() => root.render(h(I18nProvider, null, h(TurnsSection, { levels: liveHost(plain).levels() }))));
    await flush();
    expect(either("notifications.turns.markOnly").some((s) => effect(OWNER).includes(s))).toBe(true);
  });

  it("an older host: the level's own row, no 改按通知等级提醒", async () => {
    const live = liveHost(older(await api.notificationLevels()));
    act(() => root.render(h(I18nProvider, null, h(TurnsSection, { levels: live.levels() }))));
    await flush();
    expect(either("notifications.method.desktop").some((s) => effect(OWNER).includes(s))).toBe(true);
    expect(host.querySelector(`[data-event-effect="${OWNER}"] button`)).toBeNull();
  });

  it("高级规则's event list leaves the completion events to the card", async () => {
    const live = liveHost(await api.notificationLevels());
    act(() => root.render(h(I18nProvider, null, h(EventsSection, { levels: live.levels(), exclude: [OWNER, OTHER] }))));
    await flush();
    expect(host.querySelector(`#settings-${CSS.escape(eventAnchor(OWNER))}`)).toBeNull();
    expect(host.querySelector(`#settings-${CSS.escape(eventAnchor("native.approval"))}`)).not.toBeNull();
  });
});

describe("r49 findings in the UI", () => {
  it("记录 and back to 告知 leaves no explicit level: the recommendation (no banner) returns", async () => {
    const live = liveHost(await api.notificationLevels());
    const draw = () => root.render(h(I18nProvider, null, h(TurnsSection, { levels: live.levels() })));
    live.bind(draw);
    act(draw);
    await flush();
    const row = () => host.querySelector(`#settings-${CSS.escape(eventAnchor(OWNER))}`)!;
    const radio = (i: number) => row().querySelectorAll<HTMLElement>('[role="radio"]')[i]!;
    await act(async () => radio(3).click()); // 记录
    await flush();
    expect(live.calls.at(-1)).toEqual({ events: { levels: { [OWNER]: "record" } } });
    await act(async () => radio(2).click()); // 告知 = the recommended level
    await flush();
    expect(live.calls.at(-1)).toEqual({ events: { levels: { [OWNER]: null } } });
    expect(either("notifications.method.desktop").some((s) => effect(OWNER).includes(s))).toBe(false);
    expect(either("notifications.turns.explicit").some((s) => effect(OWNER).includes(s))).toBe(false);
  });

  it("the matrix says which event uses its own row and offers the level's row; older hosts show nothing", async () => {
    const live = liveHost(await api.notificationLevels());
    const draw = () => root.render(h(I18nProvider, null, h(MatrixSection, { levels: live.levels() })));
    live.bind(draw);
    act(draw);
    await flush();
    const note = host.querySelector(`[data-matrix-event-row="${OWNER}"]`);
    expect(note).not.toBeNull();
    await act(async () => note!.querySelector("button")!.click());
    await flush();
    expect(live.calls.at(-1)).toEqual({ events: { levels: { [OWNER]: "inform" } } });
    expect(host.querySelector(`[data-matrix-event-row="${OWNER}"]`)).toBeNull();
    await api.patchNotificationLevels({ events: { levels: { [OWNER]: null } } });

    act(() => root.render(h(I18nProvider, null, h(MatrixSection, { levels: liveHost(older(live.levels().view!)).levels() }))));
    await flush();
    expect(host.querySelector("[data-matrix-event-rows]")).toBeNull();
  });
});

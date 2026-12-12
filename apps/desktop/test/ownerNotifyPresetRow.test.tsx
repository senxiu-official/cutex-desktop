// @vitest-environment jsdom
// 主人通知 card (owner 2026-12-09): the owner_notify tool's card had a table 「每种消息的通知等级」 with the same words
// on both sides (「告知 → 记录」). Now the card has one row 安静 / 推荐 / 全部 / 自定义 (picked in place; 自定义 opens
// 高级规则 at the 主人通知 rows), and 高级规则 labels those rows by what the agent marked, with a column for the level.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { NotificationLevelsPatch, NotificationLevelsView } from "../src/shared/notificationLevels";

const { I18nProvider } = await import("../src/renderer/src/i18n");
const { EventsSection, OwnerNotifyPresetRow } = await import("../src/renderer/src/modules/notifications/NotificationsPage");
const { ownerNotifyPreset, ownerNotifyPresetPatch } = await import("../src/renderer/src/modules/notifications/ownerNotifyPresets");
const { mock } = await import("../src/renderer/src/modules/notifications/mock");
const { notifySettingsPlace, OWNER_NOTIFY_LEVELS_ANCHOR } = await import("../src/renderer/src/lib/notifyTargets");
const { useSettingsShelf } = await import("../src/renderer/src/lib/settingsShelf");
type TargetLevels = import("../src/renderer/src/modules/notifications/targetLevels").TargetLevels;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const api = mock.api!({ legacy: false } as never) as { notificationLevels(): Promise<NotificationLevelsView>; patchNotificationLevels(p: NotificationLevelsPatch): Promise<NotificationLevelsView> };
const OWNER = ["ownerNotify.info", "ownerNotify.attention", "ownerNotify.urgent", "ownerNotify.needsReply", "ownerNotify.rateLimited"];

let host: HTMLDivElement;
let root: Root;
beforeEach(async () => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  // Back to the recommendation (the mock host is shared by the file's tests).
  await api.patchNotificationLevels({ events: { levels: Object.fromEntries(OWNER.map((id) => [id, null])) } });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

function liveHost(view: NotificationLevelsView) {
  const calls: NotificationLevelsPatch[] = [];
  let current = view;
  let rerender = () => {};
  const levels = (): TargetLevels => ({
    view: current,
    error: null,
    patch: async (patch) => {
      calls.push(patch);
      current = await api.patchNotificationLevels(patch);
      rerender();
      return current;
    },
  });
  return { calls, levels, bind: (f: () => void) => (rerender = f) };
}

async function mount(node: (levels: TargetLevels) => ReturnType<typeof h>) {
  const fake = liveHost(await api.notificationLevels());
  const draw = () => root.render(h(I18nProvider, null, node(fake.levels())));
  fake.bind(() => act(draw));
  act(draw);
  await flush();
  return fake;
}

const radios = () => [...host.querySelectorAll<HTMLElement>('[role="radio"]')];
const checked = () => radios().find((r) => r.getAttribute("aria-checked") === "true")?.textContent;

describe("the preset of 主人通知's rows (pure)", () => {
  it("recommended rows read as 推荐; 安静 / 全部 save their levels, a level equal to the recommendation as none", async () => {
    const view = await api.notificationLevels();
    expect(ownerNotifyPreset(view)).toBe("default");
    const quiet = ownerNotifyPresetPatch(view, "quiet").events!.levels!;
    // Recommended: info record, attention inform, urgent urgent, needsReply needsYou, rateLimited record.
    expect(quiet).toEqual({ "ownerNotify.info": null, "ownerNotify.attention": "record", "ownerNotify.urgent": "needsYou", "ownerNotify.needsReply": null, "ownerNotify.rateLimited": null });
    expect(ownerNotifyPreset(await api.patchNotificationLevels({ events: { levels: quiet } }))).toBe("quiet");
    const all = ownerNotifyPresetPatch(view, "all").events!.levels!;
    expect(all).toEqual({ "ownerNotify.info": "inform", "ownerNotify.attention": "needsYou", "ownerNotify.urgent": null, "ownerNotify.needsReply": null, "ownerNotify.rateLimited": "inform" });
    expect(ownerNotifyPreset(await api.patchNotificationLevels({ events: { levels: all } }))).toBe("all");
    expect(ownerNotifyPresetPatch(view, "default").events!.levels).toEqual(Object.fromEntries(OWNER.map((id) => [id, null])));
  });

  it("rows matching none of them read as 自定义; other events never change the choice", async () => {
    expect(ownerNotifyPreset(await api.patchNotificationLevels({ events: { levels: { "turn.other.completed": "urgent" } } }))).toBe("default");
    expect(ownerNotifyPreset(await api.patchNotificationLevels({ events: { levels: { "ownerNotify.info": "urgent" } } }))).toBe("custom");
  });
});

describe("主人通知 card: one preset row", () => {
  it("picks 安静 in place (one PATCH of the 主人通知 rows) and back to 推荐", async () => {
    const fake = await mount((levels) => h(OwnerNotifyPresetRow, { levels }));
    expect(radios().map((r) => r.textContent)).toEqual(["Quiet", "Recommended", "Everything", "Custom"]);
    expect(checked()).toBe("Recommended");
    await act(async () => radios()[0]!.click());
    await flush();
    expect(fake.calls).toHaveLength(1);
    expect(Object.keys(fake.calls[0]!.events!.levels!).sort()).toEqual([...OWNER].sort());
    expect(checked()).toBe("Quiet");
    await act(async () => radios()[1]!.click());
    await flush();
    expect(checked()).toBe("Recommended");
    expect(fake.calls[1]!.events!.levels).toEqual(Object.fromEntries(OWNER.map((id) => [id, null])));
  });

  it("自定义 writes nothing and opens 高级规则; rows set one by one show 自定义", async () => {
    await api.patchNotificationLevels({ events: { levels: { "ownerNotify.info": "urgent" } } });
    const fake = await mount((levels) => h(OwnerNotifyPresetRow, { levels }));
    expect(checked()).toBe("Custom");
    act(() => useSettingsShelf.setState({ open: false }));
    await act(async () => radios()[3]!.click());
    expect(fake.calls).toHaveLength(0);
    expect(useSettingsShelf.getState().params).toMatchObject({ tab: "notifications", sub: "advanced" });
  });
});

describe("高级规则: 主人通知 rows say what the agent marked", () => {
  it("rows titled by the agent's mark, with a column for the level that alerts you, under one deep-link anchor", async () => {
    await mount((levels) => h(EventsSection, { levels }));
    const group = host.querySelector(`#settings-${OWNER_NOTIFY_LEVELS_ANCHOR}`)!;
    expect(group).not.toBeNull();
    expect(group.querySelector("[data-owner-notify-columns]")!.textContent).toContain("Alerts you at");
    const titles = [...group.querySelectorAll('[id^="settings-event-"]')].map((r) => r.querySelector("span.truncate")?.textContent);
    expect(titles).toEqual(["Agent marked Inform", "Agent marked Needs you", "Agent marked Urgent", "Agent asks for a reply", "Over the hourly limit"]);
  });

  it("a notification's settings link opens 高级规则 at its row", () => {
    expect(notifySettingsPlace("ownerNotify.attention")).toEqual({ sub: "advanced", anchor: "event-ownerNotify.attention" });
  });
});

// @vitest-environment jsdom
// 进展's long lists (owner 2026-12-21: 「每区最多 5 条 +『全部 ›』」, lib/statusListLimit): under the agent page's limit a
// bundled list shows its first rows and 「还有 N 条 · 全部 ›」 (opening the section's sub-page); without it (the sub-page,
// the capsule, its own Shelf panel) the whole list as before.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { AlarmView } from "../src/shared/alarms";

vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (k: string, vars?: Record<string, unknown>) => (vars && Object.keys(vars).length ? `${k}(${Object.entries(vars).map(([a, b]) => `${a}=${b}`).join(",")})` : k), locale: "en" }) }));
vi.mock("../src/renderer/src/lib/viewHost", async (original) => ({ ...(await original<object>()), useViewRows: () => [] }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { daemonFor: () => ({}), ui: { notice: () => {} } } }));

const { agentAlarms } = await import("../src/renderer/src/modules/alarms/model");
const { AlarmsBody } = await import("../src/renderer/src/modules/alarms/AlarmsStatus");
const { StatusListLimitContext, limitRows } = await import("../src/renderer/src/lib/statusListLimit");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.now();
const alarm = (i: number): AlarmView => ({
  id: `alarm-${i}`, alarmId: `a${i}`, ownerKind: "agent", ownerCutexSessionId: "eva", ownerName: "Eva", targetCutexSessionId: "eva", targetName: "Eva",
  at: new Date(NOW + (i + 1) * 60_000).toISOString(), delaySeconds: null, state: "scheduled", attempts: 0, lastAttemptAt: null, lastError: null,
  messagePreview: `check ${i}`, messageChars: 7, messageTruncated: false,
});

let root: Root | undefined;
let box: HTMLDivElement;
afterEach(() => { if (root) act(() => root!.unmount()); root = undefined; box?.remove(); });
const render = (node: ReturnType<typeof h>) => {
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
  act(() => root!.render(node));
  return box;
};
const body = () => h(AlarmsBody, { sessionId: "eva", data: { ...agentAlarms(Array.from({ length: 7 }, (_, i) => alarm(i)), NOW), hostId: "local", error: null } });

it("闹钟 on 进展: five scheduled alarms, then 「还有 2 条 · 全部 ›」 that opens the sub-page", () => {
  const openAll = vi.fn();
  const out = render(h(StatusListLimitContext.Provider, { value: { limit: 5, openAll } }, body()));
  expect(out.querySelectorAll("li")).toHaveLength(5);
  const more = out.querySelector("[data-status-more]") as HTMLButtonElement;
  expect(more.textContent).toBe("conversation.agentView.more(n=2)");
  act(() => more.click());
  expect(openAll).toHaveBeenCalledTimes(1);
});

it("闹钟 without the limit (sub-page, capsule, its own panel): all of them, no 「全部 ›」", () => {
  const out = render(body());
  expect(out.querySelectorAll("li")).toHaveLength(7);
  expect(out.querySelector("[data-status-more]")).toBeNull();
});

it("limitRows shares one limit across groups (委托: mine, then to me)", () => {
  const limit = { limit: 5, openAll: () => {} };
  const mine = limitRows([1, 2, 3], limit);
  const toMe = limitRows([4, 5, 6, 7], limit, mine.shown.length);
  expect([mine.shown, mine.hidden, toMe.shown, toMe.hidden]).toEqual([[1, 2, 3], 0, [4, 5], 2]);
  expect(limitRows([1, 2], null)).toEqual({ shown: [1, 2], hidden: 0 });
});

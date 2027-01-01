// @vitest-environment jsdom
// 长列表 B (docs/ui/long-list.md): the 「新设备以主人身份连接」 banners — this host's newest connection first, the other
// hosts by name (「host 2」 before 「host 10」) — not the order the hosts' replies happened to give.
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ others: [] as object[], elsewhere: [] as string[] }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }) }));
vi.mock("../src/renderer/src/lib/ownerDevices", () => ({
  useOwnerNewDevices: () => ({ available: true, others: fx.others, canAck: false, canRevoke: false }),
  useHostsWithNewOwnerDevices: () => fx.elsewhere,
  useOwnerLocalActions: () => ({}),
}));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostScope: () => ({ host: (id: string) => ({ view: { label: { h10: "host 10", h2: "host 2", ha: "Alpha", here: "Here" }[id] ?? id } }) }) }));
vi.mock("../src/renderer/src/lib/settingsHost", () => ({ setSettingsHost: vi.fn() }));
vi.mock("../src/renderer/src/lib/time", () => ({ useClock: () => Date.now(), formatWhen: () => "" }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Banner: ({ children }: { children: ReactNode }) => h("div", { "data-banner": "" }, children),
  SettingsGroup: ({ children }: { children: ReactNode }) => children,
  ArmedRemove: () => null, Button: () => null, ErrorNote: () => null, Segmented: () => null, SettingRow: () => null,
}));
const { OwnerDevicesBanner } = await import("../src/renderer/src/components/settings/OwnerDevices");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let unmount = () => {};
afterEach(() => { unmount(); document.body.innerHTML = ""; });

it("this host's newest connection first, then the other hosts by name", () => {
  const device = (tokenId: string, at: string) => ({ tokenId, deviceName: tokenId, at, scope: "full" });
  fx.others = [device("older", "2026-12-01T00:00:00Z"), device("newest", "2026-12-18T00:00:00Z"), device("middle", "2026-12-10T00:00:00Z")];
  fx.elsewhere = ["h10", "here", "h2", "ha"];
  const box = document.createElement("div"); document.body.append(box);
  const root = createRoot(box);
  act(() => root.render(h(OwnerDevicesBanner, { hostId: "here" })));
  unmount = () => act(() => root.unmount());
  const banners = () => [...box.querySelectorAll("[data-banner]")].map((el) => el.textContent!.replace(/^ownerDev\.banner/, "").split(" · ")[0]);
  // Over three (list inventory 24, owner 2026-12-19): the first three, then 「另有 3 条」 shows the rest in the same order.
  expect(banners()).toEqual(["newest", "middle", "older"]);
  const more = box.querySelector<HTMLButtonElement>("[data-owner-devices-more]")!;
  expect(more.textContent).toBe('ownerDev.moreN{"n":3}');
  act(() => more.click());
  expect(banners()).toEqual([
    "newest", "middle", "older",
    'ownerDev.elsewhere{"host":"Alpha"}', 'ownerDev.elsewhere{"host":"host 2"}', 'ownerDev.elsewhere{"host":"host 10"}',
  ]);
  expect(more.textContent).toBe("list.fold");
});

it("three banners or fewer: all of them, no 「另有」", () => {
  const device = (tokenId: string, at: string) => ({ tokenId, deviceName: tokenId, at, scope: "full" });
  fx.others = [device("a", "2026-12-01T00:00:00Z")];
  fx.elsewhere = ["h2", "ha"];
  const box = document.createElement("div"); document.body.append(box);
  const root = createRoot(box);
  act(() => root.render(h(OwnerDevicesBanner, { hostId: "here" })));
  unmount = () => act(() => root.unmount());
  expect(box.querySelectorAll("[data-banner]")).toHaveLength(3);
  expect(box.querySelector("[data-owner-devices-more]")).toBeNull();
});

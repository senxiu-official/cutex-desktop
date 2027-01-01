// @vitest-environment jsdom
// Settings → 主机 → 全部主机 (the sub-page; the card shows the first 5) as a long list (review f879961f6, after the reviewer's reviewHostsListB repro): every connected host's
// owner is read by the list, so 「属于 Orchid」 on the 51st host is found before its row ever showed; the filter matches the
// row's own words (「属于 …」 only for another person's host, never this desktop's own name); while owners are still read
// under a query it says so; a list emptied under a query shows its empty state only.
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

type Look = { id: string; kind: string; connected: boolean; view: Record<string, unknown>; indicator: { status: string } };
const fx = vi.hoisted(() => ({ calls: [] as string[], all: [] as Look[], state: { hosts: { hosts: [] as unknown[] } }, hold: null as Promise<void> | null }));
vi.mock("../src/renderer/src/store", () => ({ useApp: (select: (s: unknown) => unknown) => select(fx.state) }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({
  useHostLook: (id: string) => fx.all.find((l) => l.id === id), useHostScope: () => ({ hosts: fx.all }),
  useHostData: () => ({ daemon: { kind: "connected" }, features: new Set(), featuresKnown: true }),
}));
vi.mock("../src/renderer/src/lib/personIdentity", () => ({ usePersonIdentity: () => ({ fingerprint: "me-fp" }), personPublicKeyNow: () => null }));
vi.mock("../src/renderer/src/lib/hostAccess", () => ({ useHostAccess: () => null, lastAccessOf: () => null, useNonOwnerHosts: () => ({}) }));
vi.mock("../src/renderer/src/lib/myAccess", () => ({ myAccessRow: () => ({ role: "owner" }) }));
vi.mock("../src/renderer/src/bridge", () => ({
  api: {}, bridge: {},
  apiFor: (id: string) => ({
    hostOwner: async () => {
      fx.calls.push(id);
      if (fx.hold) await fx.hold;
      return { displayName: id === "h51" ? "Orchid" : id === "h1" ? "Dahlia" : "Mia", fingerprint: id === "h1" ? "me-fp" : "other-fp", confirmed: true, source: "firstRootClaim" };
    },
  }),
}));
vi.mock("../src/renderer/src/i18n", () => ({
  useI18n: () => ({ locale: "en", t: (key: string, args?: Record<string, string>) => (key === "host.own.belongsTo" ? `属于 ${args!.owner}` : key === "host.own.how.ssh" ? `SSH：${args!.target}` : key) }),
}));
vi.mock("../src/renderer/src/lib/prefs", () => ({ useUiPrefs: () => ({}) }));
vi.mock("../src/renderer/src/lib/ownerContext", () => ({ useOwnerWindow: () => window, useOwnerDocument: () => document }));
vi.mock("../src/renderer/src/lib/settingsNav", () => ({ settingsAnchorId: (x: string) => x }));
vi.mock("../src/renderer/src/components/settings/HostGroupsSection", () => ({ HostGroupsSection: () => null }));
vi.mock("../src/renderer/src/components/HostMark", () => ({ HostDot: () => null, HostPlatformIcon: () => null }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  SettingsGroup: ({ children }: { children: ReactNode }) => children, EmptyState: ({ children }: { children: ReactNode }) => h("p", null, children),
  Section: ({ children }: { children: ReactNode }) => children, Card: ({ children }: { children: ReactNode }) => h("div", null, children), SubPageRow: () => null, Select: () => null, AddButton: () => null, Toggle: () => null, SettingRow: () => null, Segmented: () => null, Button: () => null,
  TextInput: ({ value, onChange }: { value: string; onChange(v: string): void }) => h("input", { value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }),
}));
vi.mock("@cutex-desktop/ui-icons", () => ({ Icon: () => null }));
vi.mock("../src/renderer/src/components/Tag", () => ({ Tag: ({ children }: { children: ReactNode }) => h("span", null, children) }));
const { HostsPage, HostsSubPage, HostGroupTags } = await import("../src/renderer/src/components/settings/ConnectionSettings");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function hosts(n: number, epoch = "e1") {
  fx.all = Array.from({ length: n }, (_, i) => {
    const id = `h${i + 1}`;
    return { id, kind: "ssh", connected: true, view: { id, kind: "ssh", label: `Node ${i + 1}`, conn: { epoch, daemon: { kind: "connected" } }, target: `alice@server${i + 1}.lan`, paired: true }, indicator: { status: "online" } };
  });
  fx.state.hosts = { hosts: fx.all.map((l) => l.view) };
}
const flush = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });

it("finds a host past the first 50 by 「属于 …」, says owners are still read, and shows one empty state", async () => {
  hosts(52);
  let release!: () => void;
  fx.hold = new Promise((r) => { release = r; });
  const box = document.createElement("div"); document.body.append(box);
  const root = createRoot(box);
  const render = () => act(async () => root.render(h(HostsSubPage)));
  await render();
  const search = (v: string) => act(async () => {
    const input = box.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, v);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const rows = () => [...box.querySelectorAll<HTMLElement>("[data-host-row]")].map((el) => el.dataset.hostRow);
  // Every connected host's owner is asked for, not only the 50 rows on screen.
  expect(new Set(fx.calls).size).toBe(52);
  await search("Orchid");
  expect(rows()).toEqual([]);
  expect(box.querySelector("[data-list-filter-none]")?.getAttribute("data-list-filter-none")).toBe("resolving");
  release(); fx.hold = null;
  await flush();
  expect(rows()).toEqual(["h51"]);
  await search("属于 Orchid");
  expect(rows()).toEqual(["h51"]);
  // This desktop's own host does not say 「属于 Dahlia」, so its owner's name finds nothing.
  await search("Dahlia");
  expect(rows()).toEqual([]);
  expect(box.textContent).toContain("settings.filterNone");
  hosts(0);
  await render();
  expect(box.querySelector("[data-settings-list-filter] input")).not.toBeNull();
  expect(box.textContent).toContain("firstRun.noHost.title");
  expect(box.querySelector("[data-list-filter-none]")).toBeNull();
  act(() => root.unmount());
});

it("the card shows the first 5 hosts and 全部 (M)", async () => {
  hosts(7); fx.hold = null;
  const box = document.createElement("div"); document.body.append(box);
  const root = createRoot(box);
  await act(async () => root.render(h(HostsPage)));
  await flush();
  expect(box.querySelectorAll("[data-host-row]").length).toBe(5);
  expect(box.querySelector("[data-list-preview]")?.getAttribute("data-list-preview")).toBe("7");
  act(() => root.unmount());
  box.remove();
});

// Long lists batch 2 (review 2026-12-19): a host in many groups shows five group tags, then 「+N」; the row wraps instead of
// running under its buttons.
it("a host in eight groups: five group tags and 「+3」, which shows all eight", async () => {
  hosts(1);
  (fx.state.hosts as { groups?: unknown }).groups = Array.from({ length: 8 }, (_, i) => ({ id: `g${i}`, name: `grp-${i}`, hosts: ["h1"] }));
  const box = document.createElement("div"); document.body.append(box);
  const root = createRoot(box);
  await act(async () => root.render(h(HostGroupTags, { hostId: "h1" })));
  await flush();
  const tags = () => (box.textContent!.match(/grp-\d/g) ?? []).length;
  expect(tags()).toBe(5);
  const more = box.querySelector<HTMLButtonElement>("[data-host-groups-more]")!;
  expect(more).not.toBeNull();
  await act(async () => more.click());
  expect(tags()).toBe(8);
  act(() => root.unmount()); box.remove();
});

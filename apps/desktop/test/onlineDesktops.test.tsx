// @vitest-environment jsdom
import { act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ close: vi.fn(), toast: vi.fn(), rows: [] as object[], host: "h1", readable: true }));
vi.mock("../src/renderer/src/lib/listPages", async (importOriginal) => ({ ...(await importOriginal<object>()), readableInList: () => fx.readable }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, args?: object) => key + (args ? JSON.stringify(args) : "") }) }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: async () => true }));
vi.mock("../src/renderer/src/lib/shelves", () => ({ showShelfToast: fx.toast }));
vi.mock("../src/renderer/src/lib/hostAccess", () => ({ useHostAccess: () => ({ isOwner: false, userId: "owner", scope: "full" }) }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({ useTargetFeatures: () => new Set(), useTargetHostId: () => fx.host }));
vi.mock("../src/renderer/src/lib/remoteClose", () => ({ ONLINE_DESKTOPS_ANCHOR: "online-desktops", useOnlineClients: () => ({ available: true, read: true, rows: fx.rows, close: fx.close }) }));
vi.mock("../src/renderer/src/lib/time", () => ({ useClock: () => Date.now(), formatWhen: () => "just now", formatAbsolute: (seconds: number) => new Date(seconds * 1000).toISOString() }));
vi.mock("../src/renderer/src/bridge", () => ({ apiFor: () => ({ users: async () => null }) }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Section: ({ title, children }: { title: ReactNode; children: ReactNode }) => h("section", null, h("h3", null, title), children),
  SettingsGroup: ({ children }: { children: ReactNode }) => h("div", null, children),
  Notice: ({ children }: { children: ReactNode }) => h("p", null, children),
  ListRow: ({ title, detail, actions }: { title: ReactNode; detail: ReactNode; actions: ReactNode }) => h("div", null, title, detail, actions),
  Button: ({ children, onClick, disabled }: { children: ReactNode; onClick(): void; disabled: boolean }) => h("button", { disabled, onClick }, children),
  ErrorNote: ({ children }: { children: ReactNode }) => h("p", { role: "alert" }, children),
  Loading: () => null, EmptyState: ({ children }: { children: ReactNode }) => h("p", null, children),
  TextInput: ({ value, onChange, label }: { value: string; onChange(v: string): void; label: string }) => h("input", { "aria-label": label, value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }),
  SubPageRow: ({ title, summary, onOpen }: { title: ReactNode; summary: ReactNode; onOpen(): void }) => h("button", { "data-settings-subpage": "", onClick: onOpen }, title, summary),
  Card: ({ children }: { children: ReactNode }) => h("div", null, children),
  Segmented: () => null,
}));
import { OnlineDesktopsSection } from "../src/renderer/src/components/settings/OnlineDesktops";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, div: HTMLDivElement;
const row = (id: string, started: string) => ({ instanceId: id, connectedSince: started, lastSeen: new Date().toISOString(), deviceName: "remote", appName: "cutex-desktop", appVersion: "0.1.0", platform: "linux", state: "online", allowRemoteClose: true, self: false, userId: "owner", gate: "ok" });
beforeEach(() => {
  fx.host = "h1"; fx.readable = true;
  fx.rows = [row("12345678-first", "2026-10-25T01:00:00Z"), row("abcdefgh-second", "2026-10-25T02:00:00Z")];
  fx.close.mockReset(); fx.toast.mockReset();
  div = document.createElement("div"); document.body.append(div); root = createRoot(div);
  act(() => root.render(h(OnlineDesktopsSection)));
});
afterEach(() => { act(() => root.unmount()); div.remove(); });
const click = async () => act(async () => div.querySelector<HTMLButtonElement>("button")!.click());
it("distinguishes same-host launches by connection time and instance ID", () => {
  expect(div.querySelectorAll('[data-testid="online-desktop"]')).toHaveLength(2);
  expect(div.textContent).toContain('remoteClose.instance{"id":"12345678"}');
  expect(div.textContent).toContain('remoteClose.instance{"id":"abcdefgh"}');
  expect(div.textContent).toContain("2026-10-25T01:00:00.000Z");
  expect(div.textContent).toContain("2026-10-25T02:00:00.000Z");
  expect(div.textContent).toContain("remoteClose.instancesHint");
});
it("a computer running once does not spell out its launch", () => {
  fx.rows = [row("12345678-first", "2026-10-25T01:00:00Z")];
  act(() => root.render(h(OnlineDesktopsSection, { key: "one" })));
  expect(div.textContent).not.toContain("remoteClose.instance");
});
it("announces the confirmed target by name", async () => {
  fx.close.mockResolvedValue({ ok: true, value: { instanceId: "12345678-first", state: "closing", outcome: "started" } });
  await click();
  expect(fx.close).toHaveBeenCalledWith("12345678-first");
  expect(fx.toast).toHaveBeenCalledWith('remoteClose.closeStarted{"device":"remote"}');
});
it.each([["exited", "remoteClose.closed"], ["gone", "remoteClose.closeGone"]])("says what confirmed the close: %s", async (outcome, key) => {
  fx.close.mockResolvedValue({ ok: true, value: { instanceId: "12345678-first", state: "closing", outcome } });
  await click();
  expect(fx.toast).toHaveBeenCalledWith(`${key}{"device":"remote"}`);
});
it.each(["remote_close_timeout", "remote_close_cancelled", "remote_close_disconnected"])("restores the close button and explains %s", async code => {
  fx.close.mockResolvedValue({ ok: false, error: { code, message: code } });
  await click();
  expect(div.querySelector('[role="alert"]')!.textContent).toBe(`remoteClose.refusal.${code}`);
  expect(div.querySelector<HTMLButtonElement>("button")!.disabled).toBe(false);
  // The row (or the list's note) says it; no toast over the pager as well (review 1803b20c1 P3).
  expect(fx.toast).not.toHaveBeenCalled();
});
it("does not attach an old host's failure to the new host's settings", async () => {
  let done!: (value: unknown) => void;
  fx.close.mockReturnValue(new Promise(resolve => { done = resolve; }));
  await click();
  fx.host = "h2";
  act(() => root.render(h(OnlineDesktopsSection)));
  await act(async () => done({ ok: false, error: { code: "remote_close_timeout", message: "timeout" } }));
  expect(div.querySelector('[role="alert"]')).toBeNull();
  expect(div.querySelector<HTMLButtonElement>("button")!.disabled).toBe(false);
});
it("an unknown refusal keeps the host's code beside its message (bugs §16)", async () => {
  fx.close.mockResolvedValue({ ok: false, error: { code: "close_weird", message: "boom" } });
  await click();
  const alert = div.querySelector('[role="alert"]')!.textContent!;
  expect(alert).toContain("remoteClose.refusal.other");
  expect(alert).toContain("boom");
  expect(alert).toContain("close_weird");
});

// 长列表 B (docs/ui/long-list.md): this computer first, the others by name (「pc 2」 before 「pc 10」), the order said, a
// filter that matches what a row shows. Long lists batch 1: five on the host page and 「全部（M）›」; all of them, the filter
// and the pager on its sub-page.
it("the card: this computer first and four more, by name, with 全部（M）", () => {
  const named = (id: string, deviceName: string, self = false) => ({ ...row(id, "2026-10-25T01:00:00Z"), deviceName, self });
  fx.rows = [named("i-10", "pc 10"), named("i-2", "pc 2"), named("i-b", "Beta"), named("i-self", "zeta", true), ...[3, 4, 5, 6, 7, 8].map((n) => named(`i-x${n}`, `node ${n}`))];
  act(() => root.render(h(OnlineDesktopsSection)));
  const names = () => [...div.querySelectorAll<HTMLElement>('[data-testid="online-desktop"]')].map((el) => el.dataset.instance);
  expect(names()).toEqual(["i-self", "i-b", "i-x3", "i-x4", "i-x5"]);
  expect(div.querySelector("[data-list-basis]")!.textContent).toBe("list.order.thisComputerFirst");
  expect(div.querySelector("[data-settings-subpage]")!.textContent).toContain("list.all");
  expect(div.querySelector("[data-settings-list-filter]")).toBeNull();
});

it("the sub-page: this computer first, the others by name, with the order said and a filter on the names", () => {
  const named = (id: string, deviceName: string, self = false) => ({ ...row(id, "2026-10-25T01:00:00Z"), deviceName, self });
  fx.rows = [named("i-10", "pc 10"), named("i-2", "pc 2"), named("i-b", "Beta"), named("i-self", "zeta", true), ...[3, 4, 5, 6, 7, 8].map((n) => named(`i-x${n}`, `node ${n}`))];
  act(() => root.render(h(OnlineDesktopsSection, { all: true })));
  const names = () => [...div.querySelectorAll<HTMLElement>('[data-testid="online-desktop"]')].map((el) => el.dataset.instance);
  expect(names()).toEqual(["i-self", "i-b", "i-x3", "i-x4", "i-x5", "i-x6", "i-x7", "i-x8", "i-2", "i-10"]);
  expect(div.querySelector("[data-list-order]")!.textContent).toBe("list.order.thisComputerFirst");
  const input = div.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!;
  const type = (value: string) => act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
  type("pc");
  expect(names()).toEqual(["i-2", "i-10"]);
  type("remoteClose.thisComputer");
  expect(names()).toEqual(["i-self"]);
  type("nothing-like-this");
  expect(names()).toEqual([]);
  expect(div.querySelector("[data-list-subpage]")!.textContent).toContain("settings.filterNone");
});

// Review e4eedff49 P2: a refused 关闭 belongs to its desktop's row — under it while it can be read, and in the card's bar
// (which stays at the top of the scroller) with the desktop's name when it cannot; another host starts clean.
it("a refused 关闭 is said under its row, and in the card's bar with the name when that line cannot be read", async () => {
  fx.close.mockResolvedValue({ ok: false, error: { code: "remote_close_timeout", message: "remote_close_timeout" } });
  await click();
  expect(div.querySelector('[data-online-desktop-row="12345678-first"] [data-desktop-close-failed="12345678-first"]')?.textContent).toBe("remoteClose.refusal.remote_close_timeout");
  expect(div.querySelector("[data-failed-away]")).toBeNull();
  fx.readable = false;
  fx.close.mockResolvedValue({ ok: false, error: { code: "remote_close_cancelled", message: "remote_close_cancelled" } });
  await click();
  const away = div.querySelector('[data-failed-away] [data-desktop-failed-away="12345678-first"]');
  expect(away?.textContent).toContain("remote");
  expect(away?.textContent).toContain("remoteClose.refusal.remote_close_cancelled");
  fx.host = "h2";
  act(() => root.render(h(OnlineDesktopsSection)));
  expect(div.querySelector("[data-desktop-close-failed], [data-desktop-failed-away]")).toBeNull();
});

// Review adabe3fc2 P3: folded, a failure note keeps about 20 characters of the reason beside a long desktop name; the
// English reasons led with "That desktop does no…", so the folded line never said why. Each English reason now leads
// with what happened.
it("English remote-close reasons lead with what happened (the folded note keeps it)", async () => {
  const { en } = await import("../src/renderer/src/i18n/en");
  const { enAU } = await import("../src/renderer/src/i18n/en-AU");
  const lead: Record<string, RegExp> = {
    remote_close_disabled: /^Remote close is (turned )?off/,
    remote_close_cancelled: /^Close cancelled/,
    remote_close_disconnected: /^Connection reset/,
    client_not_found: /^Desktop (not found|offline)/,
  };
  for (const dict of [en, enAU] as Record<string, string>[]) {
    for (const [code, start] of Object.entries(lead)) {
      const text = dict[`remoteClose.refusal.${code}`]!;
      expect(text, code).toMatch(start);
      expect(text.slice(0, 20), code).not.toMatch(/^(That|The) /);
    }
  }
});

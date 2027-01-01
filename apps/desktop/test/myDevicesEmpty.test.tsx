// @vitest-environment jsdom
// bugs §21: "no devices" only when every owned host was read; a host that was not read is named instead.
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const fx = vi.hoisted(() => ({ hosts: [] as { id: string; label: string; indicator: { status: string }; view: { tokenId?: string } }[], users: {} as Record<string, () => Promise<unknown>>, revoke: {} as Record<string, () => Promise<unknown>> }));
vi.mock("../src/renderer/src/i18n", async () => {
  const { zhCN } = await import("../src/renderer/src/modules/shell/i18n");
  return { useI18n: () => ({ t: (key: string, vars: Record<string, unknown> = {}) => String((zhCN as Record<string, string>)[key] ?? key).replace(/\{(\w+)\}/g, (_, n) => String(vars[n] ?? "")) }) };
});
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostScope: () => ({ hosts: fx.hosts }) }));
vi.mock("../src/renderer/src/lib/hostAccess", () => ({ useNonOwnerHosts: () => ({}) }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({ useFocusHostId: () => null, daemonApiOf: (id: string) => ({ users: fx.users[id], revokeClientToken: fx.revoke[id] }) }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: vi.fn(async () => true) }));
vi.mock("../src/renderer/src/lib/deviceNames", () => ({ clientTokenName: (token: { name?: string }) => token.name ?? "device" }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Card: ({ children }: { children: ReactNode }) => h("div", null, children), SubPageRow: ({ title, summary, onOpen }: { title: ReactNode; summary?: ReactNode; onOpen(): void }) => h("button", { type: "button", "data-settings-subpage": "", onClick: onOpen }, title, summary), Segmented: () => null, TextInput: ({ value, onChange }: { value: string; onChange(v: string): void }) => h("input", { value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }),
  Section: ({ children }: { children: React.ReactNode }) => h("section", null, children),
  EmptyState: ({ children }: { children: React.ReactNode }) => h("p", { "data-testid": "empty" }, children),
  Loading: () => h("p", null, "loading"),
  SettingsGroup: ({ children }: { children: React.ReactNode }) => children,
  ListRow: ({ title, actions, below }: { title: React.ReactNode; actions?: React.ReactNode; below?: React.ReactNode }) => h("div", { "data-device-row": "" }, title, actions, below),
  Button: (props: object) => h("button", props),
}));
const { MyDevicesSection } = await import("../src/renderer/src/components/settings/MyDevices");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const host = (id: string, status = "online") => ({ id, label: `Host ${id}`, indicator: { status }, view: {} });
const ownerOnly = async () => ({ users: [{ id: "u1", isOwner: true }], tokens: [] });
let unmount = () => {};
beforeEach(() => { fx.hosts = []; fx.users = {}; fx.revoke = {}; });
afterEach(() => { unmount(); document.body.innerHTML = ""; });
async function mount(all = false) {
  const node = document.createElement("div"); document.body.append(node); const root = createRoot(node);
  await act(async () => { root.render(h(MyDevicesSection, { all })); });
  await act(async () => { await Promise.resolve(); });
  unmount = () => act(() => root.unmount());
  return node;
}
describe("my devices empty state", () => {
  it("shows the empty state when every host was read and none lists a device", async () => {
    fx.hosts = [host("a"), host("b")]; fx.users = { a: ownerOnly, b: ownerOnly };
    const node = await mount();
    expect(node.querySelector("[data-testid=empty]")?.textContent).toBe("未列出设备");
    expect(node.querySelector("[data-testid=my-devices-not-read]")).toBeNull();
  });
  it("names the hosts that were not read instead of claiming there are no devices", async () => {
    fx.hosts = [host("a"), host("b"), host("c", "offline")]; fx.users = { a: ownerOnly, b: async () => { throw new Error("refused"); } };
    const node = await mount();
    expect(node.querySelector("[data-testid=empty]")).toBeNull();
    const note = node.querySelector("[data-testid=my-devices-not-read]")?.textContent ?? "";
    expect(note).toContain("Host c"); expect(note).toContain("Host b"); expect(note).not.toContain("Host a");
  });
});

// 长列表 batch 1: the card shows this computer and the next 4 by name with 「全部（M）›」; 全部 is the sub-page with a filter.
describe("my devices, long", () => {
  const tokens = async () => ({ users: [{ id: "u1", isOwner: true }], tokens: Array.from({ length: 7 }, (_, i) => ({ tokenId: `t${i}`, name: `Phone ${i}`, platform: `p${i}`, userId: "u1" })) });
  it("the card: 5 rows and 全部 (7)", async () => {
    fx.hosts = [{ ...host("a"), view: { tokenId: "t6" } }]; fx.users = { a: tokens };
    const node = await mount();
    expect(node.querySelector("[data-list-preview]")?.getAttribute("data-list-preview")).toBe("7");
    expect(node.querySelector("[data-list-preview]")?.getAttribute("data-list-preview-shown")).toBe("5");
    // This computer first.
    const text = node.querySelector("[data-list-preview]")!.textContent!;
    expect(text.indexOf("Phone 6")).toBeGreaterThan(-1);
    expect(text.indexOf("Phone 6")).toBeLessThan(text.indexOf("Phone 0"));
    expect(text).not.toContain("Phone 4");
    expect(node.querySelector("[data-settings-subpage]")).not.toBeNull();
  });
  it("the sub-page: every row and a filter", async () => {
    fx.hosts = [host("a")]; fx.users = { a: tokens };
    const node = await mount(true);
    const input = node.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!;
    expect(node.textContent).toContain("Phone 0"); expect(node.textContent).toContain("Phone 6");
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Phone 3"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(node.textContent).toContain("Phone 3"); expect(node.textContent).not.toContain("Phone 4");
  });
});

// Review e4eedff49 P2: a revoke that did not go through on every host is said under the device's row, with the hosts.
describe("my devices, a revoke that failed somewhere", () => {
  it("names the device and the hosts under its row", async () => {
    const one = async () => ({ users: [{ id: "u1", isOwner: true }], tokens: [{ tokenId: "t1", name: "Phone 1", platform: "p", userId: "u1" }] });
    fx.hosts = [host("a"), host("b")]; fx.users = { a: one, b: one };
    fx.revoke = { a: async () => ({}), b: async () => { throw new Error("refused"); } };
    const node = await mount();
    const button = [...node.querySelectorAll<HTMLButtonElement>("[data-device-row] button")][0]!;
    await act(async () => button.click());
    await act(async () => { await Promise.resolve(); });
    const line = node.querySelector("[data-device-row] [data-device-revoke-failed]");
    expect(line?.textContent).toContain("Host b");
    expect(line?.textContent).not.toContain("Host a");
  });
});

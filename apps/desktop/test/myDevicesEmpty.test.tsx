// @vitest-environment jsdom
// bugs §21: "no devices" only when every owned host was read; a host that was not read is named instead.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const fx = vi.hoisted(() => ({ hosts: [] as { id: string; label: string; indicator: { status: string }; view: { tokenId?: string } }[], users: {} as Record<string, () => Promise<unknown>> }));
vi.mock("../src/renderer/src/i18n", async () => {
  const { zhCN } = await import("../src/renderer/src/modules/shell/i18n");
  return { useI18n: () => ({ t: (key: string, vars: Record<string, unknown> = {}) => String((zhCN as Record<string, string>)[key] ?? key).replace(/\{(\w+)\}/g, (_, n) => String(vars[n] ?? "")) }) };
});
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostScope: () => ({ hosts: fx.hosts }) }));
vi.mock("../src/renderer/src/lib/hostAccess", () => ({ useNonOwnerHosts: () => ({}) }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({ useFocusHostId: () => null, daemonApiOf: (id: string) => ({ users: fx.users[id] }) }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: vi.fn() }));
vi.mock("../src/renderer/src/lib/deviceNames", () => ({ clientTokenName: (token: { name?: string }) => token.name ?? "device" }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Section: ({ children }: { children: React.ReactNode }) => h("section", null, children),
  EmptyState: ({ children }: { children: React.ReactNode }) => h("p", { "data-testid": "empty" }, children),
  Loading: () => h("p", null, "loading"),
  SettingsGroup: ({ children }: { children: React.ReactNode }) => children,
  ListRow: ({ title }: { title: React.ReactNode }) => h("div", null, title),
  Button: (props: object) => h("button", props),
}));
const { MyDevicesSection } = await import("../src/renderer/src/components/settings/MyDevices");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const host = (id: string, status = "online") => ({ id, label: `Host ${id}`, indicator: { status }, view: {} });
const ownerOnly = async () => ({ users: [{ id: "u1", isOwner: true }], tokens: [] });
let unmount = () => {};
beforeEach(() => { fx.hosts = []; fx.users = {}; });
afterEach(() => { unmount(); document.body.innerHTML = ""; });
async function mount() {
  const node = document.createElement("div"); document.body.append(node); const root = createRoot(node);
  await act(async () => { root.render(h(MyDevicesSection)); });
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

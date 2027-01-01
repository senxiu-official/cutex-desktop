// @vitest-environment jsdom
// Long lists, batch 2 (owner 2026-12-19, docs/ui/long-list.md; list inventory section 2, items 12–13): 跨主机设置's
// paired hosts are by name and, past FILTER_FROM, filtered and paged; 已配对主机所属用户 shows five and 「全部（M）›」,
// which lists them all in place.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerView } from "../src/shared/peers";
import type { UsersList } from "../src/shared/users";

const fx = vi.hoisted(() => {
  const state = { peers: [] as unknown[], api: {} as object, features: new Set<string>() };
  // One object across renders: effects that depend on the api would otherwise run on every render.
  state.api = { peers: async () => ({ peers: state.peers }), peersSettings: async () => null, users: async () => null };
  return state;
});
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ locale: "en", t: (key: string, p?: object) => (p ? `${key} ${JSON.stringify(p)}` : key) }) }));
vi.mock("../src/renderer/src/lib/targetHost", async (original) => ({
  ...(await original<object>()),
  useTargetApi: () => fx.api,
  useTargetFeatures: () => fx.features,
  useTargetHostId: () => "local",
}));
vi.mock("../src/renderer/src/lib/useHostScope", async (original) => ({
  ...(await original<object>()),
  useHostData: () => ({ daemon: { kind: "connected", baseUrl: "http://127.0.0.1:1", hostId: "local" } }),
}));
vi.mock("../src/renderer/src/modules/peers/hooks", async (original) => ({
  ...(await original<object>()),
  usePeers: () => ({ list: fx.peers, unsupported: false, error: null, load: async () => {}, put: () => {} }),
  usePeersSettings: () => ({ value: null, setValue: () => {}, error: null, setError: () => {} }),
  usePeerWrite: () => async () => null,
  usePeerWrites: () => ({ readOnly: false }),
}));

const { PeersPage } = await import("../src/renderer/src/modules/peers/PeersPage");
const { PeersSection } = await import("../src/renderer/src/modules/users/PeersSection");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let box: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;
const flush = () => act(async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0)); });
async function mount(node: React.ReactNode) {
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
  act(() => root!.render(node));
  await flush();
}
const labels = () => [...new Set(box!.textContent!.match(/lab-peer-\d+/g) ?? [])];
const type = (value: string) => {
  const input = box!.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const pad = (i: number) => String(i).padStart(2, "0");
beforeEach(() => { localStorage.clear(); });
afterEach(() => {
  act(() => root?.unmount());
  box?.remove();
  box = root = null;
});

describe("跨主机设置 › 已配对的主机", () => {
  const peer = (i: number) => ({ id: `ci-${i}`, label: `lab-peer-${i}`, hostId: `LAB-${i}`, platform: "linux", enabled: true, state: "online", urls: [], lastSeenAt: null, policy: { inbound: {}, outbound: {} } }) as unknown as PeerView;

  it("a few: every host by name, no filter", async () => {
    fx.peers = [3, 1, 2].map(peer);
    await mount(h(PeersPage));
    expect(labels()).toEqual(["lab-peer-1", "lab-peer-2", "lab-peer-3"]);
    expect(box!.querySelector("[data-settings-list-filter]")).toBeNull();
  });

  it("25: by name (numbers by value), 20 a page, the filter narrows", async () => {
    fx.peers = Array.from({ length: 25 }, (_, i) => peer(25 - i));
    await mount(h(PeersPage));
    expect(labels()).toHaveLength(20);
    expect(labels().slice(0, 3)).toEqual(["lab-peer-1", "lab-peer-2", "lab-peer-3"]);
    expect(box!.querySelector("[data-list-pager-range]")).not.toBeNull();
    type("lab-peer-17");
    expect(labels()).toEqual(["lab-peer-17"]);
  });
});

describe("已配对主机所属用户", () => {
  const AT = "2026-12-01T00:00:00Z";
  const list = (n: number): UsersList => ({
    revision: 1, tokens: [], settings: { ownerRequiresApproval: true },
    users: [{ id: "owner", name: "Owner", color: null, builtin: true, isOwner: true, grant: null, createdAt: AT, updatedAt: AT }],
    peers: Array.from({ length: n }, (_, i) => ({ peerId: `ci-${i}`, label: `lab-peer-${pad(n - i)}`, hostId: `LAB-${i}`, status: "online", userId: "owner" })),
  }) as unknown as UsersList;

  it("five by name and 「全部（12）」; 全部 lists all twelve in place with a filter; 返回 goes back", async () => {
    await mount(h(PeersSection, { list: list(12), write: async () => null, userId: null, onAll: () => {} }));
    expect(labels()).toEqual(["lab-peer-01", "lab-peer-02", "lab-peer-03", "lab-peer-04", "lab-peer-05"]);
    const all = box!.querySelector<HTMLElement>("[data-settings-subpage]")!;
    expect(all.textContent).toContain('list.all {"n":12}');
    act(() => (all.querySelector("button") ?? all).click());
    expect(labels()).toHaveLength(12);
    type("peer-09");
    expect(labels()).toEqual(["lab-peer-09"]);
    const back = [...box!.querySelectorAll("button")].find((b) => b.textContent === "settings.back")!;
    act(() => back.click());
    expect(labels()).toHaveLength(5);
  });

  it("five or fewer: no 「全部」", async () => {
    await mount(h(PeersSection, { list: list(4), write: async () => null, userId: null, onAll: () => {} }));
    expect(labels()).toHaveLength(4);
    expect(box!.querySelector("[data-settings-subpage]")).toBeNull();
  });
});

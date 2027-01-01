// @vitest-environment jsdom
// 个人助理 › 联络 (owner 2026-12-16): a side that reads 已暂停 says why under its row, and where a host link decides, 查看跨机协作
// opens that host's 跨机协作 at the other host (lib/peerLinksNav, the one shared way in); it says on hover why it cannot
// when the host whose links decide is not connected or has no 跨机协作. Both directions always show on every row.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PaCommGrant, PaCommPage } from "../src/shared/paContacts";

const fx = vi.hoisted(() => ({ pages: new Map<string, unknown>(), open: vi.fn(), t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: fx.t, locale: "en" }) }));
vi.mock("../src/renderer/src/modules/personal-assistants/contactsIo", () => ({
  readCommunications: async (hostId: string, assistantId: string) => fx.pages.get(`${hostId}\n${assistantId}`),
  readRecent: async () => [],
  patchCommunications: async () => ({}),
}));
vi.mock("../src/renderer/src/lib/peerLinksNav", () => ({ openPeerLinks: fx.open }));

const { ContactsCard } = await import("../src/renderer/src/modules/personal-assistants/ContactsCard");
const { usePa } = await import("../src/renderer/src/lib/personalAssistantStore");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const COMM = "personal-assistants-communications-v1";
const host = (hostId: string, instanceId: string, features: string[], online = true) =>
  ({ hostId, look: null, label: hostId.toUpperCase(), online, instanceId, supported: true, features: {}, featureSet: new Set(features), projects: [], names: new Map() });
const pa = (id: string, name: string, enabled = true) => ({ id, revision: 1, config: { name, profile: "claude", homeInstanceId: "x", projectIds: [] }, grants: { tier: "observer", operations: [], fullOwner: false }, coordinationProjectId: "c", sessionId: id, enabled });
const out = (from: [string, string], to: [string, string], state: PaCommGrant["state"]): PaCommGrant =>
  ({ id: `${from[1]}->${to[1]}`, direction: "outbound", from: { kind: "assistant", instanceId: from[0], assistantId: from[1] }, to: { kind: "assistant", instanceId: to[0], assistantId: to[1] }, source: "owner", ownerMode: "explicit", operations: ["note", "request"], state, expiresAt: null, lastUsedAt: null });
const page = (items: PaCommGrant[]): PaCommPage => ({ revision: 3, directorReplyPolicy: { ttlDays: 7 }, items, nextCursor: null });

let root: Root;
let node: HTMLDivElement;
beforeEach(() => {
  node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
  fx.open.mockClear();
  usePa.setState({ byHost: { a: { assistants: [pa("x", "Life"), pa("y", "Xiaoai", false)] }, b: { assistants: [pa("z", "Anbao")] } } } as never);
  fx.pages = new Map<string, unknown>([
    ["a\nx", page([out(["ia", "x"], ["ia", "y"], "suspended"), out(["ia", "x"], ["ib", "z"], "suspended")])],
    ["b\nz", page([out(["ib", "z"], ["ia", "x"], "suspended")])],
  ]);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
});
const draw = async (hosts: ReturnType<typeof host>[]) => {
  await act(async () => root.render(h(ContactsCard, { hostId: "a", host: hosts[0] as never, hosts: hosts as never, assistant: pa("x", "Life") as never, readOnly: false })));
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
};
const row = (id: string) => node.querySelector<HTMLElement>(`[data-pa-contact-peer="${id}"]`)!;

it("each row shows both directions; a suspended side says why; 查看跨机协作 opens the deciding host's links at the other host", async () => {
  await draw([host("a", "ia", [COMM, "peers-v2"]), host("b", "ib", [COMM, "peers-v2"])]);
  for (const id of ["y", "z"]) expect(row(id).querySelectorAll("[data-pa-contact-side]")).toHaveLength(2);
  expect(row("y").querySelector('[data-pa-contact-suspended="targetOff"]')!.textContent).toContain("personal-assistants.contacts.suspendedOff");
  expect(row("y").querySelector("[data-pa-contact-open-links]")).toBeNull();
  const notes = [...row("z").querySelectorAll<HTMLElement>('[data-pa-contact-suspended="unseen"]')];
  expect(notes).toHaveLength(2);
  expect(notes[0]!.textContent).toContain('"home":"A","peer":"B","name":"Anbao"');
  expect(notes[1]!.textContent).toContain('"home":"B","peer":"A","name":"Life"');
  await act(async () => notes[0]!.querySelector<HTMLButtonElement>("[data-pa-contact-open-links]")!.click());
  expect(fx.open).toHaveBeenLastCalledWith("a", "ib");
  await act(async () => notes[1]!.querySelector<HTMLButtonElement>("[data-pa-contact-open-links]")!.click());
  expect(fx.open).toHaveBeenLastCalledWith("b", "ia");
});

it("a deciding host without 跨机协作: the button says why on hover and does not open", async () => {
  await draw([host("a", "ia", [COMM, "peers-v2"]), host("b", "ib", [COMM])]);
  const button = row("z").querySelectorAll<HTMLButtonElement>("[data-pa-contact-open-links]")[1]!;
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(button.getAttribute("data-disabled-reason")).toBe('personal-assistants.contacts.openLinksUnsupported{"home":"B"}');
  await act(async () => button.click());
  expect(fx.open).not.toHaveBeenCalled();
});

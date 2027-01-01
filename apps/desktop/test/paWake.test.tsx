// @vitest-environment jsdom
// 个人助理 › 联络 › 消息唤醒 (owner 2026-12-16; cutex r337 pa-message-wake-v1): the global switch, a 立即叫醒 / 合并 N 分钟 /
// 不叫醒 choice per project, per @-granted member and per Director, each saying where its value comes from (默认 / 项目 /
// 单独设置; inferred: the host has no "clear"), main passing exactly the contract's three changes, and an older host
// hiding it with why.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { paCommPatchBody, type PaCommGrant, type PaCommPage } from "../src/shared/paContacts";
import { memberWakeRows, paWakeSummary, projectWakeRows, wakeChoices, wakeKey, wakeOf, wakeSource } from "../src/renderer/src/modules/personal-assistants/wakeModel";
import { zhCN } from "../src/renderer/src/modules/personal-assistants/i18n";
import { en } from "../src/renderer/src/modules/personal-assistants/i18n.en";

const fx = vi.hoisted(() => ({ pages: new Map<string, unknown>(), patches: [] as unknown[], t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: fx.t, locale: "en" }) }));
vi.mock("../src/renderer/src/modules/personal-assistants/contactsIo", () => ({
  readCommunications: async (hostId: string, assistantId: string) => fx.pages.get(`${hostId}\n${assistantId}`),
  readRecent: async () => [],
  patchCommunications: async (hostId: string, assistantId: string, revision: number, change: unknown) => void fx.patches.push({ hostId, assistantId, revision, change }),
}));

const { ContactsCard } = await import("../src/renderer/src/modules/personal-assistants/ContactsCard");
const { usePa } = await import("../src/renderer/src/lib/personalAssistantStore");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const COMM = "personal-assistants-communications-v1";
const WAKE = "pa-message-wake-v1";
const director = (id: string, instanceId: string, projectId: string, wake: PaCommGrant["wake"], state: PaCommGrant["state"] = "active"): PaCommGrant =>
  ({ id, direction: "inbound", from: { kind: "director", instanceId, projectId, sessionId: `s-${id}`, authorityEpoch: 1, label: `D-${id}`, projectLabel: `P-${projectId}` }, to: { kind: "assistant", instanceId: "ia", assistantId: "x" }, source: "autoDirectorReply", operations: ["note", "reply"], state, expiresAt: null, lastUsedAt: null, wake });
const base = (items: PaCommGrant[]): PaCommPage => ({
  revision: 4, directorReplyPolicy: { ttlDays: 7 }, items, nextCursor: null,
  wakeOnMessage: true, defaultWake: { mode: "coalesce", minutes: 2 },
  projectWake: [{ projectId: "desk", wake: { mode: "always" } }, { projectId: "quiet", wake: { mode: "never" } }],
  mentionWake: [{ grantId: "m1", senderHostId: "HOST-A", senderSessionId: "mika", wake: { mode: "coalesce", minutes: 2 } }, { grantId: "m2", senderHostId: "remote", senderSessionId: "0c7f3a2e-91d4", wake: { mode: "never" } }],
});
const items = [
  director("g-desk", "ia", "desk", { mode: "always" }), // follows its project
  director("g-own", "ia", "desk", { mode: "coalesce", minutes: 10 }), // own over the project's
  director("g-plain", "ia", "plain", { mode: "coalesce", minutes: 2 }), // no project rule: the default
  director("g-far", "ib", "ops", { mode: "never" }), // another host's Director: never a local project
  director("g-gone", "ia", "old", { mode: "coalesce", minutes: 2 }, "revoked"),
];

describe("main's check of the three wake changes", () => {
  const body = (change: unknown) => paCommPatchBody({ actionId: "a1", expectedRevision: 2, change });
  it("passes the contract's shapes only", () => {
    expect(body({ kind: "setWakeOnMessage", enabled: false }).change).toEqual({ kind: "setWakeOnMessage", enabled: false });
    expect(body({ kind: "setContactWake", grantId: "g1", wake: { mode: "coalesce", minutes: 1440, extra: 1 } }).change).toEqual({ kind: "setContactWake", grantId: "g1", wake: { mode: "coalesce", minutes: 1440 } });
    expect(body({ kind: "setProjectWake", projectId: "desk", wake: { mode: "never" } }).change).toEqual({ kind: "setProjectWake", projectId: "desk", wake: { mode: "never" } });
    for (const bad of [{ kind: "setWakeOnMessage", enabled: "no" }, { kind: "setContactWake", grantId: "g1", wake: { mode: "coalesce", minutes: 0 } }, { kind: "setContactWake", grantId: "g1", wake: { mode: "coalesce", minutes: 1441 } },
      { kind: "setContactWake", grantId: "g1", wake: { mode: "coalesce", minutes: 2.5 } }, { kind: "setProjectWake", projectId: "desk", wake: { mode: "soon" } }, { kind: "setProjectWake", projectId: "bad id", wake: { mode: "never" } }])
      expect(() => body(bad)).toThrow(/invalid_request/);
  });
});

describe("the model", () => {
  const page = base(items);
  it("infers where a value comes from", () => {
    expect(wakeSource(page, { mode: "always" }, "desk")).toEqual({ kind: "project", projectId: "desk" });
    expect(wakeSource(page, { mode: "coalesce", minutes: 10 }, "desk")).toEqual({ kind: "own" });
    expect(wakeSource(page, { mode: "coalesce", minutes: 2 }, "plain")).toEqual({ kind: "default" });
    expect(wakeSource(page, { mode: "never" }, null)).toEqual({ kind: "own" });
    expect(wakeSource({ ...page, defaultWake: undefined }, { mode: "coalesce", minutes: 2 }, null)).toEqual({ kind: "default" });
  });
  it("lists the local projects of Directors that may write, and those with a rule", () => {
    const rows = projectWakeRows(page, { instanceId: "ia", projects: [{ project_id: "desk", presentation: { display_name: "Desktop" } }] as never });
    expect(rows.map((r) => [r.projectId, r.name, wakeKey(r.wake), r.own])).toEqual([["desk", "Desktop", "always", true], ["plain", "P-plain", "coalesce:2", false], ["quiet", "quiet", "never", true]]);
  });
  it("names a member by whichever connected host knows it, else its session and host name", () => {
    const rows = memberWakeRows(base([]), [{ hostId: "a", label: "A", names: new Map([["mika", "Mika"]]) }]);
    expect(rows.map((r) => [r.name, r.hostLabel, r.hostId, r.source.kind])).toEqual([["Mika", "A", "a", "default"], ["0c7f3a2e-91d", "remote", null, "own"]]);
  });
  it("offers the three ways, the saved minutes always among them", () => {
    const keys = wakeChoices({ mode: "coalesce", minutes: 7 }).map(wakeKey);
    expect(keys[0]).toBe("always");
    expect(keys.at(-1)).toBe("never");
    expect(keys).toContain("coalesce:7");
    expect(wakeOf("coalesce:7")).toEqual({ mode: "coalesce", minutes: 7 });
    expect(wakeOf("never")).toEqual({ mode: "never" });
  });
  it("sums up for the rules popover; nothing on an older host", () => {
    expect(paWakeSummary(fx.t as never, page)).toBe('personal-assistants.contacts.wake.summaryOn{"wake":"personal-assistants.contacts.wake.coalesce{\\"n\\":2}"}');
    expect(paWakeSummary(fx.t as never, { ...page, wakeOnMessage: false })).toBe("personal-assistants.contacts.wake.summaryOff");
    const { wakeOnMessage: _, ...old } = page;
    expect(paWakeSummary(fx.t as never, old)).toBeNull();
  });
  it("has every string in both languages", () => {
    const keys = Object.keys(zhCN).filter((k) => k.startsWith("personal-assistants.contacts.wake."));
    expect(keys.length).toBeGreaterThan(20);
    for (const k of keys) expect(en).toHaveProperty(k);
  });
});

describe("联络 › 消息唤醒", () => {
  const pa = (id: string, name: string) => ({ id, revision: 1, config: { name, profile: "claude", homeInstanceId: "ia", projectIds: [] }, grants: { tier: "observer", operations: [], fullOwner: false }, coordinationProjectId: "c", sessionId: id, enabled: true });
  const host = (features: string[]) => ({ hostId: "a", look: null, label: "A", online: true, instanceId: "ia", supported: true, features: {}, featureSet: new Set(features), projects: [], names: new Map([["mika", "Mika"]]) });
  let root: Root;
  let node: HTMLDivElement;
  beforeEach(() => {
    node = document.createElement("div");
    document.body.append(node);
    root = createRoot(node);
    fx.patches = [];
    usePa.setState({ byHost: { a: { assistants: [pa("x", "Life")] } } } as never);
    fx.pages = new Map<string, unknown>([["a\nx", base(items)]]);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
  });
  const draw = async (features = [COMM, WAKE]) => {
    const hs = [host(features)];
    await act(async () => root.render(h(ContactsCard, { hostId: "a", host: hs[0] as never, hosts: hs as never, assistant: pa("x", "Life") as never, readOnly: false })));
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
  };
  const pick = (sel: string) => node.querySelector<HTMLElement>(sel)!.querySelector<HTMLElement>("[data-pa-wake-picker]")!;
  const choose = async (sel: string, value: string) => {
    const select = pick(sel).querySelector("select")!;
    await act(async () => {
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };

  it("each row shows its way and where it comes from; a revoked Director has none", async () => {
    await draw();
    expect(node.querySelector('[data-pa-wake="on"]')).not.toBeNull();
    const at = (sel: string) => [pick(sel).getAttribute("data-pa-wake-picker"), pick(sel).getAttribute("data-pa-wake-source")];
    expect(at('[data-pa-contact-director="g-desk"]')).toEqual(["always", "project"]);
    expect(pick('[data-pa-contact-director="g-desk"]').textContent).toContain('fromProject{"project":"P-desk"}');
    expect(at('[data-pa-contact-director="g-own"]')).toEqual(["coalesce:10", "own"]);
    expect(at('[data-pa-contact-director="g-plain"]')).toEqual(["coalesce:2", "default"]);
    expect(at('[data-pa-contact-director="g-far"]')).toEqual(["never", "own"]);
    expect(node.querySelector('[data-pa-contact-director="g-gone"] [data-pa-wake-picker]')).toBeNull();
    expect(at('[data-pa-wake-project="quiet"]')).toEqual(["never", "own"]);
    expect(at('[data-pa-wake-project="plain"]')).toEqual(["coalesce:2", "default"]);
    expect(node.querySelector('[data-pa-wake-member="m1"]')!.textContent).toContain("Mika");
    expect([...node.querySelectorAll('[data-pa-wake-member="m1"] span')].some((s) => s.textContent === "A")).toBe(false);
    expect(node.querySelector('[data-pa-wake-member="m2"]')!.textContent).toContain("remote");
  });

  it("writes the switch, a project's rule, a member's and a Director's at the page's revision", async () => {
    await draw();
    const toggle = node.querySelector<HTMLButtonElement>('[data-pa-wake="on"] button[role="switch"]')!;
    await act(async () => toggle.click());
    await choose('[data-pa-wake-project="plain"]', "never");
    await choose('[data-pa-wake-member="m1"]', "always");
    await choose('[data-pa-contact-director="g-own"]', "coalesce:30");
    expect(fx.patches).toEqual([
      { hostId: "a", assistantId: "x", revision: 4, change: { kind: "setWakeOnMessage", enabled: false } },
      { hostId: "a", assistantId: "x", revision: 4, change: { kind: "setProjectWake", projectId: "plain", wake: { mode: "never" } } },
      { hostId: "a", assistantId: "x", revision: 4, change: { kind: "setContactWake", grantId: "m1", wake: { mode: "always" } } },
      { hostId: "a", assistantId: "x", revision: 4, change: { kind: "setContactWake", grantId: "g-own", wake: { mode: "coalesce", minutes: 30 } } },
    ]);
  });

  it("switched off: says the settings wait, and keeps them editable", async () => {
    fx.pages.set("a\nx", { ...base(items), wakeOnMessage: false });
    await draw();
    expect(node.querySelector('[data-pa-wake="off"] [data-pa-wake-off]')).not.toBeNull();
    expect(pick('[data-pa-wake-project="quiet"]').querySelector("select")!.disabled).toBe(false);
  });

  it("an older host: hidden, with why; no picker on any row", async () => {
    await draw([COMM]);
    expect(node.querySelector('[data-pa-wake="upgrade"]')!.textContent).toBe('personal-assistants.contacts.wake.upgrade{"host":"A"}');
    expect(node.querySelector("[data-pa-wake-picker]")).toBeNull();
    const { wakeOnMessage: _, ...old } = base(items);
    fx.pages.set("a\nx", old);
    await act(async () => root.unmount());
    root = createRoot(node);
    await draw();
    expect(node.querySelector('[data-pa-wake="upgrade"]')).not.toBeNull();
    expect(node.querySelector("[data-pa-wake-picker]")).toBeNull();
  });
});

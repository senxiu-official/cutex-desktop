// @vitest-environment jsdom
// 个人助理 › 联络 › 消息唤醒 on cutex r337 a42e18b2: each row's source comes from the host (`wakeSource`; while switched off
// `off`, and the saved `configuredWake[Source]` is what the row shows and edits), an unknown source shows its raw code,
// and a row with its own setting offers 改回继承 (`wake: null`, at once, 撤销 puts the saved value back — no
// confirmation). A host without the source fields (b383ae25) keeps the inferred source and offers no 改回继承
// (test/paWake.test.tsx covers that page).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { paCommPatchBody, type PaCommGrant, type PaCommPage, type PaWake } from "../src/shared/paContacts";
import { canInherit, memberWakeRows, projectWakeRows, rowWake } from "../src/renderer/src/modules/personal-assistants/wakeModel";
import { zhCN } from "../src/renderer/src/modules/personal-assistants/i18n";
import { en } from "../src/renderer/src/modules/personal-assistants/i18n.en";

const fx = vi.hoisted(() => ({ pages: new Map<string, unknown>(), patches: [] as unknown[], undo: [] as { text: string; run: () => unknown }[], t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: fx.t, locale: "en" }) }));
vi.mock("../src/renderer/src/lib/undoToast", () => ({ offerUndo: (text: string, run: () => unknown) => void fx.undo.push({ text, run }) }));
vi.mock("../src/renderer/src/modules/personal-assistants/contactsIo", () => ({
  readCommunications: async (hostId: string, assistantId: string) => fx.pages.get(`${hostId}\n${assistantId}`),
  readRecent: async () => [],
  patchCommunications: async (hostId: string, assistantId: string, revision: number, change: unknown) => void fx.patches.push({ revision, change }),
}));

const { ContactsCard } = await import("../src/renderer/src/modules/personal-assistants/ContactsCard");
const { usePa } = await import("../src/renderer/src/lib/personalAssistantStore");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const always: PaWake = { mode: "always" };
const never: PaWake = { mode: "never" };
const two: PaWake = { mode: "coalesce", minutes: 2 };
const ten: PaWake = { mode: "coalesce", minutes: 10 };
const view = (configured: PaWake, source: string, enabled = true) =>
  enabled ? { wake: configured, wakeSource: source, configuredWake: configured, configuredWakeSource: source } : { wake: never, wakeSource: "off", configuredWake: configured, configuredWakeSource: source };
const director = (id: string, projectId: string, v: ReturnType<typeof view>): PaCommGrant =>
  ({ id, direction: "inbound", from: { kind: "director", instanceId: "ia", projectId, sessionId: `s-${id}`, authorityEpoch: 1, label: `D-${id}`, projectLabel: `P-${projectId}` }, to: { kind: "assistant", instanceId: "ia", assistantId: "x" }, source: "autoDirectorReply", operations: ["note", "reply"], state: "active", expiresAt: null, lastUsedAt: null, ...v });
const page = (enabled = true): PaCommPage => ({
  revision: 9, directorReplyPolicy: { ttlDays: 7 }, nextCursor: null,
  items: [
    director("g-proj", "desk", view(always, "project", enabled)),
    // Its own value equals the project's: the host says grant, so it is 单独设置 (an inference would say 按项目).
    director("g-own", "desk", view(always, "grant", enabled)),
    director("g-def", "plain", view(two, "default", enabled)),
    director("g-odd", "plain", { wake: ten, wakeSource: "schedule", configuredWake: ten, configuredWakeSource: "schedule" }),
  ],
  wakeOnMessage: enabled, defaultWake: two,
  projectWake: [{ projectId: "desk", ...view(always, "project", enabled) }],
  mentionWake: [{ grantId: "m1", senderHostId: "HOST-A", senderSessionId: "mika", ...view(ten, "grant", enabled) }, { grantId: "m2", senderHostId: "HOST-A", senderSessionId: "rei", ...view(two, "default", enabled) }],
});

describe("main passes wake: null", () => {
  const body = (change: unknown) => paCommPatchBody({ actionId: "a1", expectedRevision: 2, change });
  it("for a contact and a project; a missing or malformed wake is refused", () => {
    expect(body({ kind: "setContactWake", grantId: "g1", wake: null }).change).toEqual({ kind: "setContactWake", grantId: "g1", wake: null });
    expect(body({ kind: "setProjectWake", projectId: "desk", wake: null }).change).toEqual({ kind: "setProjectWake", projectId: "desk", wake: null });
    expect(() => body({ kind: "setContactWake", grantId: "g1" })).toThrow(/invalid_request/);
    expect(() => body({ kind: "setProjectWake", projectId: "desk", wake: { mode: "later" } })).toThrow(/invalid_request/);
  });
});

describe("the model reads the host's sources", () => {
  it("uses wakeSource, the saved value while switched off, and keeps an unknown code", () => {
    const p = page();
    expect(rowWake(p, p.items[1]!, "desk")).toEqual({ wake: always, source: { kind: "own" }, reported: true });
    expect(rowWake(p, p.items[0]!, "desk")!.source).toEqual({ kind: "project", projectId: "desk" });
    expect(rowWake(p, p.items[3]!, "plain")!.source).toEqual({ kind: "code", code: "schedule" });
    const off = page(false);
    expect(rowWake(off, off.items[1]!, "desk")).toEqual({ wake: always, source: { kind: "own" }, reported: true });
    expect(rowWake(off, off.items[2]!, "plain")!.source).toEqual({ kind: "default" });
  });
  it("offers 改回继承 for an own setting the host reported, never for an inferred one", () => {
    const p = page();
    expect(canInherit(rowWake(p, p.items[1]!, "desk"))).toBe(true);
    expect(canInherit(rowWake(p, p.items[0]!, "desk"))).toBe(false);
    expect(canInherit(rowWake(p, { wake: ten }, null))).toBe(false);
    expect(memberWakeRows(p, []).map((m) => [m.grantId, canInherit(m)])).toEqual([["m1", true], ["m2", false]]);
    const rows = projectWakeRows(page(false), { instanceId: "ia", projects: [] });
    expect(rows.find((r) => r.projectId === "desk")).toMatchObject({ wake: always, own: true, clearable: true });
    expect(rows.find((r) => r.projectId === "plain")).toMatchObject({ wake: two, own: false, clearable: false });
  });
  it("has the new strings in both languages", () => {
    for (const k of ["inherit", "inheritHint", "inheritHintProject", "inheritDone"]) {
      expect(zhCN).toHaveProperty(`personal-assistants.contacts.wake.${k}`);
      expect(en).toHaveProperty(`personal-assistants.contacts.wake.${k}`);
    }
  });
});

describe("联络 › 消息唤醒 with reported sources", () => {
  const pa = (id: string, name: string) => ({ id, revision: 1, config: { name, profile: "claude", homeInstanceId: "ia", projectIds: [] }, grants: { tier: "observer", operations: [], fullOwner: false }, coordinationProjectId: "c", sessionId: id, enabled: true });
  const host = { hostId: "a", look: null, label: "A", online: true, instanceId: "ia", supported: true, features: {}, featureSet: new Set(["personal-assistants-communications-v1", "pa-message-wake-v1"]), projects: [], names: new Map([["mika", "Mika"], ["rei", "Rei"]]) };
  let root: Root;
  let node: HTMLDivElement;
  beforeEach(() => {
    node = document.createElement("div");
    document.body.append(node);
    root = createRoot(node);
    fx.patches = [];
    fx.undo = [];
    usePa.setState({ byHost: { a: { assistants: [pa("x", "Life")] } } } as never);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
  });
  const draw = async (p: PaCommPage) => {
    fx.pages = new Map<string, unknown>([["a\nx", p]]);
    await act(async () => root.render(h(ContactsCard, { hostId: "a", host: host as never, hosts: [host] as never, assistant: pa("x", "Life") as never, readOnly: false })));
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
  };
  const at = (sel: string) => node.querySelector<HTMLElement>(sel)!;
  const picker = (sel: string) => at(sel).querySelector<HTMLElement>("[data-pa-wake-picker]")!;
  const inherit = (sel: string) => at(sel).querySelector<HTMLButtonElement>("[data-pa-wake-inherit] button");

  it("shows the host's source; an unknown one as its code; 改回继承 only on own settings", async () => {
    await draw(page());
    expect(picker('[data-pa-contact-director="g-own"]').getAttribute("data-pa-wake-source")).toBe("own");
    expect(picker('[data-pa-contact-director="g-proj"]').getAttribute("data-pa-wake-source")).toBe("project");
    expect(picker('[data-pa-contact-director="g-odd"]').getAttribute("data-pa-wake-source")).toBe("code");
    expect(picker('[data-pa-contact-director="g-odd"]').textContent).toContain("schedule");
    expect(inherit('[data-pa-contact-director="g-own"]')).not.toBeNull();
    for (const id of ["g-proj", "g-def", "g-odd"]) expect(inherit(`[data-pa-contact-director="${id}"]`)).toBeNull();
    expect(inherit('[data-pa-wake-member="m1"]')).not.toBeNull();
    expect(inherit('[data-pa-wake-member="m2"]')).toBeNull();
    expect(inherit('[data-pa-wake-project="desk"]')).not.toBeNull();
    expect(inherit('[data-pa-wake-project="plain"]')).toBeNull();
  });

  it("switched off: each row shows and edits its saved value and source, not the effective never", async () => {
    await draw(page(false));
    expect(picker('[data-pa-contact-director="g-own"]').getAttribute("data-pa-wake-picker")).toBe("always");
    expect(picker('[data-pa-contact-director="g-own"]').getAttribute("data-pa-wake-source")).toBe("own");
    expect(picker('[data-pa-wake-member="m1"]').getAttribute("data-pa-wake-picker")).toBe("coalesce:10");
    expect(at('[data-pa-wake="off"] [data-pa-wake-off]')).not.toBeNull();
  });

  it("改回继承 clears at once and offers 撤销, which sets the saved value back", async () => {
    await draw(page());
    await act(async () => inherit('[data-pa-contact-director="g-own"]')!.click());
    await act(async () => inherit('[data-pa-wake-member="m1"]')!.click());
    await act(async () => inherit('[data-pa-wake-project="desk"]')!.click());
    expect(fx.patches).toEqual([
      { revision: 9, change: { kind: "setContactWake", grantId: "g-own", wake: null } },
      { revision: 9, change: { kind: "setContactWake", grantId: "m1", wake: null } },
      { revision: 9, change: { kind: "setProjectWake", projectId: "desk", wake: null } },
    ]);
    expect(fx.undo.map((u) => u.text)).toEqual([
      'personal-assistants.contacts.wake.inheritDone{"name":"D-g-own"}',
      'personal-assistants.contacts.wake.inheritDone{"name":"Mika"}',
      'personal-assistants.contacts.wake.inheritDone{"name":"P-desk"}',
    ]);
    // 撤销 runs later, at the page's latest revision.
    fx.pages.set("a\nx", { ...page(), revision: 12 });
    await act(async () => node.querySelector<HTMLButtonElement>('button[aria-label="personal-assistants.contacts.refresh"]')!.click());
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    await act(async () => void fx.undo[1]!.run());
    expect(fx.patches.at(-1)).toEqual({ revision: 12, change: { kind: "setContactWake", grantId: "m1", wake: ten } });
  });
});

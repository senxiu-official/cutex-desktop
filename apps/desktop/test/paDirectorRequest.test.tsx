// @vitest-environment jsdom
// 个人助理 › 联络 › 允许发送请求 (R2 .claude/reports/R2-contract-rush.md): only a remote Director's active inbound row has
// the switch; each intent is a new action id and a lost reply is sent again with the same id and body; an unanswered or
// unavailable write is checked by reading again before the owner may resend that same request; revision_conflict /
// action_conflict read again; invalid_arguments says upgrade; unchanged=true on 开启 is not shown as usable (have the
// assistant reach the Director again first); with no remote Director the section says to have the assistant reach one.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { paCommPatchBody, type PaCommGrant, type PaCommPage, type PaCommPatch } from "../src/shared/paContacts";
import { directorRequestPatch, directorRequestWrite, remoteDirectorGrants, requestGuide, requestSwitchable, sendDirectorRequest } from "../src/renderer/src/modules/personal-assistants/directorRequest";
import { zhCN } from "../src/renderer/src/modules/personal-assistants/i18n";
import { en } from "../src/renderer/src/modules/personal-assistants/i18n.en";

const fx = vi.hoisted(() => ({
  pages: new Map<string, unknown>(),
  sent: [] as unknown[],
  answer: null as null | ((patch: unknown) => unknown),
  t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: fx.t, locale: "en" }) }));
vi.mock("../src/renderer/src/modules/personal-assistants/contactsIo", () => ({
  readCommunications: async (hostId: string, assistantId: string) => structuredClone(fx.pages.get(`${hostId}\n${assistantId}`)),
  readRecent: async () => [],
  patchCommunications: async () => undefined,
  patchCommunicationsExact: async (_h: string, _a: string, patch: unknown) => {
    fx.sent.push(structuredClone(patch));
    return fx.answer!(patch);
  },
  newActionId: () => `pa-comm-${fx.sent.length + 1}`,
}));

const { ContactsCard } = await import("../src/renderer/src/modules/personal-assistants/ContactsCard");
const { usePa } = await import("../src/renderer/src/lib/personalAssistantStore");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SELF = "ia";
const NOW = Date.parse("2026-12-27T00:00:00Z");
const director = (id: string, instanceId: string, over: Partial<PaCommGrant> = {}): PaCommGrant =>
  ({ id, direction: "inbound", from: { kind: "director", instanceId, projectId: "ops", sessionId: `s-${id}`, authorityEpoch: 2, label: `D-${id}`, projectLabel: "Ops" }, to: { kind: "assistant", instanceId: SELF, assistantId: "x" }, source: "autoDirectorReply", operations: ["note", "reply"], state: "active", expiresAt: null, lastUsedAt: null, ...over });
const page = (items: PaCommGrant[], revision = 4): PaCommPage => ({ revision, directorReplyPolicy: { ttlDays: 7 }, nextCursor: null, items });
const refusal = (code: string) => new Error(`Error invoking remote method 'x': Error: ${code}: refused`);
const lost = () => new Error("Error invoking remote method 'x': CutexUnreachableError: cutex management API unreachable at http://127.0.0.1:1 (socket hang up)");

describe("contract shape", () => {
  it("main passes setDirectorRequest exactly and refuses a malformed one", () => {
    const body = (change: unknown) => paCommPatchBody({ actionId: "r2-1", expectedRevision: 3, change });
    expect(body({ kind: "setDirectorRequest", grantId: "g1", enabled: true })).toEqual({ actionId: "r2-1", expectedRevision: 3, change: { kind: "setDirectorRequest", grantId: "g1", enabled: true } });
    expect(body({ kind: "setDirectorRequest", grantId: "g1", enabled: false, extra: 1 }).change).toEqual({ kind: "setDirectorRequest", grantId: "g1", enabled: false });
    expect(() => body({ kind: "setDirectorRequest", grantId: "g1" })).toThrow(/invalid_request/);
    expect(() => body({ kind: "setDirectorRequest", grantId: "bad id", enabled: true })).toThrow(/invalid_request/);
  });
  it("only an active inbound Director grant from another host qualifies", () => {
    expect(requestSwitchable(director("r", "ib"), SELF)).toBe(true);
    expect(requestSwitchable(director("l", SELF), SELF)).toBe(false);
    expect(requestSwitchable(director("v", "ib", { state: "revoked" }), SELF)).toBe(false);
    expect(requestSwitchable(director("s", "ib", { state: "suspended" }), SELF)).toBe(false);
    expect(requestSwitchable({ ...director("o", "ib"), direction: "outbound" }, SELF)).toBe(false);
    expect(requestSwitchable(director("r", "ib"), null)).toBe(false);
    expect(remoteDirectorGrants(page([director("l", SELF), director("r", "ib")]), SELF).map((g) => g.id)).toEqual(["r"]);
  });
  it("the section guide: loading before the instance id, 恢复 when only revoked, none without any (review of bcab59035)", () => {
    expect(requestGuide(page([director("r", "ib")]), null, NOW)).toBe("loading");
    expect(requestGuide(page([director("r", "ib")]), SELF, NOW)).toBeNull();
    expect(requestGuide(page([director("s", "ib", { state: "suspended" })]), SELF, NOW)).toBeNull();
    expect(requestGuide(page([director("v", "ib", { state: "revoked" }), director("l", SELF)]), SELF, NOW)).toBe("restore");
    expect(requestGuide(page([director("l", SELF)]), SELF, NOW)).toBe("none");
    expect(requestGuide(undefined, SELF, NOW)).toBeNull();
  });

  it("the guide skips rows the list does not show: active past its expiry, expired, disabled (review of 09adc9b03)", () => {
    const past = new Date(NOW - 60_000).toISOString(), later = new Date(NOW + 60_000).toISOString();
    expect(requestGuide(page([director("old", "ib", { expiresAt: past })]), SELF, NOW)).toBe("none");
    expect(requestGuide(page([director("old", "ib", { expiresAt: past }), director("v", "ib", { state: "revoked" })]), SELF, NOW)).toBe("restore");
    expect(requestGuide(page([director("e", "ib", { state: "expired" }), director("d", "ib", { state: "disabled" })]), SELF, NOW)).toBe("none");
    expect(requestGuide(page([director("r", "ib", { expiresAt: later })]), SELF, NOW)).toBeNull();
  });
  it("the page's revision not read yet: 开关 gives notReady and draws no action id; read, the patch is at that revision (review of af0369afd)", () => {
    const ids = vi.fn(() => "r2-9");
    expect(directorRequestWrite(null, "remote", true, ids)).toBe("notReady");
    expect(ids).not.toHaveBeenCalled();
    expect(directorRequestWrite({ revision: 6 }, "remote", true, ids)).toEqual({ actionId: "r2-9", expectedRevision: 6, change: { kind: "setDirectorRequest", grantId: "remote", enabled: true } });
  });

  it("has every string in both languages", () => {
    for (const k of ["unavailable", "restoreFirst", "notReady", "label", "labelFor", "info", "none", "unchanged", "unconfirmed", "revisionConflict", "actionConflict", "upgrade", "retry", "refresh"]) {
      expect(zhCN).toHaveProperty(`personal-assistants.contacts.request.${k}`);
      expect(en).toHaveProperty(`personal-assistants.contacts.request.${k}`);
    }
    for (const c of ["invalid_communication_target", "owner_required", "assistant_not_found", "invalid_communication_state", "assistant_unavailable", "action_conflict"]) {
      expect(zhCN).toHaveProperty(`personal-assistants.contacts.error.${c}`);
      expect(en).toHaveProperty(`personal-assistants.contacts.error.${c}`);
    }
  });
});

describe("sendDirectorRequest", () => {
  const patch = directorRequestPatch("r2-a", 4, "g1", true);
  const ok = { revision: 5, directorReplyPolicy: { ttlDays: 7 }, entry: null };
  const run = (answers: (() => unknown)[], reread: PaCommGrant | null = null) => {
    const seen: PaCommPatch[] = [];
    let n = 0;
    const send = async (p: PaCommPatch) => {
      seen.push(p);
      const a = answers[n++]!;
      return a() as typeof ok;
    };
    return { seen, out: sendDirectorRequest(send, patch, async () => reread) };
  };
  const fail = (e: Error) => () => { throw e; };

  it("saved; unchanged comes through", async () => {
    expect(await run([() => ok]).out).toEqual({ kind: "done", enabled: true, unchanged: false });
    expect(await run([() => ({ ...ok, unchanged: true })]).out).toEqual({ kind: "done", enabled: true, unchanged: true });
  });
  it("a lost reply is sent again once with the same action id and body", async () => {
    const r = run([fail(lost()), () => ok]);
    expect(await r.out).toEqual({ kind: "done", enabled: true, unchanged: false });
    expect(r.seen).toHaveLength(2);
    expect(r.seen[1]).toBe(r.seen[0]);
    expect(r.seen[1]).toEqual(patch);
  });
  it("still unanswered: a fresh read decides; not there yet keeps the same request for 再发一次", async () => {
    expect(await run([fail(lost()), fail(lost())], director("g1", "ib", { operations: ["note", "reply", "request"] })).out).toEqual({ kind: "done", enabled: true, unchanged: false });
    const r = run([fail(lost()), fail(lost())], director("g1", "ib"));
    expect(await r.out).toEqual({ kind: "unconfirmed", patch, code: null });
  });
  it("assistant_unavailable is not sent again by itself; it is checked by reading", async () => {
    const r = run([fail(refusal("assistant_unavailable"))], null);
    expect(await r.out).toEqual({ kind: "unconfirmed", patch, code: "assistant_unavailable" });
    expect(r.seen).toHaveLength(1);
  });
  it("conflicts read again; an older host says upgrade; other refusals are shown", async () => {
    expect(await run([fail(refusal("revision_conflict"))]).out).toEqual({ kind: "reread", code: "revision_conflict" });
    expect(await run([fail(refusal("action_conflict"))]).out).toEqual({ kind: "reread", code: "action_conflict" });
    expect(await run([fail(refusal("invalid_arguments"))]).out).toEqual({ kind: "upgrade" });
    const r = run([fail(refusal("owner_required"))]);
    expect((await r.out).kind).toBe("refused");
    expect(r.seen).toHaveLength(1);
  });
});

describe("联络 › 允许发送请求", () => {
  const pa = (id: string, name: string) => ({ id, revision: 1, config: { name, profile: "claude", homeInstanceId: SELF, projectIds: [] }, grants: { tier: "observer", operations: [], fullOwner: false }, coordinationProjectId: "c", sessionId: id, enabled: true });
  const host = { hostId: "a", look: null, label: "A", online: true, instanceId: SELF, supported: true, features: {}, featureSet: new Set(["personal-assistants-communications-v1"]), projects: [], names: new Map() };
  let root: Root;
  let node: HTMLDivElement;
  beforeEach(() => {
    node = document.createElement("div");
    document.body.append(node);
    root = createRoot(node);
    fx.sent = [];
    fx.answer = null;
    usePa.setState({ byHost: { a: { assistants: [pa("x", "Life")] } } } as never);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
  });
  const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
  const draw = async (p: PaCommPage) => {
    fx.pages = new Map<string, unknown>([["a\nx", p]]);
    await act(async () => root.render(h(ContactsCard, { hostId: "a", host: host as never, hosts: [host] as never, assistant: pa("x", "Life") as never, readOnly: false })));
    await settle();
  };
  const row = (id: string) => node.querySelector<HTMLElement>(`[data-pa-contact-director="${id}"]`)!;
  const toggle = (id: string) => row(id).querySelector<HTMLButtonElement>("[data-pa-director-request] [role=switch]")!;
  const click = async (b: HTMLElement) => { await act(async () => b.click()); await settle(); await settle(); };

  it("only the remote active row has the switch; with none the section says to reach a Director first", async () => {
    await draw(page([director("local", SELF), director("remote", "ib"), director("gone", "ib", { state: "revoked" })]));
    expect(row("remote").querySelector("[data-pa-director-request]")?.getAttribute("data-pa-director-request")).toBe("off");
    expect(row("local").querySelector("[data-pa-director-request]")).toBeNull();
    expect(row("gone").querySelector("[data-pa-director-request]")).toBeNull();
    expect(node.querySelector('[data-pa-director-request="none"]')).toBeNull();
    await act(async () => root.unmount());
    root = createRoot(node);
    await draw(page([director("local", SELF)]));
    expect(node.querySelector('[data-pa-director-request="none"]')?.textContent).toBe("personal-assistants.contacts.request.none");
  });

  it("开启 sends one setDirectorRequest with a new action id at the page's revision, then reads the list again", async () => {
    await draw(page([director("remote", "ib")], 7));
    fx.answer = () => {
      fx.pages.set("a\nx", page([director("remote", "ib", { operations: ["note", "reply", "request"], ownerMode: "explicit" })], 8));
      return { revision: 8, directorReplyPolicy: { ttlDays: 7 }, entry: null };
    };
    await click(toggle("remote"));
    expect(fx.sent).toEqual([{ actionId: "pa-comm-1", expectedRevision: 7, change: { kind: "setDirectorRequest", grantId: "remote", enabled: true } }]);
    expect(row("remote").querySelector("[data-pa-director-request]")?.getAttribute("data-pa-director-request")).toBe("on");
    expect(node.querySelector("[data-pa-director-request-note]")).toBeNull();
  });

  it("unchanged=true on 开启 tells the owner to have the assistant reach the Director again, not that it is usable", async () => {
    await draw(page([director("remote", "ib")]));
    fx.answer = () => ({ revision: 4, directorReplyPolicy: { ttlDays: 7 }, entry: null, unchanged: true });
    await click(toggle("remote"));
    const note = row("remote").querySelector("[data-pa-director-request-note]")!;
    expect(note.getAttribute("data-pa-director-request-note")).toBe("unchanged");
    expect(note.textContent).toContain("personal-assistants.contacts.request.unchanged");
    expect(note.textContent).toContain("personal-assistants.contacts.request.refresh");
  });

  it("an answer that never came: 再发一次 resends the very same request", async () => {
    await draw(page([director("remote", "ib")]));
    fx.answer = () => { throw lost(); };
    await click(toggle("remote"));
    expect(fx.sent).toHaveLength(2);
    const note = row("remote").querySelector("[data-pa-director-request-note]")!;
    expect(note.getAttribute("data-pa-director-request-note")).toBe("unconfirmed");
    fx.answer = () => ({ revision: 5, directorReplyPolicy: { ttlDays: 7 }, entry: null });
    await click(note.querySelector("button")!);
    expect(fx.sent).toHaveLength(3);
    expect(fx.sent[2]).toEqual(fx.sent[0]);
    expect(row("remote").querySelector("[data-pa-director-request-note]")).toBeNull();
  });

  it("503 assistant_unavailable is worded apart from an answer that never came", async () => {
    await draw(page([director("remote", "ib")]));
    fx.answer = () => { throw refusal("assistant_unavailable"); };
    await click(toggle("remote"));
    expect(fx.sent).toHaveLength(1);
    const note = row("remote").querySelector("[data-pa-director-request-note]")!;
    expect(note.getAttribute("data-pa-director-request-note")).toBe("unconfirmed");
    expect(note.textContent).toContain("personal-assistants.contacts.request.unavailable");
    expect(note.textContent).not.toContain("personal-assistants.contacts.request.unconfirmed");
  });

  it("only a revoked remote Director: the section says to restore it first", async () => {
    await draw(page([director("gone", "ib", { state: "revoked" })]));
    expect(node.querySelector("[data-pa-director-request=\"restore\"]")?.textContent).toBe("personal-assistants.contacts.request.restoreFirst");
    expect(node.querySelector("[data-pa-director-request=\"none\"]")).toBeNull();
  });

  it("the list not read: no Director row has a switch to flip, and nothing is sent", async () => {
    await draw(undefined as never);
    expect(node.querySelector("[data-pa-contact-director]")).toBeNull();
    expect(node.querySelector("[data-pa-director-request] [role=switch]")).toBeNull();
    expect(fx.sent).toEqual([]);
  });

  it("only a remote Director still active but past its expiry: no row, and the section says to reach one (not empty)", async () => {
    await draw(page([director("old", "ib", { expiresAt: "2020-01-01T00:00:00Z" })]));
    expect(node.querySelector("[data-pa-contact-director]")).toBeNull();
    expect(node.querySelector('[data-pa-director-request="none"]')?.textContent).toBe("personal-assistants.contacts.request.none");
  });

  it("an older host says upgrade under the row", async () => {
    await draw(page([director("remote", "ib")]));
    fx.answer = () => { throw refusal("invalid_arguments"); };
    await click(toggle("remote"));
    expect(row("remote").querySelector("[data-pa-director-request-note]")?.textContent).toContain('personal-assistants.contacts.request.upgrade{"host":"A"}');
  });
});

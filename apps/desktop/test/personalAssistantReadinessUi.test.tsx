// @vitest-environment jsdom
// 个人助理 on compatible hosts (personal-assistants-readiness-v1) and on older ones:
// - the create form takes the host's create-options verdicts (a failed read offers nothing; an older host: this
//   app's rule, and create-options is never asked);
// - the 权限 card says what is in effect from `capabilityDetails` for the saved grants (with the assistant's own reason),
//   and only "at most" for a draft or an older host;
// - 今日 asks for the owner's zone on compatible hosts only, says how each source was read, never calls an unreadable source
//   empty, and keeps what it read (marked old) when a later read fails.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PaAgenda, PaAssistant, PaCapabilityDetails, PaView } from "../src/shared/personalAssistants";

const calls: { method: string; args: unknown[] }[] = [];
let createOptions: () => Promise<unknown>;
let createReply: () => Promise<unknown> = () => Promise.reject(new Error("forbidden: not in this test"));
const openSettings = vi.hoisted(() => vi.fn());
vi.mock("../src/renderer/src/modules/app", async (orig) => {
  const real = await orig<{ services: { ui: object } }>();
  return { ...real, services: new Proxy(real.services, { get: (t, k) => (k === "ui" ? new Proxy((t as { ui: object }).ui, { get: (u, m) => (m === "openSettings" ? openSettings : (u as Record<string | symbol, unknown>)[m]) }) : (t as Record<string | symbol, unknown>)[k]) }) };
});
let agendaReply: () => Promise<PaAgenda>;
vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/lib/hostLists", () => ({
  hostApi: () => ({
    listProfiles: () => Promise.resolve({ defaultProfile: "omega", profiles: [{ name: "omega", cliKind: "codex", authKind: "chatgpt", model: "gpt" }, { name: "claude", cliKind: "claude", authKind: "none", model: "sonnet" }] }),
    paCreateOptions: (...args: unknown[]) => (calls.push({ method: "paCreateOptions", args }), createOptions()),
    paAgenda: (...args: unknown[]) => (calls.push({ method: "paAgenda", args }), agendaReply()),
    paGet: () => Promise.reject(new Error("not in this test")),
    paCreate: (...args: unknown[]) => (calls.push({ method: "paCreate", args }), createReply()),
  }),
  openHostAgent: () => Promise.resolve(),
}));
vi.mock("../src/renderer/src/lib/dateText", async (orig) => ({ ...(await orig<object>()), localTimeZone: () => "Australia/Sydney" }));

import { I18nProvider } from "../src/renderer/src/i18n";
import { AgendaCard } from "../src/renderer/src/modules/personal-assistants/AgendaCard";
import { CreateAssistant } from "../src/renderer/src/modules/personal-assistants/AssistantForm";
import { GrantsCard } from "../src/renderer/src/modules/personal-assistants/GrantsCard";
import { grantSupport, liveGrants } from "../src/renderer/src/modules/personal-assistants/readiness";
import type { PaHost } from "../src/renderer/src/modules/personal-assistants/paHooks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = (readiness: boolean): PaHost => ({
  hostId: "a", look: null, label: "EVA", online: true, instanceId: "inst-a", supported: true,
  features: { recurring: true, qualifiedRefs: true, ownerViews: true, crossHost: false, readiness }, projects: [], names: new Map(),
}) as unknown as PaHost;
const assistant = (extra: Partial<PaAssistant> = {}): PaAssistant => ({
  id: "pa-1", revision: 3, enabled: true, sessionId: "pa-s", coordinationProjectId: null,
  grants: { tier: "coordinator", operations: [], fullOwner: false },
  config: { name: "生活助理", profile: "claude", homeInstanceId: "inst-a", projectIds: ["desktop"] },
  ...extra,
}) as PaAssistant;
const detail = (effective: boolean, unsupported = false, reason: string | null = null) => ({ configured: true, effective, unsupported, reason: effective ? null : reason ?? (unsupported ? "host_unsupported" : "not_granted") });
const details = (over: Partial<PaCapabilityDetails> = {}): PaCapabilityDetails => ({
  localDirectorRequests: detail(true), projectAdmin: detail(false, true), liveServices: detail(false, true), kitActivation: detail(false, true), publishing: detail(false, true), destructive: detail(false, true), fullOwner: detail(false, true), ...over,
});
const view = (a: PaAssistant, d: PaCapabilityDetails | null): PaView => ({ assistant: a, overlaps: [], moreOverlaps: false, availability: "ready", activeProfile: "claude", capabilities: { localDirectorRequests: true, agenda: true }, capabilityDetails: d });

describe("what is in effect", () => {
  it("saved grants on an compatible host: the host's `effective`, with the assistant's own reason", () => {
    const caps = { localDirectorRequests: true };
    expect(liveGrants("coordinator", [], grantSupport(caps, details()), details(), true)).toEqual({ source: "effective", tier: "coordinator", operations: [], reason: null });
    const off = details({ localDirectorRequests: detail(false, false, "assistant_disabled") });
    expect(liveGrants("coordinator", [], grantSupport(caps, off), off, true)).toEqual({ source: "effective", tier: "inbox", operations: [], reason: "assistant_disabled" });
  });
  it("a draft or an older host: only what the host can carry out, at most", () => {
    expect(liveGrants("operational", ["publishing"], grantSupport({ localDirectorRequests: true }, details()), details(), false)).toMatchObject({ source: "atMost", tier: "coordinator", operations: [] });
    expect(liveGrants("coordinator", [], grantSupport({ localDirectorRequests: true }), null, true).source).toBe("atMost");
  });
});

let container: HTMLDivElement;
let root: Root;
const $ = (sel: string) => container.querySelector<HTMLElement>(sel);
const settle = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); });
const render = async (node: ReturnType<typeof h>) => {
  await act(async () => root.render(h(I18nProvider, null, node)));
  await settle();
};
beforeEach(() => {
  localStorage.setItem("cutex-desktop.locale", "zh-CN");
  calls.length = 0;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const createButton = () => [...container.querySelectorAll("button")].find((b) => b.textContent === "创建") as HTMLButtonElement;

describe("create form", () => {
  it("compatible: the host's verdicts decide (here: claude is not usable, omega is)", async () => {
    createOptions = () => Promise.resolve({ homeInstanceId: "inst-a", profiles: [
      { id: "1", name: "omega", runtime: "codex", eligible: true, reason: null, runtimePin: "codex-r9" },
      { id: "2", name: "claude", runtime: "claude", eligible: false, reason: "assistant_account_unavailable", runtimePin: null },
    ], capabilities: {}, observedAt: "2026-11-27T00:00:00Z", hostTimezone: "UTC" });
    await render(h(CreateAssistant, { hosts: [host(true)], onCreated: () => {} }));
    expect(calls.map((c) => c.method)).toEqual(["paCreateOptions"]);
    expect($("[data-pa-some-unusable]")!.textContent).toContain("这台主机说不能用");
    expect(container.textContent).toContain("omega · gpt · codex-r9");
  });

  it("compatible: a failed read offers nothing (never this app's guess instead)", async () => {
    createOptions = () => Promise.reject(new Error("boom"));
    await render(h(CreateAssistant, { hosts: [host(true)], onCreated: () => {} }));
    expect($("[data-pa-verdict-error]")).not.toBeNull();
    expect(createButton().disabled).toBe(true);
  });

  // r303 (owner 2026-11-29): 「默认自动批准」 from create-options `approvalRules`; only the flipped kinds are sent.
  const withRules = (rules: unknown) => () => Promise.resolve({ homeInstanceId: "inst-a", profiles: [
    { id: "1", name: "omega", runtime: "codex", eligible: true, reason: null, runtimePin: null },
  ], capabilities: {}, observedAt: "2026-11-29T00:00:00Z", hostTimezone: "UTC", ...(rules ? { approvalRules: rules } : {}) });
  const DEFAULTS = { browser_open: true, ask_delivery: true, managed_service: true, service_lifetime: true, workflow_run: false, browser_claim: false, static_root: false };
  const typeName = (text: string) => act(() => {
    const input = container.querySelector<HTMLInputElement>("input[type=text], input:not([type])")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const sent = () => calls.find((c) => c.method === "paCreate")?.args[0] as Record<string, unknown> | undefined;

  it("r303: the default rules as switches, set from the host; only the flipped kinds are sent", async () => {
    createOptions = withRules({ defaults: DEFAULTS, expiry: { mode: "revoked" }, onlyCurrentProject: false, includeHighRiskVariants: false });
    await render(h(CreateAssistant, { hosts: [host(true)], onCreated: () => {} }));
    const rows = [...container.querySelectorAll<HTMLElement>("[data-pa-default-rule]")];
    expect(rows.map((r) => r.dataset.paDefaultRule)).toEqual(Object.keys(DEFAULTS));
    expect(rows.map((r) => r.querySelector("[role=switch]")!.getAttribute("aria-checked"))).toEqual(Object.values(DEFAULTS).map(String));
    // Same names as the 自动批准规则 popover; the explanation is a data-tip, not a title.
    expect(rows[0]!.textContent).toContain("打开独立浏览器网页");
    expect(rows[0]!.dataset.tip).toBeTruthy();
    expect(rows[0]!.getAttribute("title")).toBeNull();
    act(() => rows[0]!.querySelector<HTMLButtonElement>("[role=switch]")!.click()); // browser_open off
    act(() => rows[4]!.querySelector<HTMLButtonElement>("[role=switch]")!.click()); // workflow_run on
    typeName("生活助理");
    await act(async () => createButton().click());
    await settle();
    expect(sent()!.approvalRules).toEqual({ browser_open: false, workflow_run: true });
  });

  it("r303: nothing changed sends no approvalRules; a host without them shows no section and sends nothing", async () => {
    createOptions = withRules({ defaults: DEFAULTS, expiry: { mode: "revoked" }, onlyCurrentProject: false, includeHighRiskVariants: false });
    await render(h(CreateAssistant, { hosts: [host(true)], onCreated: () => {} }));
    typeName("生活助理");
    await act(async () => createButton().click());
    await settle();
    expect(sent()).not.toHaveProperty("approvalRules");
    act(() => root.unmount());
    calls.length = 0;
    root = createRoot(container);
    createOptions = withRules(null);
    await render(h(CreateAssistant, { hosts: [host(true)], onCreated: () => {} }));
    expect(container.querySelector("[data-pa-default-rules]")).toBeNull();
    typeName("生活助理");
    await act(async () => createButton().click());
    await settle();
    expect(sent()).toBeDefined();
    expect(sent()).not.toHaveProperty("approvalRules");
  });

  it("r303: defaultProjectRole shows one line with the role; absent: no line", async () => {
    createOptions = () => withRules(null)().then((o) => ({ ...(o as object), defaultProjectRole: "confirmForYou" }));
    await render(h(CreateAssistant, { hosts: [host(true)], onCreated: () => {} }));
    const chip = $("[data-pa-default-role]")!;
    expect(chip.textContent).toBe("代你确认");
    const row = chip.closest("[data-setting-row]")!;
    expect(row.textContent).toContain("请求直接交给项目");
    expect(row.querySelector("[data-setting-info]")).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(container);
    createOptions = withRules(null);
    await render(h(CreateAssistant, { hosts: [host(true)], onCreated: () => {} }));
    expect($("[data-pa-default-role]")).toBeNull();
  });

  it("r303: 409 approval_rules_full says so with a link to the rules, and 重试 sends the same action id", async () => {
    createOptions = withRules({ defaults: DEFAULTS, expiry: { mode: "revoked" }, onlyCurrentProject: false, includeHighRiskVariants: false });
    createReply = () => Promise.reject(new Error("approval_rules_full: the rule store is full"));
    await render(h(CreateAssistant, { hosts: [host(true)], onCreated: () => {} }));
    typeName("生活助理");
    await act(async () => createButton().click());
    await settle();
    const alert = $('[data-pa-error="approval_rules_full"]')!;
    expect(alert.textContent).toContain("自动批准规则已满，先在设置里清理不用的规则再试");
    act(() => alert.querySelector<HTMLButtonElement>("[data-pa-rules-settings]")!.click());
    expect(openSettings).toHaveBeenCalledWith("collab", { anchor: "approvals.rules.settings" });
    const retry = [...container.querySelectorAll("button")].find((b) => b.textContent === "重试")!;
    expect(retry).toBeTruthy();
    await act(async () => retry.click());
    await settle();
    const ids = calls.filter((c) => c.method === "paCreate").map((c) => (c.args[0] as { actionId: string }).actionId);
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
    createReply = () => Promise.reject(new Error("forbidden: not in this test"));
  });

  it("r303: the 201 reply's rules seed the host's rules snapshot; a 202 (null) drops it to read again", async () => {
    const snap = await import("../src/renderer/src/lib/rulesSnapshot");
    const rule = { ruleId: "r1", revision: 1, enabled: true, subject: { type: "agent", cutexSessionId: "pa-s" }, projectId: null, kinds: ["browser_open"], constraints: {}, expiry: { mode: "revoked" }, highRiskKindsExplicit: [], createdAt: "", updatedAt: "", createdBy: "paCreationDefault", lastMatchedAt: null, expired: false };
    const pa = assistant();
    for (const [reply, expected] of [[{ revision: 4, rules: [rule] }, { revision: 4, rules: [{ ruleId: "r1" }] }], [null, null]] as const) {
      snap.rememberApprovalRules("a", { contractVersion: 1, hostId: "a", revision: 3, catalog: [], rules: [] });
      createOptions = withRules({ defaults: DEFAULTS, expiry: { mode: "revoked" }, onlyCurrentProject: false, includeHighRiskVariants: false });
      createReply = () => Promise.resolve({ ...view(pa, null), approvalRules: reply });
      act(() => root.unmount());
      root = createRoot(container);
      await render(h(CreateAssistant, { hosts: [host(true)], onCreated: () => {} }));
      typeName("生活助理");
      await act(async () => createButton().click());
      await settle();
      if (expected) expect(snap.cachedApprovalRules("a")).toMatchObject(expected);
      else expect(snap.cachedApprovalRules("a")).toBeNull();
    }
    createReply = () => Promise.reject(new Error("forbidden: not in this test"));
  });

  it("an older host: this app's rule, create-options never asked", async () => {
    await render(h(CreateAssistant, { hosts: [host(false)], onCreated: () => {} }));
    expect(calls).toEqual([]);
    expect($("[data-pa-some-unusable]")!.textContent).toContain("Claude 订阅");
    expect(container.textContent).toContain("claude · sonnet");
  });
});

describe("权限 card", () => {
  it("compatible, saved: says what the host reports in effect, and why not when the assistant itself can't act", async () => {
    await render(h(GrantsCard, { hostId: "a", hostLabel: "EVA", view: view(assistant(), details({ localDirectorRequests: detail(false, false, "session_inactive") })), readOnly: false }));
    const line = $("[data-pa-grants-effective]")!;
    expect(line.dataset.paGrantsSource).toBe("effective");
    expect(line.textContent).toContain("实际生效：收件箱");
    expect(line.textContent).toContain("会话没在运行");
  });
  it("an older host: never claims it is in effect", async () => {
    await render(h(GrantsCard, { hostId: "a", hostLabel: "EVA", view: view(assistant(), null), readOnly: false }));
    const line = $("[data-pa-grants-effective]")!;
    expect(line.dataset.paGrantsSource).toBe("atMost");
    expect(line.textContent).toContain("还不报告");
  });
});

const agenda = (extra: Partial<PaAgenda> = {}): PaAgenda => ({
  date: "2026-11-27", timezone: "Australia/Sydney", items: [], nextCursor: null,
  reminders: [{ alarmId: "al-1", at: "2026-11-27T06:00:00Z", message: "交周报", state: "pending" }], nextReminderCursor: null,
  schedules: [], nextScheduleCursor: null, projects: [], nextProjectCursor: null, dueRequests: [], nextDueCursor: null, calendar: null,
  ...extra,
}) as PaAgenda;

describe("今日", () => {
  it("compatible: the owner's zone is asked; unreadable sources say so instead of 「没有…」", async () => {
    const src = (status: string, reason: string | null = null) => ({ instanceId: "inst-a", timezone: "UTC", observedAt: status === "ready" ? "2026-11-27T00:00:00Z" : null, status, reason });
    agendaReply = () => Promise.resolve(agenda({
      displayTimezone: "Australia/Sydney", hostTimezone: "UTC", observedAt: "2026-11-27T00:00:00Z",
      sources: { requests: src("ready"), reminders: src("ready"), schedules: src("ready"), dueRequests: src("ready"), projects: src("unknown", "directory_unavailable"), calendar: src("disconnected", "calendar_disconnected") },
    }));
    await render(h(AgendaCard, { hostId: "a", view: view(assistant(), details()), host: host(true), refreshKey: 0, readOnly: false, onOpenRequest: () => {} }));
    expect(calls[0]!.args[1]).toMatchObject({ displayTimezone: "Australia/Sydney" });
    expect(container.textContent).toContain("按 Australia/Sydney 时间（主机在 UTC）");
    expect($('[data-pa-source="projects"]')!.dataset.paSourceStatus).toBe("unknown");
    expect(container.textContent).toContain("读不到（directory_unavailable）");
    expect(container.textContent).not.toContain("没有选定的项目");
    // Readable empty sources still say so.
    expect(container.textContent).toContain("今天没有");
  });

  it("a later failed read keeps what was read, marked old — never an empty day", async () => {
    agendaReply = () => Promise.resolve(agenda());
    await render(h(AgendaCard, { hostId: "a", view: view(assistant(), null), host: host(false), refreshKey: 0, readOnly: false, onOpenRequest: () => {} }));
    expect(calls[0]!.args[1]).not.toHaveProperty("displayTimezone");
    expect(container.textContent).toContain("交周报");
    agendaReply = () => Promise.reject(new Error("host_unreachable"));
    await render(h(AgendaCard, { hostId: "a", view: view(assistant(), null), host: host(false), refreshKey: 1, readOnly: false, onOpenRequest: () => {} }));
    expect($("[data-pa-agenda-stale]")).not.toBeNull();
    expect(container.textContent).toContain("交周报");
  });

  it("a first read that fails shows the error and no day at all", async () => {
    agendaReply = () => Promise.reject(new Error("host_unreachable"));
    await render(h(AgendaCard, { hostId: "a", view: view(assistant(), null), host: host(true), refreshKey: 0, readOnly: false, onOpenRequest: () => {} }));
    expect(container.textContent).toContain("未能读取议程");
    expect(container.textContent).not.toContain("今天没有");
  });
});

// @vitest-environment jsdom
// 极速 by account (owner 2026-12-21, cutex project-profile-ultrafast-policy-v1): in 项目 › 设置 › 可用账号 each allowed
// account (all of them without a limit) gets 跟随项目 / 从不 / 主管可选 / 总是; 跟随项目 names what it follows (the project's
// allow_director_ultrafast); the save sends the whole map of in-scope accounts. A host without the capability: no
// choices and no map in the write. The member receipts' `ultrafastPolicy` in words; the new refusal codes are known.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  features: new Set(["project-profile-scope-v1", "project-profile-ultrafast-policy-v1"]),
  allowDirector: false,
  value: { revision: 3, allowedProfileIds: ["gamma", "old-relay"], defaultProfileId: "gamma", outOfScopeMemberSessionIds: ["alden"] } as Record<string, unknown>,
  reads: 0, noList: false, pendingRead: null as Promise<unknown> | null,
  writes: [] as unknown[],
  writeResult: null as unknown,
  toasts: [] as string[],
  sidebar: { active: [{ cutexSessionId: "alden", displayName: "Alden" }], retired: [], hostRows: { alden: { projectId: "desktop" } } },
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), onEvent: () => () => {}, cleanIpcMessage: (m: string) => m, bridge: { on: () => () => {} } }));
vi.mock("../src/renderer/src/lib/hostLists", async (original) => ({
  ...(await original<object>()),
  hostApi: () => ({
    projectProfileScope: async () => (fx.reads++, fx.pendingRead ?? { ok: true, value: structuredClone(fx.value) }),
    projectRead: async (id: string) => ({ project_id: id, allow_director_ultrafast: fx.allowDirector }),
    setProjectProfileScope: async (_p: string, write: unknown) => (fx.writes.push(write), fx.writeResult ?? { ok: true, value: { ...(write as object), revision: 4, outOfScopeMemberSessionIds: [] } }),
  }),
}));
const profiles = [
  { id: "gamma", name: "gamma", cliKind: "codex" },
  { id: "pro", name: "pro", cliKind: "codex" },
];
vi.mock("../src/renderer/src/lib/profileSnapshot", async (original) => ({
  ...(await original<object>()),
  cachedProfileList: () => fx.noList ? null : ({ defaultProfile: "gamma", profiles }),
  loadProfileList: async () => { if (fx.noList) throw Error("GET /v2/profiles failed"); return { defaultProfile: "gamma", profiles }; },
  onProfileListChange: () => () => {},
}));
vi.mock("../src/renderer/src/components/ProfileAvatar", () => ({ ProfileAvatar: () => null }));
vi.mock("../src/renderer/src/lib/useHostScope", async (original) => ({ ...(await original<object>()), useHostData: () => ({ daemon: { kind: "connected" } }) }));
vi.mock("../src/renderer/src/lib/shelves", async (original) => ({ ...(await original<object>()), showShelfToast: (m: string) => fx.toasts.push(m) }));
vi.mock("../src/renderer/src/store", async (original) => ({
  ...(await original<object>()),
  featuresOf: () => fx.features,
  sidebarOf: () => fx.sidebar,
}));
vi.mock("../src/renderer/src/i18n", async (original) => ({
  ...(await original<object>()),
  useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key), locale: "en" }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { ProfileScopeEditor } = await import("../src/renderer/src/modules/profile-scope/Editor");
const { useProfileScopes } = await import("../src/renderer/src/lib/profileScope");

let root: Root | null = null;
let host: HTMLDivElement;
const q = <T extends HTMLElement = HTMLElement>(sel: string) => host.querySelector<T>(sel);
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });

beforeEach(() => {
  fx.features = new Set(["project-profile-scope-v1", "project-profile-ultrafast-policy-v1"]);
  fx.allowDirector = false;
  fx.value = { revision: 3, allowedProfileIds: ["gamma"], defaultProfileId: "gamma", outOfScopeMemberSessionIds: [], ultrafastPolicies: { gamma: "always" } };
  fx.reads = 0; fx.noList = false; fx.pendingRead=null;
  fx.sidebar.active = [{cutexSessionId:"alden",displayName:"Alden",profile:"old"}] as never;
  fx.writes = [];
  fx.writeResult = null;
  fx.toasts = [];
  useProfileScopes.setState({ reads: {} });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

const renderEditor = async () => {
  act(() => root!.render(h(ProfileScopeEditor, { hostId: "local", projectId: "desktop" } as never)));
  await flush();
};
const box = (id: string) => q(`[data-profile-scope-item="${id}"] [role="checkbox"], [data-profile-scope-item="${id}"] input[type="checkbox"], [data-profile-scope-item="${id}"] button`)!;
const save = () => q<HTMLButtonElement>("[data-profile-scope-save]")!;

const select = (id: string) => q<HTMLSelectElement>(`[data-profile-scope-ultrafast="${id}"] select`);
const choose = (el: HTMLSelectElement, v: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, v);
  el.dispatchEvent(new Event("change", { bubbles: true }));
});
const optionText = (el: HTMLSelectElement, v: string) => [...el.options].find((o) => o.value === v)?.textContent ?? null;

describe("极速 by account in 可用账号", () => {
  it("shows a choice on each allowed account, and 跟随项目 names the project's value", async () => {
    await renderEditor();
    expect(select("gamma")?.value).toBe("always");
    // pro is not ticked while the list limits: no choice.
    expect(select("pro")).toBeNull();
    expect(optionText(select("gamma")!, "")).toBe('profile-scope.ultrafast.followAs {"value":"profile-scope.ultrafast.never"}');
    expect(host.textContent).toContain("profile-scope.ultrafast.title");
  });

  // Owner 2026-12-31: under a 按账号的极速 row marked 下次启动生效 the ticks read as waiting for a restart too.
  it("the list hangs under 允许使用; 极速 is its column's title and alone carries 下次启动", async () => {
    await renderEditor();
    const rowsOf = [...host.querySelectorAll("[data-setting-row]")];
    const head = q("[data-profile-scope-ultrafast-head]")!;
    expect(rowsOf.map((r) => r.getAttribute("data-effect-timing"))).toEqual(["newAgents", "next", "newAgents"]);
    expect(rowsOf[1]).toBe(head);
    expect(head.closest("[data-list-aside]")).not.toBeNull();
    expect(head.innerHTML).toContain("profile-scope.ultrafast.hint");
    expect(head.innerHTML).toContain("profile-scope.ultrafast.info");
  });

  it("no column title when none of the accounts shown can have a choice", async () => {
    fx.value = { ...fx.value, allowedProfileIds: ["old-relay"], defaultProfileId: null, ultrafastPolicies: {} };
    await renderEditor();
    expect(q("[data-profile-scope-ultrafast-head]")).toBeNull();
    act(() => box("pro").click());
    expect(q("[data-profile-scope-ultrafast-head]")).not.toBeNull();
  });

  it("follows allow_director_ultrafast = true as 主管可选", async () => {
    fx.allowDirector = true;
    await renderEditor();
    expect(optionText(select("gamma")!, "")).toBe('profile-scope.ultrafast.followAs {"value":"profile-scope.ultrafast.director_optional"}');
  });

  it("without a limit every account has a choice", async () => {
    fx.value = { ...fx.value, allowedProfileIds: [], defaultProfileId: null, ultrafastPolicies: {} };
    await renderEditor();
    expect(select("gamma")?.value).toBe("");
    expect(select("pro")?.value).toBe("");
  });

  it("saves the whole map of in-scope accounts with the revision", async () => {
    await renderEditor();
    act(() => box("pro").click());
    await flush();
    choose(select("pro")!, "never");
    choose(select("gamma")!, "");
    await flush();
    await act(async () => save().click());
    await flush();
    expect(fx.writes).toEqual([{ expectedRevision: 3, allowedProfileIds: ["gamma", "pro"], defaultProfileId: "gamma", ultrafastPolicies: { pro: "never" } }]);
  });

  it("an account ticked off loses its own policy; what cutex keeps anyway leaves the map out", async () => {
    fx.value = { ...fx.value, allowedProfileIds: ["gamma", "pro"], ultrafastPolicies: { gamma: "always", pro: "director_optional" } };
    await renderEditor();
    act(() => box("pro").click());
    await flush();
    await act(async () => save().click());
    await flush();
    // cutex keeps the still-allowed accounts' policies when the map is left out (and drops pro's with its access).
    expect(fx.writes).toEqual([{ expectedRevision: 3, allowedProfileIds: ["gamma"], defaultProfileId: "gamma" }]);
  });

  it("a changed policy alone can be saved; changed back, nothing to save", async () => {
    await renderEditor();
    expect(save().getAttribute("aria-disabled") ?? String(save().disabled)).not.toBe("false");
    choose(select("gamma")!, "never");
    await flush();
    await act(async () => save().click());
    await flush();
    expect(fx.writes).toHaveLength(1);
  });

  it("a host without the capability shows no choice and sends no map", async () => {
    fx.features = new Set(["project-profile-scope-v1"]);
    await renderEditor();
    expect(select("gamma")).toBeNull();
    expect(host.textContent).not.toContain("profile-scope.ultrafast.title");
    act(() => box("pro").click());
    await flush();
    await act(async () => save().click());
    await flush();
    expect(fx.writes).toEqual([{ expectedRevision: 3, allowedProfileIds: ["gamma", "pro"], defaultProfileId: "gamma" }]);
  });
});

const scope = await import("@cutex-desktop/cutex-client/profileScope");
describe("cutex-client: ultrafastPolicies", () => {
  it("reads the map (missing: empty) and checks a write", () => {
    expect(scope.readProjectProfileScope({ revision: 1, ultrafastPolicies: { a: "always", b: "future_one" } })?.ultrafastPolicies).toEqual({ a: "always", b: "future_one" });
    expect(scope.readProjectProfileScope({ revision: 1 })?.ultrafastPolicies).toEqual({});
    expect(scope.readProjectProfileScope({ revision: 1, ultrafastPolicies: { a: 3 } })).toBeNull();
    const w = { expectedRevision: 2, allowedProfileIds: ["a"], defaultProfileId: null };
    expect(scope.checkProjectProfileScopeWrite({ ...w, ultrafastPolicies: { a: "never" } })).toEqual({ ...w, ultrafastPolicies: { a: "never" } });
    expect(scope.checkProjectProfileScopeWrite({ ...w, ultrafastPolicies: {} })).toEqual({ ...w, ultrafastPolicies: {} });
    expect(scope.checkProjectProfileScopeWrite(w)).toEqual(w);
    expect(scope.checkProjectProfileScopeWrite({ ...w, ultrafastPolicies: { a: "sometimes" } })).toBeNull();
    expect(scope.projectUltrafastPolicy(false)).toBe("never");
    expect(scope.projectUltrafastPolicy(true)).toBe("director_optional");
  });
});

const { ultrafastReceiptText, ultrafastReceiptOf } = await import("../src/renderer/src/lib/ultrafastReceipt");
const { toolErrorCode } = await import("@cutex-desktop/cutex-client/toolRows");
const { taskToolRow } = await import("../src/renderer/src/lib/taskRows");
describe("member receipts' ultrafastPolicy", () => {
  const t = (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key);
  const r = (applied: boolean, reason?: string) => ({ policy: "always", source: "profile", applied, reason: reason ?? null });
  it("words for applied and each named reason; any other reason as its code", () => {
    expect(ultrafastReceiptText(t as never, r(true))).toBe('taskrow.ultrafast.applied {"policy":"taskrow.ultrafast.policy.always","source":"taskrow.ultrafast.source.profile"}');
    for (const code of ["service_tier_unavailable", "service_tier_unverified", "service_tier_update_unconfirmed"]) {
      expect(ultrafastReceiptText(t as never, r(false, code))).toContain(`"reason":"taskrow.ultrafast.reason.${code}"`);
    }
    expect(ultrafastReceiptText(t as never, r(false, "tier_gone_somewhere"))).toContain('"reason":"tier_gone_somewhere"');
    expect(ultrafastReceiptText(t as never, { policy: "later", source: "elsewhere", applied: true, reason: null })).toBe('taskrow.ultrafast.applied {"policy":"later","source":"elsewhere"}');
  });
  it("is read from a cutex tool result's top level (agent_create row and plain rows)", () => {
    const item = { type: "mcpToolCall", server: "cutex", tool: "agent_create", status: "completed", arguments: { name: "kai" },
      result: { structuredContent: { ok: true, ultrafastPolicy: { policy: "always", source: "profile", applied: false, reason: "service_tier_unverified" } } } };
    expect(ultrafastReceiptOf(item as never)).toEqual({ policy: "always", source: "profile", applied: false, reason: "service_tier_unverified" });
    expect(taskToolRow(item as never)?.ultrafast).toEqual({ policy: "always", source: "profile", applied: false, reason: "service_tier_unverified" });
    expect(ultrafastReceiptOf({ ...item, server: "other" } as never)).toBeNull();
  });
  it("the new refusal codes have words", () => {
    for (const code of ["project_profile_ultrafast_policy_not_allowed", "project_profile_ultrafast_required", "director_ultrafast_disabled", "service_tier_unavailable"]) expect(toolErrorCode(code, null)?.code).toBe(code);
  });
});

// Review of 9295a19fb (astra-review, backend 145b139a): its probes as regression tests.
describe("review 9295a19fb: drafts", () => {
  const two = () => { fx.value = { ...fx.value, defaultProfileId: null, allowedProfileIds: ["gamma", "pro"], ultrafastPolicies: { gamma: "always", pro: "never" } }; };
  const saveNow = async () => { await act(async () => save().click()); await flush(); };

  it("P1-1: ticking off every account clears their policies (an empty list allows all, so they must not come back)", async () => {
    two();
    await renderEditor();
    for (const id of ["pro", "gamma"]) { act(() => box(id).click()); await flush(); }
    await saveNow();
    expect(fx.writes).toEqual([{ expectedRevision: 3, allowedProfileIds: [], defaultProfileId: null, ultrafastPolicies: {} }]);
  });

  it("P1-1: ticked off and on again, the account follows the project", async () => {
    two();
    await renderEditor();
    for (const id of ["pro", "pro"]) { act(() => box(id).click()); await flush(); }
    expect(select("pro")?.value).toBe("");
    await saveNow();
    expect(fx.writes).toEqual([{ expectedRevision: 3, allowedProfileIds: ["gamma", "pro"], defaultProfileId: null, ultrafastPolicies: { gamma: "always" } }]);
  });

  it("P1-1: back to no limit, every account can be chosen again; 撤销修改 brings the saved policies back", async () => {
    two();
    await renderEditor();
    for (const id of ["pro", "gamma"]) { act(() => box(id).click()); await flush(); }
    expect(select("gamma")?.value).toBe("");
    choose(select("pro")!, "always");
    await flush();
    expect(select("pro")?.value).toBe("always");
    act(() => [...host.querySelectorAll("button")].find((b) => b.textContent === "profile-scope.discard")!.click());
    await flush();
    expect(select("gamma")?.value).toBe("always");
    expect(select("pro")?.value).toBe("never");
  });

  it("P1-1: setting an account back to follow sends the map without it", async () => {
    await renderEditor();
    choose(select("gamma")!, "");
    await flush();
    await saveNow();
    expect(fx.writes).toEqual([{ expectedRevision: 3, allowedProfileIds: ["gamma"], defaultProfileId: "gamma", ultrafastPolicies: {} }]);
  });

  it("P1-2: a newer host's policy: nothing to save untouched; another change leaves the map out so it stays", async () => {
    fx.value = { ...fx.value, ultrafastPolicies: { gamma: "future_mode" } };
    await renderEditor();
    expect(select("gamma")?.value).toBe("future_mode");
    await saveNow();
    expect(fx.writes).toEqual([]);
    act(() => box("pro").click());
    await flush();
    await saveNow();
    expect(fx.writes).toEqual([{ expectedRevision: 3, allowedProfileIds: ["gamma", "pro"], defaultProfileId: "gamma" }]);
  });

  it("P1-2: a policy change that needs the whole map waits, naming the account and its value, until it is changed", async () => {
    fx.value = { ...fx.value, ultrafastPolicies: { gamma: "future_mode" } };
    await renderEditor();
    act(() => box("pro").click());
    await flush();
    choose(select("pro")!, "always");
    await flush();
    await saveNow();
    expect(fx.writes).toEqual([]);
    expect(save().getAttribute("data-tip") ?? save().getAttribute("title") ?? host.textContent).toContain("profile-scope.reason.unknownPolicy");
    choose(select("gamma")!, "never");
    await flush();
    await saveNow();
    expect(fx.writes).toEqual([{ expectedRevision: 3, allowedProfileIds: ["gamma", "pro"], defaultProfileId: "gamma", ultrafastPolicies: { gamma: "never", pro: "always" } }]);
  });

  it("an unknown save refusal keeps its code", async () => {
    fx.writeResult = { ok: false, code: "future_host_error", message: "save refused" };
    await renderEditor();
    choose(select("gamma")!, "never");
    await flush();
    await saveNow();
    expect(fx.toasts.join("")).toContain("future_host_error");
  });
});

describe("review 9295a19fb: receipts inside an action receipt (P2-3)", () => {
  const receipt = { policy: "always", source: "profile", applied: false, reason: "service_tier_unverified" };
  const envelope = (over: Record<string, unknown> = {}) => ({ schema: "cutex.tool-action-receipt.v1", ok: true, action_id: "test-id", tool: "agent_create", status: "completed", outcomeUnknown: false,
    result: { action_id: "test-id", outcome: { status: "complete", receipt: { result: { agent: { name: "kai" } } } }, ultrafastPolicy: receipt }, ...over });
  const wire = (body: unknown, text: boolean) => (text ? { content: [{ type: "text", text: JSON.stringify(body) }] } : { structuredContent: body });
  const call = (tool: string, args: Record<string, unknown>, body: unknown, text = false) => ({ type: "mcpToolCall", server: "cutex", tool, status: "completed", arguments: args, result: wire(body, text) }) as never;

  it("an agent_create answered later (async-v1) and action_status about it", async () => {
    const { standardToolRow } = await import("../src/renderer/src/lib/standardToolRows");
    for (const text of [false, true]) {
      const created = call("agent_create", { name: "kai", action_id: "test-id" }, envelope(), text);
      expect(taskToolRow(created)?.ultrafast).toEqual(receipt);
      const status = call("action_status", { tool: "agent_create", action_id: "test-id" }, envelope(), text);
      expect(standardToolRow(status)?.state).toBe("completed");
      expect(ultrafastReceiptOf(status)).toEqual(receipt);
    }
  });
  it("direct results of every member tool", () => {
    for (const tool of ["agent_create", "member_replace", "member_runtime", "member_settings"]) expect(ultrafastReceiptOf(call(tool, { name: "kai" }, { ok: true, ultrafastPolicy: receipt }, true))).toEqual(receipt);
  });
  it("another call's envelope, an unfinished one, or none: no receipt", () => {
    expect(ultrafastReceiptOf(call("action_status", { tool: "agent_create", action_id: "other" }, envelope()))).toBeNull();
    expect(ultrafastReceiptOf(call("action_status", { tool: "member_replace", action_id: "test-id" }, envelope()))).toBeNull();
    expect(taskToolRow(call("agent_create", { name: "kai", action_id: "other" }, envelope()))?.ultrafast).toBeUndefined();
    expect(ultrafastReceiptOf(call("action_status", { tool: "agent_create", action_id: "test-id" }, envelope({ status: "running", result: undefined })))).toBeNull();
    expect(ultrafastReceiptOf(call("action_status", { tool: "agent_create", action_id: "test-id" }, envelope({ schema: "other" })))).toBeNull();
    expect(ultrafastReceiptOf({ type: "mcpToolCall", server: "cutex", tool: "agent_create", status: "completed", arguments: { action_id: "test-id" } } as never)).toBeNull();
  });
});

describe("review 9295a19fb: 未开启 only when not offered (P2-4)", () => {
  const t = (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key);
  const r = (reason: string | null) => ({ policy: "always", source: "profile", applied: false, reason });
  it("unavailable: 未开启; unverified / update unconfirmed: 未确认; another reason: its code alone", () => {
    expect(ultrafastReceiptText(t as never, r("service_tier_unavailable"))).toMatch(/^taskrow\.ultrafast\.notApplied /);
    expect(ultrafastReceiptText(t as never, r("service_tier_unverified"))).toMatch(/^taskrow\.ultrafast\.unconfirmed .*service_tier_unverified/);
    expect(ultrafastReceiptText(t as never, r("service_tier_update_unconfirmed"))).toMatch(/^taskrow\.ultrafast\.unconfirmed .*service_tier_update_unconfirmed/);
    expect(ultrafastReceiptText(t as never, r("tier_gone_somewhere"))).toBe('taskrow.ultrafast.other {"policy":"taskrow.ultrafast.policy.always","source":"taskrow.ultrafast.source.profile","reason":"tier_gone_somewhere"}');
  });
});

// Review of dbbf41ac3 (astra-review round 2): its probes as regression tests.
describe("review dbbf41ac3: from no limit, the order of ticks does not matter (P1)", () => {
  const saveNow = async () => { await act(async () => save().click()); await flush(); };
  const open = (policies: Record<string, string>) => { fx.value = { ...fx.value, allowedProfileIds: [], defaultProfileId: null, ultrafastPolicies: policies }; };

  it.each([["gamma", "pro", "future_mode"], ["pro", "gamma", "future_mode"], ["gamma", "pro", "always"], ["pro", "gamma", "always"]])("pro's policy stays when %s then %s are ticked (%s)", async (first, second, policy) => {
    open({ pro: policy });
    await renderEditor();
    expect(select("pro")?.value).toBe(policy);
    for (const id of [first, second]) { act(() => box(id).click()); await flush(); }
    expect(select("pro")?.value).toBe(policy);
    await saveNow();
    // The same list either way: cutex keeps pro's own when the map is left out.
    expect(fx.writes).toEqual([{ expectedRevision: 3, allowedProfileIds: [first, second], defaultProfileId: null }]);
  });

  it("ticking only another account leaves pro out of the list (cutex drops its own with it)", async () => {
    open({ pro: "always" });
    await renderEditor();
    act(() => box("gamma").click());
    await flush();
    await saveNow();
    expect(fx.writes).toEqual([{ expectedRevision: 3, allowedProfileIds: ["gamma"], defaultProfileId: null }]);
  });

  it("an unknown policy on an account kept in the list, another ticked off: the map is left out", async () => {
    fx.value = { ...fx.value, allowedProfileIds: ["gamma", "pro"], ultrafastPolicies: { gamma: "future_mode", pro: "always" } };
    await renderEditor();
    act(() => box("pro").click());
    await flush();
    await saveNow();
    expect(fx.writes).toEqual([{ expectedRevision: 3, allowedProfileIds: ["gamma"], defaultProfileId: "gamma" }]);
  });

  it("the only account with an unknown policy ticked off: an explicit empty map", async () => {
    fx.value = { ...fx.value, defaultProfileId: null, ultrafastPolicies: { gamma: "future_mode" } };
    await renderEditor();
    act(() => box("gamma").click());
    await flush();
    await saveNow();
    expect(fx.writes).toEqual([{ expectedRevision: 3, allowedProfileIds: [], defaultProfileId: null, ultrafastPolicies: {} }]);
  });
});

describe("review dbbf41ac3: agent_create without action_id (P2)", () => {
  const receipt = { policy: "always", source: "profile", applied: false, reason: "service_tier_unverified" };
  const envelope = (over: Record<string, unknown> = {}, inner: Record<string, unknown> = {}) => ({ schema: "cutex.tool-action-receipt.v1", ok: true, action_id: "test-id", tool: "agent_create", status: "completed", outcomeUnknown: false,
    result: { action_id: "test-id", outcome: { status: "complete", receipt: { result: { agent: { name: "kai" } } } }, ultrafastPolicy: receipt, ...inner }, ...over });
  const wire = (body: unknown, text: boolean) => (text ? { content: [{ type: "text", text: JSON.stringify(body) }] } : { structuredContent: body });
  const call = (tool: string, args: Record<string, unknown>, body: unknown, text = false) => ({ type: "mcpToolCall", server: "cutex", tool, status: "completed", arguments: args, result: wire(body, text) }) as never;

  it("the id cutex filled in: the call's own envelope", () => {
    for (const text of [true, false]) {
      const created = call("agent_create", { name: "kai" }, envelope(), text);
      expect(taskToolRow(created)?.ultrafast).toEqual(receipt);
      expect(ultrafastReceiptOf(created)).toEqual(receipt);
    }
  });
  it("still refused: another tool's envelope, ids that disagree, an explicit id that differs, no id, action_status without an id", () => {
    expect(ultrafastReceiptOf(call("agent_create", { name: "kai" }, envelope({ tool: "member_replace" })))).toBeNull();
    expect(ultrafastReceiptOf(call("agent_create", { name: "kai" }, envelope({}, { action_id: "other" })))).toBeNull();
    expect(ultrafastReceiptOf(call("agent_create", { name: "kai", action_id: "mine" }, envelope()))).toBeNull();
    expect(ultrafastReceiptOf(call("agent_create", { name: "kai" }, envelope({ action_id: "" }, { action_id: "" })))).toBeNull();
    expect(ultrafastReceiptOf(call("action_status", { tool: "agent_create" }, envelope()))).toBeNull();
    expect(ultrafastReceiptOf(call("member_replace", { name: "kai" }, envelope({ tool: "member_replace" })))).toBeNull();
    for (const tool of ["member_replace", "member_runtime"]) expect(ultrafastReceiptOf(call("action_status", { tool, action_id: "test-id" }, envelope({ tool })))).toEqual(receipt);
  });
});

// @vitest-environment jsdom
// 开始使用 (onboarding v3, owner 2026-11-26): the three steps on screen (modules/start/StartCard) for each way in —
// this computer (not installed), SSH remote, a token — a host without a Profile, several Profiles, and someone
// already set up going straight to sending; then 接下来可以试试 (modules/start/TryNext) on the agent it wrote to.
import { APP_NAME } from "../src/shared/brand";
import { act, createElement as h } from "react";
import type { MenuAction } from "../src/renderer/src/lib/contextMenu";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => {
  const state = {
    daemon: { kind: "connected", baseUrl: "http://127.0.0.1:1" } as { kind: string; baseUrl: string; setup?: string; status?: number; message?: string },
    hosts: { active: "local", hosts: [{ id: "local", label: "This computer", kind: "local" }] } as unknown,
    features: new Set<string>(),
    sidebar: { hostRows: {} as Record<string, { projectId: string }>, active: [] as { cutexSessionId: string; displayName: string }[], retired: [] as unknown[], projects: { projects: [] as unknown[] } },
    openSettings: vi.fn(),
    openPage: vi.fn(),
    openAgent: vi.fn(async () => {}),
    refreshHostSidebar: vi.fn(async () => {}),
    sessionAction: vi.fn(async () => {}),
  };
  return {
    state,
    hostSidebar: vi.fn((_host: string) => state.sidebar),
    profiles: null as null | { defaultProfile: string | null; profiles: unknown[] },
    /** What the host returns on the next read (null: the cached list). */
    remote: null as null | { defaultProfile: string | null; profiles: unknown[] },
    api: {
      createAgent: vi.fn(async (_request: unknown) => ({ cutexSessionId: "new-1" })),
      submit: vi.fn(async () => {}),
      openExternal: vi.fn(),
      reconnectHost: vi.fn(),
      profileModels: vi.fn(async () => ({ models: [{ id: "m-a" }, { id: "m-hidden", visibility: "hide" }], discoverySupported: true })),
      discoverModels: vi.fn(async () => ({ models: [] })),
    },
    listeners: new Set<() => void>(),
  };
});

vi.mock("../src/renderer/src/store", () => ({
  sidebarOf: (_state: unknown, hostId: string) => fx.hostSidebar(hostId),
  featuresOf: () => fx.state.features,
  useApp: Object.assign((select: (s: typeof fx.state) => unknown) => select(fx.state), { getState: () => fx.state }),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: fx.api, apiFor: () => fx.api, bridge: {} }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ openMenuFrom: vi.fn() }));
vi.mock("../src/renderer/src/i18n", () => ({ translate: (key: string) => key, useI18n: () => ({ t: (key: string, v?: Record<string, unknown>) => (v?.code ? `${key}:${v.code}` : v?.name ? `${key}:${v.name}` : key), locale: "zh-CN" }) }));
// The cached list and its listeners, as lib/profileSnapshot (a read stores what the host returned and tells them).
vi.mock("../src/renderer/src/lib/profileSnapshot", () => ({
  cachedProfileList: () => fx.profiles,
  loadProfileList: vi.fn(async () => {
    if (fx.remote) {
      fx.profiles = fx.remote;
      fx.listeners.forEach((l) => l());
    }
    return fx.profiles;
  }),
  onProfileListChange: (l: () => void) => {
    fx.listeners.add(l);
    return () => void fx.listeners.delete(l);
  },
}));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ setViewScope: vi.fn() }));
vi.mock("../src/renderer/src/lib/hosts", () => ({
  hasNoHost: (hosts: { hosts: unknown[] } | null) => !hosts || hosts.hosts.length === 0,
  hasLocalHost: (hosts: { hosts: { kind: string }[] } | null) => !!hosts?.hosts.some((x) => x.kind === "local"),
}));
vi.mock("../src/renderer/src/lib/composerDrafts", () => ({ insertComposerDraft: vi.fn() }));
vi.mock("../src/renderer/src/lib/sideOpen", () => ({ openSide: vi.fn(() => ({ status: "opened" })) }));
vi.mock("../src/renderer/src/lib/guides", () => ({ replayGuide: vi.fn() }));
vi.mock("../src/renderer/src/lib/conversationScope", () => ({ useConvHost: () => "local" }));
vi.mock("../src/renderer/src/components/settings/ConnectionSettings", () => ({ AddHostForm: () => h("div", { "data-add-host-form": "" }) }));
vi.mock("../src/renderer/src/components/settings/HostTokenImport", () => ({ TokenImportForm: () => h("div", { "data-token-form": "" }) }));
vi.mock("../src/renderer/src/modules/start/CustomizePanel", () => ({ CustomizePanel: () => h("div", { "data-customize-panel": "" }) }));
vi.mock("../src/renderer/src/components/OnboardingClaudeRuntime", () => ({ OnboardingClaudeRuntime: () => h("div", { "data-claude-runtime": "" }) }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Section: ({ children }: { children: React.ReactNode }) => h("section", null, children),
  SettingRow: ({ hint, children }: { hint: string; children: React.ReactNode }) => h("div", null, hint, children),
  Button: ({ children, onClick, disabled, primary: _p, ...rest }: { children?: React.ReactNode; onClick?: () => void; disabled?: boolean; primary?: boolean }) => h("button", { type: "button", onClick, disabled, ...rest }, children),
  TextInput: ({ value, onChange, label }: { value: string; onChange(v: string): void; label: string }) => h("input", { "aria-label": label, value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }),
  Select: ({ value, onChange, label, options }: { value: string; onChange(v: string): void; label: string; options: { value: string; label: string }[] }) =>
    h("select", { "aria-label": label, value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }, options.map((o) => h("option", { key: o.value, value: o.value }, o.label))),
  TextArea: ({ value, onChange, label }: { value: string; onChange(v: string): void; label: string }) => h("textarea", { "aria-label": label, value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useRetainedCreate, useUnresolvedCreate, useFirstAgentRecovery, recoveryFor } = await import("../src/renderer/src/lib/firstAgent");
const { StartCard } = await import("../src/renderer/src/modules/start/StartCard");
const { StartHelpSection } = await import("../src/renderer/src/modules/start/HelpSection");
const { TryNextCard } = await import("../src/renderer/src/modules/start/TryNext");
const { noteAppLaunch, getStartState, noteFirstAgent, noteFirstReply, reopenTryNext, reloadStartState } = await import("../src/renderer/src/modules/start/state");
const { openMenuFrom } = await import("../src/renderer/src/lib/contextMenu");
const { useSettingsDraft } = await import("../src/renderer/src/lib/settingsDrafts");
const { closeSettingsShelf, openSettingsShelf, useSettingsShelf } = await import("../src/renderer/src/lib/settingsShelf");
const profilesChanged = (list: { defaultProfile: string | null; profiles: unknown[] }) => act(() => {
  fx.profiles = list;
  fx.listeners.forEach((l) => l());
});

const profile = (name: string, over: object = {}) => ({ id: name, name, isDefault: false, cliKind: "codex", authKind: "apiKey", authPresent: true, model: "gpt-test", ...over });
const fillFirstMessage = (value = "你好") => act(() => {
  const text = q<HTMLTextAreaElement>("textarea")!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(text, value);
  text.dispatchEvent(new Event("input", { bubbles: true }));
});
let root: Root;
let div: HTMLDivElement;
const q = <T extends Element = HTMLElement>(sel: string) => div.querySelector<T>(sel);
const button = (label: string) => [...div.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLButtonElement | undefined;
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

async function mount(el: React.ReactElement) {
  act(() => root.render(el));
  await flush();
}

beforeEach(() => {
  useUnresolvedCreate.setState({}, true);
  useRetainedCreate.setState({}, true);
  useFirstAgentRecovery.setState({}, true);
  localStorage.clear();
  reloadStartState();
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
  fx.state.daemon = { kind: "connected", baseUrl: "http://127.0.0.1:1" };
  fx.state.hosts = { active: "local", hosts: [{ id: "local", label: "This computer", kind: "local" }] };
  fx.state.features = new Set();
  fx.state.sidebar = { hostRows: {}, active: [], retired: [], projects: { projects: [] } };
  fx.profiles = { defaultProfile: null, profiles: [profile("work")] };
  fx.remote = null;
  fx.hostSidebar.mockImplementation(() => fx.state.sidebar);
  vi.clearAllMocks();
  closeSettingsShelf();
});
afterEach(() => {
  act(() => root.unmount());
  div.remove();
});

describe("sample project availability in Help", () => {
  it.each([
    ["disconnected", false, "start.sample.offline", true],
    ["disconnected", true, "start.sample.offline", true],
    ["connected", false, "start.sample.unsupported", true],
    ["connected", true, "start.sample.cost", false],
  ] as const)("explains %s with scratch support %s", async (kind, scratch, expected, disabled) => {
    fx.state.daemon.kind = kind;
    if (scratch) fx.state.features.add("human-agent-scratch-cwd");
    await mount(h(StartHelpSection));
    const row = q("[data-help-sample]")!;
    expect(row.querySelector("button")?.disabled).toBe(disabled);
    expect(row.textContent).toContain(expected);
    if (disabled) expect(row.textContent).not.toContain("start.sample.cost");
    expect(fx.api.createAgent).not.toHaveBeenCalled();
  });
});

describe("开始使用: step 1 (connect a host)", () => {
  it("this computer without cutex: the install steps with retry and the guide", async () => {
    fx.state.daemon = { kind: "unreachable", baseUrl: "http://127.0.0.1:1", setup: "notInstalled" };
    await mount(h(StartCard));
    expect(q("[data-start-card]")?.dataset.startAt).toBe("host");
    expect(q("[data-start-host-panel]")?.dataset.startHostPanel).toBe("local");
    expect(div.textContent).toContain("firstRun.notInstalled.step1");
    act(() => button("firstRun.retry")!.click());
    expect(fx.api.reconnectHost).toHaveBeenCalled();
  });

  it("SSH remote and a token each open their real form; without a local host SSH is preselected", async () => {
    fx.state.hosts = { active: "local", hosts: [] };
    await mount(h(StartCard));
    // P1-9 shared choice card: a choice that cannot be picked says why (ReasonButton), and a press does not pick it.
    const local = q<HTMLButtonElement>("[data-start-host=local]")!;
    expect(local.getAttribute("aria-disabled")).toBe("true");
    expect(local.getAttribute("data-tip")).toBeTruthy();
    act(() => local.click());
    expect(local.getAttribute("aria-checked")).toBe("false");
    expect(q("[data-add-host-form]")).toBeTruthy();
    act(() => q("[data-start-host=token]")!.click());
    expect(q("[data-token-form]")).toBeTruthy();
    expect(q("[data-add-host-form]")).toBeNull();
  });
});

describe("开始使用: step 2 (a Profile)", () => {
  it("no Profile: the three kinds and 继续 opens Settings → Profile's new form on the picked kind", async () => {
    fx.profiles = { defaultProfile: null, profiles: [] };
    await mount(h(StartCard));
    expect(q("[data-start-card]")?.dataset.startAt).toBe("profile");
    expect([...div.querySelectorAll("[data-start-profile-kind]")].map((b) => b.getAttribute("data-start-profile-kind"))).toEqual(["chatgpt", "claude", "apiKey"]);
    // Claude setup is shown (and read) only once Claude is picked.
    expect(q("[data-claude-runtime]")).toBeNull();
    act(() => q("[data-start-profile-kind=claude]")!.click());
    expect(q("[data-claude-runtime]")).toBeTruthy();
    act(() => q("[data-start-profile-kind=apiKey]")!.click());
    expect(q("[data-claude-runtime]")).toBeNull();
    act(() => q("[data-start-profile-kind=claude]")!.click());
    act(() => button("start.profile.continue")!.click());
    // The pick opens the 添加 form on it.
    expect(fx.state.openSettings).toHaveBeenCalledWith("profiles", { create: true, createKind: "claude", simple: true });
  });

  it("several that run: pick one, 用 it, then the message step; one without its key says what it needs", async () => {
    fx.profiles = { defaultProfile: "a", profiles: [profile("a"), profile("b"), profile("k", { authPresent: false })] };
    await mount(h(StartCard));
    expect(q("[data-start-card]")?.dataset.startAt).toBe("profile");
    expect(q("[data-start-profile-needs=key]")).toBeTruthy();
    act(() => q("[data-start-profile=b]")!.click());
    act(() => button("start.profile.use:b")!.click());
    expect(q("[data-start-card]")?.dataset.startAt).toBe("message");
    expect(q("[data-start-step='2']")?.textContent).toContain("start.profile.done:b");
  });
});

describe("开始使用 follows the host's Profile list (moved from the old first-run card, ab2c4db88)", () => {
  it("a Profile made in Settings moves the card on to sending", async () => {
    fx.profiles = { defaultProfile: null, profiles: [] };
    await mount(h(StartCard));
    expect(q("[data-start-card]")?.dataset.startAt).toBe("profile");
    profilesChanged({ defaultProfile: null, profiles: [profile("Audit")] });
    expect(q("[data-start-card]")?.dataset.startAt).toBe("message");
    expect(q("[data-start-step='2']")?.textContent).toContain("start.profile.done:Audit");
  });

  it("only a signed-out one: 去登录 opens it in Settings; signing in there and closing Settings reads the list again", async () => {
    fx.profiles = { defaultProfile: null, profiles: [profile("Chat", { authKind: "chatgpt", authPresent: false })] };
    await mount(h(StartCard));
    expect(q("[data-start-profile-needs=login]")).toBeTruthy();
    act(() => button("start.profile.login")!.click());
    expect(fx.state.openSettings).toHaveBeenCalledWith("profiles", { profile: "Chat", anchor: "account" });
    act(() => openSettingsShelf({ tab: "profiles" }));
    await flush();
    fx.remote = { defaultProfile: null, profiles: [profile("Chat", { authKind: "chatgpt", authPresent: true })] };
    act(() => closeSettingsShelf());
    await flush();
    expect(q("[data-start-card]")?.dataset.startAt).toBe("message");
  });

  it.each([false, true])("更多选项 opens just the new-agent page with the selected Profile (Settings open: %s)", async (open) => {
    fx.profiles = { defaultProfile: null, profiles: [profile("work", { id: "id-work" })] };
    await mount(h(StartCard));
    if (open) act(() => openSettingsShelf({ tab: "profiles" }));
    act(() => button("start.message.more")!.click());
    expect(fx.state.openPage).toHaveBeenCalledWith("agent-config.newAgent", { host: "local", profile: "id-work" });
    expect(fx.state.openSettings).not.toHaveBeenCalled();
    expect(useSettingsShelf.getState().open).toBe(false);
  });

  it("更多选项 waits for the Settings draft decision, preserving both edits on cancel", async () => {
    const draft = { dirty: true, save: vi.fn(async () => true), discard: vi.fn() };
    function WithDraft() {
      useSettingsDraft(draft);
      return h(StartCard);
    }
    await mount(h(WithDraft));
    fillFirstMessage();
    act(() => openSettingsShelf({ tab: "profiles" }));
    const choose = (label: string) => {
      const more = button("start.message.more")!;
      act(() => more.click());
      const [anchor, items] = vi.mocked(openMenuFrom).mock.calls.at(-1)!;
      expect(anchor).toBe(more);
      const action = items.find((item): item is MenuAction => typeof item === "object" && item?.label === label);
      act(() => { void action!.onSelect(); });
    };
    choose("settings.drafts.cancel");
    expect(useSettingsShelf.getState().open).toBe(true);
    expect(draft.discard).not.toHaveBeenCalled();
    expect(draft.save).not.toHaveBeenCalled();
    expect(fx.state.openPage).not.toHaveBeenCalled();
    expect(q<HTMLTextAreaElement>("textarea")!.value).toBe("你好");
    choose("settings.drafts.discardGo");
    expect(draft.discard).toHaveBeenCalledOnce();
    expect(useSettingsShelf.getState().open).toBe(false);
    expect(fx.state.openPage).toHaveBeenCalledOnce();
  });
});

describe("开始使用: step 3 (the first message)", () => {
  it("starts empty, blocks blank messages, and sends only what the user wrote", async () => {
    fx.state.features = new Set(["human-agent-scratch-cwd", "human-create-agent"]);
    fx.profiles = { defaultProfile: "custom", profiles: [profile("custom")] };
    await mount(h(StartCard));
    expect(q("[data-start-card]")?.dataset.startAt).toBe("message");
    expect(div.textContent).toContain("start.card.lead");
    expect(div.textContent).toContain(`start.message.note:${APP_NAME}-1`);
    expect(q<HTMLTextAreaElement>("textarea")!.value).toBe("");
    expect(q("[data-start-send-reason]")?.textContent).toBe("start.message.needsText");
    fillFirstMessage("   ");
    expect(q("[data-start-send]")?.getAttribute("aria-disabled")).toBe("true");
    await act(async () => button("start.message.send")!.click());
    expect(fx.api.createAgent).not.toHaveBeenCalled();
    expect(fx.api.submit).not.toHaveBeenCalled();
    fillFirstMessage();
    await act(async () => button("start.message.send")!.click());
    await flush();
    expect(fx.api.createAgent).toHaveBeenCalledWith({ requestId: expect.any(String), name: `${APP_NAME}-1`, cwd: undefined, profile: "custom", start: false });
    expect(fx.state.sessionAction).toHaveBeenCalledWith("new-1", "cutex/runtime/online", { openVisibleTerminal: false }, "local");
    expect(fx.api.submit).toHaveBeenCalledWith("new-1", "你好", "auto", false, expect.objectContaining({ extra: [] }));
    expect(getStartState().agent).toEqual({ hostId: "local", sessionId: "new-1" });
    expect(fx.state.openAgent).toHaveBeenCalledWith("new-1", "local");
  });

  it("a host without a scratch workspace needs a folder first: 发送 says why on hover and below, and does nothing", async () => {
    await mount(h(StartCard));
    fillFirstMessage();
    expect(q("[data-start-send]")?.getAttribute("aria-disabled")).toBe("true");
    expect(q("[data-start-send]")?.getAttribute("data-tip")).toBe("start.message.needsFolder");
    expect(q("[data-start-send-reason]")?.textContent).toBe("start.message.needsFolder");
    await act(async () => button("start.message.send")!.click());
    expect(fx.api.createAgent).not.toHaveBeenCalled();
  });
});

describe("开始使用 checklist (owner 2026-12-09)", () => {
  it("cutex runs but refuses the token: says so with the raw code, and 重新连接 / 主机设置", async () => {
    fx.state.daemon = { kind: "error", baseUrl: "http://127.0.0.1:1", status: 401, message: "unauthorized: valid cutex management authentication is required" };
    await mount(h(StartCard));
    expect(q("[data-start-card]")?.dataset.startAt).toBe("host");
    expect(q("[data-start-unauthorized]")?.textContent).toContain("start.host.unauthorized.body");
    act(() => q<HTMLButtonElement>("[data-start-unauthorized] button")!.click());
    expect(fx.api.reconnectHost).toHaveBeenCalled();
    act(() => button("firstRun.hostSettings")!.click());
    expect(fx.state.openSettings).toHaveBeenCalledWith("hosts");
  });

  it("Help opens the message directly and keeps project setup separate", async () => {
    await mount(h(StartCard));
    expect(q("[data-start-begin]")).toBeNull();
    expect(q("textarea")).toBeTruthy();
    expect(fx.state.openPage).not.toHaveBeenCalled();
    expect(q("[data-start-progress]")?.textContent).toBe("start.card.progress");
  });

  it("a Profile without a model: the model is chosen here (hidden ones left out) and sent for this agent only", async () => {
    fx.state.features = new Set(["human-agent-scratch-cwd", "human-create-agent"]);
    fx.profiles = { defaultProfile: null, profiles: [profile("work", { model: null })] };
    await mount(h(StartCard));
    fillFirstMessage();
    await flush();
    const select = q<HTMLSelectElement>("[data-start-model] select")!;
    expect([...select.options].map((o) => o.value)).toEqual(["m-a"]);
    expect(div.textContent).not.toContain("留空");
    await act(async () => button("start.message.send")!.click());
    await flush();
    expect(fx.api.createAgent).toHaveBeenCalledWith(expect.objectContaining({ profile: "work", launch: { model: "m-a" } }));
  });

  it("no model list: a typed name, and 发送 waits for it", async () => {
    fx.state.features = new Set(["human-agent-scratch-cwd", "human-create-agent"]);
    fx.api.profileModels.mockResolvedValueOnce({ models: [], discoverySupported: false });
    fx.profiles = { defaultProfile: null, profiles: [profile("work", { model: null })] };
    await mount(h(StartCard));
    fillFirstMessage();
    await flush();
    expect(q("[data-start-send]")?.getAttribute("data-tip")).toBe("start.message.needsModel:work");
    const input = q<HTMLInputElement>("[data-start-model] input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "typed-1");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(q("[data-start-send]")?.getAttribute("aria-disabled")).toBeNull();
  });

  it.each([
    ["profile_model_unset", "Error invoking remote method 'cutex:createAgent': Error: profile_model_unset: profile 'work' has no model"],
    ["unsupported_profile (older cutex)", "unsupported_profile: effective selected model missing"],
  ])("a refusal about the model (%s): plain sentence, the raw code, and the model choice appears", async (_name, message) => {
    fx.state.features = new Set(["human-agent-scratch-cwd", "human-create-agent"]);
    fx.api.createAgent.mockRejectedValueOnce(new Error(message));
    await mount(h(StartCard));
    fillFirstMessage();
    expect(q("[data-start-model]")).toBeNull();
    await act(async () => button("start.message.send")!.click());
    await flush();
    expect(q("[data-start-error]")?.dataset.startError).toBe("unset");
    expect(q("[data-start-model]")).toBeTruthy();
    await act(async () => button("start.message.send")!.click());
    await flush();
    expect(fx.api.createAgent).toHaveBeenLastCalledWith(expect.objectContaining({ launch: { model: "m-a" } }));
  });

  it.each(["name_is_profile", "name_is_account", "agent_name_reserved"])("retries %s once on the same account and sends just once", async (code) => {
    fx.state.features = new Set(["human-agent-scratch-cwd", "human-create-agent"]);
    fx.profiles = { defaultProfile: null, profiles: [profile(`${APP_NAME.toLowerCase()}-1`)] };
    fx.api.createAgent.mockRejectedValueOnce(new Error(`Error invoking remote method 'cutex:createAgent': Error: ${code}: name is taken`));
    await mount(h(StartCard));
    fillFirstMessage();
    expect(div.textContent).toContain(`start.message.note:${APP_NAME}-2`);
    await act(async () => button("start.message.send")!.click());
    await flush();
    expect(fx.api.createAgent.mock.calls).toEqual([
      [{ requestId: expect.any(String), name: `${APP_NAME}-2`, profile: `${APP_NAME.toLowerCase()}-1`, start: false, cwd: undefined }],
      [{ requestId: expect.any(String), name: `${APP_NAME}-3`, profile: `${APP_NAME.toLowerCase()}-1`, start: false, cwd: undefined }],
    ]);
    const ids = fx.api.createAgent.mock.calls.map(([req]) => (req as { requestId: string }).requestId);
    expect(ids[0]).not.toBe(ids[1]);
    expect(fx.state.sessionAction).toHaveBeenCalledTimes(1);
    expect(fx.api.submit).toHaveBeenCalledTimes(1);
    expect(q("[data-start-error]")).toBeNull();
  });

  const recover = async () => {
    await act(async () => button("firstAgent.recover")!.click());
    await flush();
  };
  const sendFirst = async () => {
    await act(async () => button("start.message.send")!.click());
    await flush();
  };

  it.each(["agent_name_conflict", "agent_name_taken", "active_agent_name_taken", "name_taken"])("does not attach to a stranger or rename on an initial %s", async (code) => {
    fx.state.features = new Set(["human-agent-scratch-cwd", "human-create-agent"]);
    fx.api.createAgent.mockRejectedValueOnce(new Error(code + ": occupied"));
    await mount(h(StartCard));
    fillFirstMessage();
    await sendFirst();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(1);
    expect(fx.state.refreshHostSidebar).not.toHaveBeenCalled();
    expect(fx.api.submit).not.toHaveBeenCalled();
    expect(q("[data-start-error]")?.textContent).toContain("start.message.error.nameTaken");
  });

  it.each(["agent_name_conflict", "agent_name_taken", "active_agent_name_taken"])("after a lost reply, explicit recovery reuses the original request and never renames on %s", async (code) => {
    fx.state.features = new Set(["human-agent-scratch-cwd", "human-create-agent"]);
    fx.api.createAgent.mockRejectedValueOnce(new Error("socket closed")).mockRejectedValueOnce(new Error(code + ": occupied"));
    fx.state.refreshHostSidebar.mockRejectedValueOnce(new Error("unavailable"));
    await mount(h(StartCard));
    fillFirstMessage();
    await sendFirst();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(1);
    await sendFirst();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(1);
    await recover();
    const calls = fx.api.createAgent.mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0]![0]).toMatchObject({ name: `${APP_NAME}-1`, requestId: expect.any(String) });
    expect(calls[1]).toEqual(calls[0]);
    expect(fx.state.refreshHostSidebar).toHaveBeenCalledWith("local");
    expect(fx.state.sessionAction).not.toHaveBeenCalled();
    expect(fx.api.submit).not.toHaveBeenCalled();
    expect(q("[data-start-error]")?.textContent).toContain("firstAgent.createUnknown");
  });

  it("keeps the renamed ID and draft through a host disconnect, then accepts the replayed session", async () => {
    fx.state.features = new Set(["human-agent-scratch-cwd", "human-create-agent"]);
    fx.api.createAgent.mockRejectedValueOnce(new Error("name_is_profile: refused"))
      .mockRejectedValueOnce(new Error("socket timed out")).mockResolvedValueOnce({ cutexSessionId: "replayed" });
    fx.state.refreshHostSidebar.mockRejectedValueOnce(new Error("unavailable"));
    await mount(h(StartCard));
    fillFirstMessage();
    await sendFirst();
    fx.state.daemon.kind = "unreachable";
    await mount(h(StartCard));
    expect(button("start.message.send")).toBeUndefined();
    fx.state.daemon.kind = "connected";
    await mount(h(StartCard));
    await recover();
    const calls = fx.api.createAgent.mock.calls;
    expect(calls).toHaveLength(3);
    expect(calls[1]![0]).toMatchObject({ name: `${APP_NAME}-2`, requestId: expect.any(String) });
    expect(calls[2]).toEqual(calls[1]);
    expect(fx.api.submit).not.toHaveBeenCalled();
    expect(fx.state.openAgent).toHaveBeenCalledWith("replayed", "local");
    await act(async () => recoveryFor("local", "replayed")(useFirstAgentRecovery.getState())!.retry!(false));
    expect(fx.api.submit).toHaveBeenCalledWith("replayed", "你好", "auto", false, expect.objectContaining({ clientUserMessageId: expect.any(String) }));
  });

  it("never takes over a same-name agent, even when all visible host fields match", async () => {
    fx.state.features = new Set(["human-agent-scratch-cwd", "human-create-agent"]);
    fx.state.hosts = { active: "ssh", hosts: [{ id: "ssh", label: "Remote", kind: "ssh" }] };
    fx.api.createAgent.mockRejectedValueOnce(new Error("request_timeout: lost")).mockRejectedValueOnce(new Error("agent_name_conflict: taken"));
    const remote = { ...fx.state.sidebar, active: [] as { displayName: string; cutexSessionId: string }[], retired: [{ displayName: `${APP_NAME}-1` }] };
    fx.hostSidebar.mockImplementation(host => host === "ssh" ? remote : fx.state.sidebar);
    fx.state.refreshHostSidebar.mockImplementationOnce(async () => {
      remote.active.push({ cutexSessionId: "recovered", displayName: `${APP_NAME}-2` });
      throw new Error("partial refresh");
    });
    await mount(h(StartCard));
    fillFirstMessage();
    expect(div.textContent).toContain(`start.message.note:${APP_NAME}-2`);
    await sendFirst();
    await recover();
    expect(fx.state.refreshHostSidebar).toHaveBeenCalledWith("ssh");
    expect(fx.api.createAgent.mock.calls[1]).toEqual(fx.api.createAgent.mock.calls[0]);
    expect(fx.api.createAgent).toHaveBeenCalledTimes(2);
    expect(fx.state.sessionAction).not.toHaveBeenCalled();
    expect(fx.api.submit).not.toHaveBeenCalled();
    expect(fx.state.openAgent).not.toHaveBeenCalled();
  });

  it.each([
    { formalAgentName: "Different" },
    { configuredProfile: "another-account" },
    { createdBy: { kind: "agent" } },
    { displayNameOverride: `${APP_NAME}-1` },
  ])("does not recover an unrelated agent after an uncertain outcome (%o)", async (identity) => {
    fx.state.features = new Set(["human-agent-scratch-cwd", "human-create-agent"]);
    fx.api.createAgent.mockRejectedValueOnce(new Error("socket closed")).mockRejectedValueOnce(new Error("agent_name_taken"));
    fx.state.refreshHostSidebar.mockImplementationOnce(async () => {
      const other = { displayName: `${APP_NAME}-1`, ...identity, cutexSessionId: "other" };
      fx.state.sidebar.active.push(other);
      throw new Error("partial refresh");
    });
    await mount(h(StartCard));
    fillFirstMessage();
    await sendFirst();
    await recover();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(2);
    expect(fx.api.submit).not.toHaveBeenCalled();
    expect(q("[data-start-error]")?.textContent).toContain("firstAgent.createUnknown");
  });

  it("stops after two name refusals and explains how to choose another name", async () => {
    fx.state.features = new Set(["human-agent-scratch-cwd", "human-create-agent"]);
    fx.api.createAgent.mockRejectedValueOnce(new Error("name_is_profile")).mockRejectedValueOnce(new Error("name_is_account: choose another name"));
    await mount(h(StartCard));
    fillFirstMessage();
    await act(async () => button("start.message.send")!.click());
    await flush();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(2);
    expect(fx.api.submit).not.toHaveBeenCalled();
    expect(div.textContent).toContain(`start.message.note:${APP_NAME}-2`);
    expect(q("[data-start-error]")?.textContent).toContain("start.message.error.nameTaken");
    expect(div.textContent).not.toContain("choose another name");
  });

  it("resumes a failed send on the created agent even when the failure looks like a name conflict", async () => {
    fx.state.features = new Set(["human-agent-scratch-cwd", "human-create-agent"]);
    fx.api.submit.mockRejectedValueOnce(new Error("agent_name_taken: unrelated failure"));
    await mount(h(StartCard));
    fillFirstMessage();
    await act(async () => button("start.message.send")!.click());
    await flush();
    expect(fx.state.openAgent).toHaveBeenCalledWith("new-1", "local");
    await act(async () => recoveryFor("local", "new-1")(useFirstAgentRecovery.getState())!.retry!(true));
    await flush();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(1);
    expect(fx.state.sessionAction).toHaveBeenCalledTimes(1);
    expect(fx.api.submit).toHaveBeenCalledTimes(2);
    expect(fx.api.submit.mock.calls[1]).toEqual(fx.api.submit.mock.calls[0]);
  });

  it.each([
    ["cwd_not_found: D:/nope", "start.message.error.folder", "cwd_not_found"],
    ["new_unknown_code: name_is_profile: unrelated", "firstAgent.create", "new_unknown_code"],
    ["conflict: name_is_account: unrelated", "firstAgent.create", "conflict"],
    ["socket timed out", "firstAgent.createUnknown", null],
  ])("never retries or shows the raw text of %s", async (message, line, code) => {
    fx.state.features = new Set(["human-agent-scratch-cwd", "human-create-agent"]);
    fx.api.createAgent.mockRejectedValueOnce(new Error(message));
    await mount(h(StartCard));
    fillFirstMessage();
    await act(async () => button("start.message.send")!.click());
    await flush();
    expect(q("[data-start-error]")?.dataset.startError).toBe("other");
    expect(fx.api.createAgent).toHaveBeenCalledTimes(1);
    const alert = q("[data-start-error]")!.textContent;
    expect(alert).toContain(line);
    if (code) expect(alert).toContain(code);
    else expect(alert).not.toContain("start.message.error.code");
    expect(alert).not.toContain(message);
  });

  it("with an agent, step 3 is done and step 4 (a project team) is open; a project with a Director finishes it", async () => {
    fx.state.sidebar = { hostRows: {}, active: [{ cutexSessionId: "a1", displayName: "A" }], retired: [], projects: { projects: [] } };
    await mount(h(StartCard));
    expect(q("[data-start-step='3']")?.dataset.state).toBe("done");
    expect(q("[data-start-step='4']")?.dataset.state).toBe("open");
    expect(q("[data-start-card]")?.dataset.startCount).toBe("3");
    act(() => button("start.team.action")!.click());
    expect(fx.state.openPage).toHaveBeenCalledWith("projects.page", { project: "__new__", from: "start" });
    act(() => root.unmount());
    root = createRoot(div);
    fx.state.sidebar = { hostRows: {}, active: [{ cutexSessionId: "a1", displayName: "A" }], retired: [], projects: { projects: [{ project_id: "p1", director_cutex_session_id: "a1", lifecycle: "active", presentation: { display_name: "Site" } }] } };
    await mount(h(StartCard));
    expect(q("[data-start-step='4']")?.dataset.state).toBe("done");
    expect(q("[data-start-card]")?.dataset.startCount).toBe("4");
  });

  it("the empty main area marks this device as a fresh start; a refused token or existing agents do not", async () => {
    fx.state.daemon = { kind: "error", baseUrl: "x", status: 401, message: "unauthorized" };
    await mount(h(StartCard, { embedded: true }));
    expect(getStartState().fresh).toBe(false);
    fx.state.daemon = { kind: "connected", baseUrl: "x" };
    fx.state.sidebar = { hostRows: {}, active: [{ cutexSessionId: "a1", displayName: "A" }], retired: [], projects: { projects: [] } };
    await mount(h(StartCard, { embedded: true }));
    expect(getStartState().fresh).toBe(false);
    fx.state.sidebar = { hostRows: {}, active: [], retired: [], projects: { projects: [] } };
    await mount(h(StartCard, { embedded: true }));
    expect(getStartState().fresh).toBe(true);
  });
});

describe("自定义桌面 in the guide (owner 2026-11-26: not a Settings page)", () => {
  it("is the card's optional step 5, folded until asked for, at any step", async () => {
    fx.state.daemon = { kind: "unreachable", baseUrl: "http://127.0.0.1:1", setup: "notInstalled" };
    await mount(h(StartCard));
    expect(q("[data-start-step='5']")?.dataset.state).toBe("todo");
    expect(q("[data-customize-panel]")).toBeNull();
    await act(async () => q("[data-start-customize-toggle]")!.click());
    await flush();
    expect(q("[data-start-step='5']")?.dataset.state).toBe("open");
    expect(q("[data-customize-panel]")).toBeTruthy();
  });

  it("帮助 → 自定义桌面 opens the card with it unfolded", async () => {
    await mount(h(StartCard, { customize: true }));
    expect(q("[data-customize-panel]")).toBeTruthy();
  });

  it("is an item of 接下来可以试试, ticked with 好了", async () => {
    for (let i = 0; i < 3; i++) noteAppLaunch();
    noteFirstAgent({ hostId: "local", sessionId: "new-1" });
    await mount(h(TryNextCard, { hostId: "local", sessionId: "new-1", name: "work" }));
    await act(async () => q("[data-try-next-more=customize]")!.click());
    await flush();
    expect(q("[data-try-next-steps=customize] [data-customize-panel]")).toBeTruthy();
    act(() => button("start.customize.done")!.click());
    expect(getStartState().done).toEqual(["customize"]);
  });
});

describe("接下来可以试试", () => {
  it("renders the full list only inside Help for the matching host after a reply", async () => {
    fx.state.sidebar.active = [{ cutexSessionId: "new-1", displayName: "work" }];
    for (let i = 0; i < 3; i++) noteAppLaunch();
    noteFirstAgent({ hostId: "local", sessionId: "new-1" });
    await mount(h(StartCard));
    expect(q("[data-try-next]")).toBeNull();
    act(() => noteFirstReply("local", "new-1"));
    await mount(h(StartCard, { embedded: true }));
    expect(q("[data-try-next]")).toBeNull();
    act(() => reopenTryNext());
    await mount(h(StartCard));
    expect(q("[data-start-card] [data-try-next-item=device]")).toBeTruthy();
    expect(q("[data-start-card] [data-try-next-more=customize]")).toBeTruthy();
    expect(getStartState().dismissed).toBe(true);
    fx.state.hosts = { active: "remote", hosts: [{ id: "remote", label: "Other" }] };
    await mount(h(StartCard));
    expect(q("[data-try-next]")).toBeNull();
  });

  it("keeps early suggestions small until a project exists and the app has opened three times", async () => {
    noteAppLaunch();
    noteAppLaunch();
    noteFirstAgent({ hostId: "local", sessionId: "new-1" });
    await mount(h(TryNextCard, { hostId: "local", sessionId: "new-1", name: "work" }));
    expect([...div.querySelectorAll("[data-try-next-item]")].map((b) => b.getAttribute("data-try-next-item"))).toEqual(["side", "agentPage", "browser"]);
    expect(q("[data-try-next-more]")).toBeNull();
    act(() => q("[data-try-next-item=side]")!.click());
    expect(getStartState().done).toEqual(["side"]);
    act(() => q<HTMLButtonElement>("button[title='start.next.collapse']")!.click());
    expect(q("[data-try-next=chip]")).toBeTruthy();
    act(() => q("[data-try-next=chip]")!.click());
    expect(q("[data-try-next=card]")).toBeTruthy();
  });

  it("with a project team, 让主管分一件事 writes a start into the Director's input box and opens it", async () => {
    fx.state.sidebar = { hostRows: { "new-1": { projectId: "p1" } }, active: [], retired: [], projects: { projects: [
      { project_id: "other", director_cutex_session_id: "someone-else" },
      { project_id: "p1", director_cutex_session_id: "dir-1" },
    ] } };
    noteFirstAgent({ hostId: "local", sessionId: "new-1" });
    await mount(h(TryNextCard, { hostId: "local", sessionId: "new-1", name: "work" }));
    expect(q("[data-try-next-item=delegate]")!.textContent).toContain("start.next.director.title");
    act(() => q("[data-try-next-item=delegate]")!.click());
    const { insertComposerDraft } = await import("../src/renderer/src/lib/composerDrafts");
    expect(insertComposerDraft).toHaveBeenCalledWith("local", "dir-1", "start.next.director.draft");
    expect(fx.state.openAgent).toHaveBeenCalledWith("dir-1", "local");
    expect(getStartState().done).toEqual(["delegate"]);
  });

  it("看它在做什么 and 用内置浏览器 open their Shelf items and are ticked; the personal assistant is a link when supported", async () => {
    const { PERSONAL_ASSISTANTS_FEATURE } = await import("../src/shared/personalAssistants");
    fx.state.features = new Set([PERSONAL_ASSISTANTS_FEATURE]);
    for (let i = 0; i < 3; i++) noteAppLaunch();
    noteFirstAgent({ hostId: "local", sessionId: "new-1" });
    await mount(h(TryNextCard, { hostId: "local", sessionId: "new-1", name: "work" }));
    const { openSide } = await import("../src/renderer/src/lib/sideOpen");
    act(() => q("[data-try-next-item=agentPage]")!.click());
    expect(openSide).toHaveBeenCalledWith("conversation.agentView", {}, { focus: true, reveal: true });
    act(() => q("[data-try-next-item=browser]")!.click());
    expect(openSide).toHaveBeenCalledWith("browser.tab", { url: "about:blank" }, { focus: true, reveal: true });
    expect(getStartState().done).toEqual(["agentPage", "browser"]);
    expect(div.querySelectorAll("[data-try-next-more]").length).toBe(2);
    act(() => q("[data-try-next-more=assistant]")!.click());
    expect(fx.state.openPage).toHaveBeenCalledWith("personal-assistants.page");
    expect(q("[data-try-next=card]")!.textContent).not.toContain("start.next.chip");
  });

  it("在手机 / iPad 上继续 is ticked by hand after pairing", async () => {
    for (let i = 0; i < 3; i++) noteAppLaunch();
    noteFirstAgent({ hostId: "local", sessionId: "new-1" });
    await mount(h(TryNextCard, { hostId: "local", sessionId: "new-1", name: "work" }));
    act(() => q("[data-try-next-item=device]")!.click());
    expect(q("[data-try-next-steps=device] li:first-child")!.textContent).toContain("start.device.install");
    expect(q("[data-try-next-steps=device] li:first-child :is(a, button)")).toBeNull();
    act(() => button("start.device.pair.action")!.click());
    expect(fx.state.openSettings).toHaveBeenCalledWith("access");
    act(() => button("start.device.open.done")!.click());
    expect(getStartState().done).toEqual(["device"]);
  });
});

it("does not repeat an unknown creation after remount, another host, More or a read-only refresh", async () => {
  const enterMessage = () => act(() => {
    const text = q<HTMLTextAreaElement>("textarea")!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(text, "hello");
    text.dispatchEvent(new Event("input", { bubbles: true }));
  });
  fx.state.features = new Set(["human-agent-scratch-cwd", "human-create-agent"]);
  fx.api.createAgent.mockRejectedValueOnce(new Error("request_outcome_unknown: lost"));
  try {
    await mount(h(StartCard));
    enterMessage();
    await act(async () => q("[data-start-send]")!.click());
    act(() => root.render(null));
    await mount(h(StartCard));
    enterMessage();
    expect(q("[data-start-send]")?.getAttribute("aria-disabled")).toBe("true");
    expect(button("firstAgent.recover")).toBeUndefined();
    const local = fx.state.hosts;
    fx.state.hosts = { active: "second", hosts: [{ id: "second", label: "Other", kind: "ssh" }] };
    await mount(h(StartCard));
    enterMessage();
    expect(q("[data-start-send]")?.getAttribute("aria-disabled")).toBeNull();
    fx.state.hosts = local;
    await mount(h(StartCard));
    expect(q<HTMLTextAreaElement>("textarea")!.value).toBe("hello");
    await act(async () => button("firstAgent.refresh")!.click());
    expect(fx.state.refreshHostSidebar).toHaveBeenCalledWith("local");
    await act(async () => q("[data-start-send]")!.click());
    act(() => button("start.message.more")?.click());
    expect(fx.state.openPage).not.toHaveBeenCalled();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(1);
    expect(fx.api.submit).not.toHaveBeenCalled();
  } finally {
    act(() => useUnresolvedCreate.setState({}, true));
  }
});

describe("first create diagnostics", () => {
  async function prepare() {
    fx.state.features = new Set(["human-agent-scratch-cwd", "human-create-agent"]);
    await mount(h(StartCard));
    const text = q<HTMLTextAreaElement>("textarea")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(text, "my first task");
      text.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const send = () => act(async () => q("[data-start-send]")!.click());
  it.each([true, false])("only explicitly retries a safe create (retryable=%s)", async retryable => {
    await prepare();
    fx.api.createAgent.mockRejectedValueOnce(Object.assign(new Error("launch_access_denied: denied"), {
      code: "launch_access_denied", retryable, details: { stage: "runtime_spawn", path: "/foo", osCode: 5 },
    }));
    await send();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(1);
    expect(q("[data-start-error]")?.textContent).toContain("firstAgent.access");
    expect(q("[data-start-send]")?.getAttribute("aria-disabled")).toBe(retryable ? null : "true");
    await send();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(retryable ? 2 : 1);
    if (retryable) expect(fx.api.createAgent.mock.calls[1]).toEqual(fx.api.createAgent.mock.calls[0]);
  });

  it("gives saved work priority over automatic rename and the suggested name", async () => {
    await prepare();
    fx.api.createAgent.mockRejectedValueOnce(Object.assign(new Error("agent_name_reserved: taken"), {
      code: "agent_name_reserved", details: { recovery: "adoptSavedNative", nativeThreadId: "nt-12", suggestedName: "unrelated" },
    }));
    await send();
    await send();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(1);
    expect(q("[data-start-error]")?.textContent).toContain("nt-12");
    expect(q("[data-start-error]")?.textContent).not.toContain("unrelated");
    expect(button("firstAgent.recover")).toBeUndefined();
  });

  it("opens an existing session on a start failure and does not submit the message", async () => {
    await prepare();
    fx.state.sessionAction.mockRejectedValueOnce(new Error("launch_access_denied: start failed"));
    await send();
    await send();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(1);
    expect(fx.api.submit).not.toHaveBeenCalled();
    expect(fx.state.openAgent).toHaveBeenCalledWith("new-1", "local");
    expect(recoveryFor("local", "new-1")(useFirstAgentRecovery.getState())).toMatchObject({
      draft: "my first task", issue: { step: "start", retry: true },
    });
  });

  it("never repeats an unconfirmed message, even if the form stayed mounted", async () => {
    await prepare();
    fx.api.submit.mockRejectedValueOnce(new Error("socket closed"));
    await send();
    await send();
    expect(fx.api.submit).toHaveBeenCalledTimes(1);
    expect(fx.state.openAgent).toHaveBeenCalledWith("new-1", "local");
    expect(recoveryFor("local", "new-1")(useFirstAgentRecovery.getState())?.retry).toBeUndefined();
  });
});

describe("first-message recovery after an unconfirmed creation", () => {
  const send = () => act(async () => { q("[data-start-send]")!.click(); });
  const change = (selector: string, value: string) => act(() => {
    const input = q<HTMLInputElement>(selector)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  async function prepare(error = "socket closed", supported = true) {
    fx.state.features = new Set(["human-agent-scratch-cwd", ...(supported ? ["human-create-agent"] : [])]);
    if (supported) fx.api.createAgent.mockRejectedValueOnce(new Error(error));
    await mount(h(StartCard));
    act(() => q("[data-start-begin=chat] button")?.click());
    fillFirstMessage("draft");
    await flush();
  }

  it("only maps a second explicit Send to recovery of exactly the original request", async () => {
    await prepare();
    await send();
    await flush();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(1);
    expect(q("[data-start-error]")?.textContent).toContain("firstAgent.createUnknownRetry");
    expect(button("firstAgent.recover")).toBeUndefined();
    expect(q("[data-start-send]")?.getAttribute("aria-disabled")).toBeNull();
    await send();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(2);
    expect(fx.api.createAgent.mock.calls[1]).toEqual(fx.api.createAgent.mock.calls[0]);
    expect(fx.api.createAgent.mock.calls[1]![0]).toMatchObject({ requestId: expect.any(String) });
    expect(fx.state.openAgent).toHaveBeenCalledWith("new-1", "local");
    expect(fx.api.submit).not.toHaveBeenCalled();
    expect(fx.state.sessionAction).not.toHaveBeenCalled();
  });

  it.each(["folder", "model", "message", "profile"])("never replays a changed %s", async field => {
    if (field === "model") {
      fx.profiles = { defaultProfile: null, profiles: [profile("work", { model: null })] };
      fx.api.profileModels.mockResolvedValueOnce({ models: [], discoverySupported: false });
    }
    await prepare();
    if (field === "model") change("[data-start-model] input", "original");
    await send();
    if (field === "message") fillFirstMessage("edited");
    else if (field === "profile") profilesChanged({ defaultProfile: null, profiles: [profile("other")] });
    else change(field === "model" ? "[data-start-model] input" : "input[aria-label='start.message.folder']", "changed");
    expect(q("[data-start-error]")?.textContent).toContain("firstAgent.createUnknownChanged");
    expect(q("[data-start-send]")?.getAttribute("aria-disabled")).toBe("true");
    expect(button("firstAgent.recover")).toBeUndefined();
    await send();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(1);
    expect(fx.api.submit).not.toHaveBeenCalled();
    expect(fx.state.openAgent).not.toHaveBeenCalled();
  });

  it.each([["request_outcome_unknown: check", true], ["http_502: lost", true]] as const)(
    "does not promise duplicate protection for %s when replay is not established", async (error, supported) => {
      await prepare(error, supported);
      await send();
      expect(q("[data-start-error]")?.textContent).toContain("firstAgent.createUnknown");
      expect(q("[data-start-error]")?.textContent).not.toContain("firstAgent.createUnknownRetry");
      await send();
      expect(fx.api.createAgent).toHaveBeenCalledTimes(1);
    });

  it("checks without replay, dismisses both aliases and preserves the original request after a sidebar change", async () => {
    await prepare("http_502: lost");
    await send();
    expect(q("[data-start-send-reason]")?.textContent).toBe("firstAgent.pending");
    await act(async () => button("firstAgent.refresh")!.click());
    await act(async () => button("firstAgent.abandon")!.click());
    expect(useUnresolvedCreate.getState()).toEqual({});
    act(() => root.render(null));
    Object.assign(fx.state.sidebar.hostRows, { other: { name: `${APP_NAME}-1`, projectId: "" } });
    await mount(h(StartCard));
    fillFirstMessage("draft");
    expect(q("[data-start-send]")?.getAttribute("aria-disabled")).toBeNull();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(1);
    await send();
    expect(fx.api.createAgent.mock.calls[1]).toEqual(fx.api.createAgent.mock.calls[0]);
    expect(fx.state.openAgent).toHaveBeenCalledWith("new-1", "local");
    expect(fx.api.submit).not.toHaveBeenCalled();
    expect(fx.state.sessionAction).not.toHaveBeenCalled();
  });

  it("can check and dismiss when an unrelated agent appears in the completed step", async () => {
    await prepare("request_outcome_unknown");
    await send();
    fx.state.sidebar.retired.push({ displayName: `${APP_NAME}-1` });
    await mount(h(StartCard));
    expect(q("[data-start-send]")).toBeNull();
    await act(async () => button("firstAgent.refresh")!.click());
    await act(async () => button("firstAgent.abandon")!.click());
    expect(useUnresolvedCreate.getState()).toEqual({});
    expect(fx.api.createAgent).toHaveBeenCalledTimes(1);
    expect(fx.state.openAgent).not.toHaveBeenCalled();
  });

  it("does not create on a legacy host without human-create-agent", async () => {
    await prepare("socket closed", false);
    expect(q("[data-start-send-reason]")?.textContent).toBe("firstChat.upgrade");
    await send();
    expect(fx.api.createAgent).not.toHaveBeenCalled();
  });

  it("withdraws manual replay on capability loss and preserves a read-only exit", async () => {
    await prepare();
    await send();
    fx.state.features.delete("human-create-agent");
    await mount(h(StartCard));
    expect(button("firstAgent.recover")).toBeUndefined();
    expect(q("[data-start-error]")?.textContent).toContain("firstAgent.createUnknown");
    await act(async () => button("firstAgent.refresh")!.click());
    await act(async () => button("firstAgent.abandon")!.click());
    expect(button("start.message.more")?.disabled).toBe(false);
    await send();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(1);
    expect(fx.api.submit).not.toHaveBeenCalled();
  });

  it("withdraws the Send promise when the same request no longer yields a receipt", async () => {
    await prepare();
    fx.api.createAgent.mockRejectedValueOnce(new Error("agent_name_taken: occupied"));
    await send();
    await send();
    expect(q("[data-start-error]")?.textContent).not.toContain("firstAgent.createUnknownRetry");
    change("input[aria-label='start.message.folder']", "other");
    expect(q("[data-start-error]")?.textContent).toContain("firstAgent.createUnknownChanged");
    await send();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(2);
    expect(fx.api.createAgent.mock.calls[1]).toEqual(fx.api.createAgent.mock.calls[0]);
    expect(fx.state.openAgent).not.toHaveBeenCalled();
    expect(fx.api.submit).not.toHaveBeenCalled();
  });

  it("revokes recovery across a connection replacement even when the host ID is reused", async () => {
    const { fireHostReset } = await import("../src/renderer/src/lib/hostSwitch");
    await prepare();
    await send();
    act(() => fireHostReset("local"));
    expect(q("[data-start-error]")?.textContent).not.toContain("firstAgent.createUnknownRetry");
    expect(button("firstAgent.recover")).toBeUndefined();
    await send();
    expect(fx.api.createAgent).toHaveBeenCalledTimes(1);
  });
});

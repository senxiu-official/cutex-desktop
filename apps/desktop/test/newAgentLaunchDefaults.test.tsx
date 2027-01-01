// @vitest-environment jsdom
// New agent permissions while the host's new-thread defaults are unknown (public-release defaults audit, item 1):
// only the fields the owner changed are sent, an unchanged mode is the host's own, and the menu opens at once.
import { act, createElement as h, isValidElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  profiles: [] as Record<string, unknown>[],
  settings: "pending" as "pending" | "failed" | "loaded" | "empty",
  hostDefaults: true, launch: null as null | Record<string, unknown>, edits: undefined as undefined | string[], touched: false,
  lastCreate: null as any, submit: null as null | (() => void),
}));
const AUTO = { sandbox: "workspace-write", approvalPolicy: "on-request", approvalsReviewer: "auto_review", networkAccess: true, writableRoots: ["/extra"] };
const snapshot = () => ({
  active: [], retired: [], hostRows: {},
  projects: { projects: [{ project_id: "proj", lifecycle: "active", authority_epoch: 2, project_revision: 4, workspace_root: "/work", presentation: { display_name: "Project", badge_label: "P" } }] },
});
const hostApi = {
  listProfiles: async () => ({ profiles: [], defaultProfile: null }),
  profileModels: async () => ({ models: [], selectedModel: null }),
  sidebar: async () => snapshot(),
  getSettings: async () => {
    if (fx.settings === "pending") return new Promise(() => {});
    if (fx.settings === "failed") throw new Error("offline");
    if (fx.settings === "empty") return {};
    return { newThreadDefaults: { agent: AUTO, quickChat: AUTO }, newThreadDefaultsBuiltin: { agent: AUTO, quickChat: AUTO } };
  },
  createAgent: async (request: unknown) => { fx.lastCreate = request; return { cutexSessionId: "new-agent" }; },
  sessionAction: async () => {}, projectMutation: async () => {}, submit: async () => {},
};
vi.mock("../src/renderer/src/bridge", () => ({
  api: hostApi, apiFor: () => hostApi,
  bridge: { platform: "linux", on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (message: string) => message,
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "en" }), translate: (key: string) => key }));
vi.mock("../src/renderer/src/lib/targetHost", async (original) => ({
  ...await original<object>(), useFocusHostId: () => "host-a", useTargetApi: () => hostApi,
  useTargetFeatures: () => new Set(["human-create-session", "human-agent-claude", "runtime-create-permissions-v1", ...(fx.hostDefaults ? ["new-thread-defaults"] : [])]), useTargetSidebar: () => snapshot(),
}));
const target = { hostId: "host-a", look: { label: "A", indicator: { status: "online" } }, mode: "all", setHostId: () => {} };
vi.mock("../src/renderer/src/lib/useCreateHost", () => ({ useCreateHost: () => target, rememberCreateHost: () => {} }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostScope: () => ({ focus: "host-a", hosts: [{ connected: true }], host: () => null }) }));
vi.mock("../src/renderer/src/lib/profileSnapshot", async (original) => ({ ...await original<object>(), cachedProfileList: () => ({ profiles: fx.profiles, defaultProfile: null }), loadProfileList: async () => ({ profiles: fx.profiles, defaultProfile: null }) }));
vi.mock("../src/renderer/src/lib/avatarStyleAssign", async (original) => ({ ...await original<object>(), newAgentStyleAvatar: () => null }));
vi.mock("../src/renderer/src/lib/componentView", () => ({ useComponentState: () => ({ state: { kind: "body" } }) }));
vi.mock("../src/renderer/src/lib/newAgentReturn", () => ({
  draftFits: () => true, dropNewAgentDraft: () => {}, keepNewAgentDraft: () => {},
  keptNewAgentDraft: () => ({ hostId: "host-a", params: {}, form: {
    name: "New", task: "", profile: "", project: "proj", cwd: "/work", cwdTouched: true,
    avatar: { kind: "emoji", value: "🌱" }, picture: null, asDirector: false, start: false,
    ...(fx.launch ? { launch: fx.launch, launchTouched: fx.touched, ...(fx.edits ? { launchEdits: fx.edits } : {}) } : {}),
  } }),
}));
vi.mock("../src/renderer/src/components/LaunchPage", () => {
  function submitProps(node: ReactNode): { onSubmit(): void } | null {
    if (Array.isArray(node)) return node.map(submitProps).find(Boolean) ?? null;
    if (!isValidElement(node)) return null;
    const props = node.props as { onSubmit?: () => void; children?: ReactNode };
    return props.onSubmit ? props as { onSubmit(): void } : submitProps(props.children);
  }
  const pass = ({ children }: { children: ReactNode }) => h("div", null, children);
  return {
    LaunchPage: ({ intro, children }: { intro: ReactNode; children: ReactNode }) => { fx.submit = submitProps(children)?.onSubmit ?? null; return h("div", null, intro, children); },
    LaunchComposer: ({ status }: { status: ReactNode }) => status, LaunchAttachments: () => null,
    LaunchIntro: ({ columns }: { columns: { onSelect(id: string): void } }) => fx.profiles.map(({ id }) =>
      h("button", { key: String(id), "data-pick": id, onClick: () => columns.onSelect(String(id)) })),
    LaunchDock: pass, LaunchFieldsBox: pass,
  };
});

const { useApp } = await import("../src/renderer/src/store");
const { NewAgentPage } = await import("../src/renderer/src/modules/agent-config/NewAgentPage");
const { BUILTIN_THREAD_DEFAULTS } = await import("../src/shared/launch");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => { fx.profiles = []; fx.settings = "pending"; fx.hostDefaults = true; fx.launch = null; fx.edits = undefined; fx.touched = false; fx.lastCreate = null; fx.submit = null; });

async function render() {
  const initial = useApp.getState();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  useApp.setState({ sidebar: snapshot() as never, byHost: {}, openAgent: vi.fn(async () => {}), refreshHostSidebar: vi.fn(async () => {}) });
  await act(async () => { root.render(h(NewAgentPage, { params: { host: "host-a", project: "proj" } })); });
  const mode = () => host.querySelector<HTMLElement>('[data-testid="new-agent-mode"]');
  const create = async () => { await act(async () => { fx.submit?.(); }); await act(async () => {}); return fx.lastCreate; };
  const pick = (id: string) => act(async () => { host.querySelector<HTMLButtonElement>(`[data-pick="${id}"]`)!.click(); });
  return { host, mode, create, pick, done: () => { act(() => root.unmount()); host.remove(); useApp.setState(initial, true); } };
}

it.each(["pending", "failed", "empty"] as const)("while the host's defaults are %s an unchanged mode is the host's, not the built-in preset", async (settings) => {
  fx.settings = settings;
  const page = await render();
  try {
    const details = page.host.querySelector<HTMLDetailsElement>("[data-launch-more]")!;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain("launch.sandbox");
    expect(details.textContent).toContain("launch.approval");
    const toggle = details.querySelector("summary")!;
    act(() => toggle.click());
    expect(details.open).toBe(true);
    act(() => toggle.click());
    expect(details.open).toBe(false);
    const chip = page.mode()!;
    expect(chip.textContent).toBe("agent-config.newAgent.hostDefaultMode");
    expect(chip.dataset.defaults).toBe(settings === "pending" ? "loading" : "failed");
    // Untouched: no launch at all, so the host applies its own defaults (nothing from the fallback built-ins).
    expect((await page.create()).launch).toBeUndefined();
  } finally { page.done(); }
});

it("the permission menu opens at once while the host's defaults are still loading", async () => {
  fx.settings = "pending";
  const page = await render();
  try {
    const trigger = page.mode()!.closest("button")!;
    await act(async () => { trigger.click(); });
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const auto = [...document.querySelectorAll<HTMLButtonElement>("button")].find((el) => el.textContent?.startsWith("composer.mode.auto"))!;
    await act(async () => { auto.click(); });
    // A mode picked before the defaults arrive is the owner's: the whole preset is sent.
    expect(page.mode()!.textContent).toBe("composer.mode.auto");
    expect((await page.create()).launch).toMatchObject({ sandbox: "workspace-write", approvalPolicy: "on-request" });
  } finally { page.done(); }
});

it.each(["failed", "pending"] as const)("after the defaults are %s, changing only the model sends only the model", async (settings) => {
  fx.settings = settings;
  fx.launch = { ...BUILTIN_THREAD_DEFAULTS.agent, model: "glm-5", reasoningEffort: "" };
  fx.edits = ["model"];
  const page = await render();
  try {
    expect(page.mode()!.textContent).toBe("agent-config.newAgent.hostDefaultMode");
    expect((await page.create()).launch).toEqual({ model: "glm-5" });
  } finally { page.done(); }
});

it("a model change is kept and every unchanged field follows the defaults when a slow read arrives", async () => {
  fx.settings = "loaded";
  fx.launch = { ...BUILTIN_THREAD_DEFAULTS.agent, model: "glm-5", reasoningEffort: "" };
  fx.edits = ["model"];
  const page = await render();
  try {
    expect(page.mode()!.textContent).toBe("composer.mode.auto");
    expect((await page.create()).launch).toEqual({ model: "glm-5" });
  } finally { page.done(); }
});

it("full custom permissions the owner set are all sent, the host's defaults unknown or not", async () => {
  const custom = { sandbox: "workspace-write", approvalPolicy: "untrusted", networkAccess: true, writableRoots: ["/data"], model: "", reasoningEffort: "" };
  for (const settings of ["failed", "loaded"] as const) {
    fx.settings = settings;
    fx.launch = custom;
    fx.edits = ["sandbox", "approvalPolicy", "networkAccess", "writableRoots"];
    const page = await render();
    try {
      expect(page.mode()!.textContent).toBe("composer.mode.custom");
      expect((await page.create()).launch).toEqual({ sandbox: "workspace-write", approvalPolicy: "untrusted", networkAccess: true, writableRoots: ["/data"] });
    } finally { page.done(); }
  }
});

it("an older draft (launchTouched, no edit list) keeps sending everything it held", async () => {
  fx.settings = "failed";
  fx.launch = { ...BUILTIN_THREAD_DEFAULTS.agent, model: "", reasoningEffort: "" };
  fx.touched = true;
  const page = await render();
  try {
    expect((await page.create()).launch).toEqual({ sandbox: "danger-full-access", approvalPolicy: "never", networkAccess: false, writableRoots: [] });
  } finally { page.done(); }
});

it("an older host without new-thread defaults shows its known built-in mode and sends nothing unchanged", async () => {
  fx.hostDefaults = false;
  const page = await render();
  try {
    expect(page.mode()!.textContent).toBe("composer.mode.full");
    expect((await page.create()).launch).toBeUndefined();
  } finally { page.done(); }
});

const codex = { id: "codex", name: "Codex", cliKind: "codex", authKind: "chatgpt", authPresent: true };
const claude = { id: "claude", name: "Claude", cliKind: "claude", authKind: "none", authPresent: false, claudeLaunchPermissionModes: ["plan", "bypassPermissions"] };

it.each(["pending", "failed", "loaded", "legacy"] as const)("keeps the explicit Codex mode separate and warns on switching to Claude (%s)", async (settings) => {
  fx.profiles = [codex, claude];
  fx.hostDefaults = settings !== "legacy";
  if (settings !== "legacy") fx.settings = settings;
  const page = await render();
  try {
    const warning = () => page.host.querySelector("[data-permission-change]");
    await page.pick("claude");
    expect(warning()).toBeNull();
    await page.pick("codex");
    await act(async () => page.mode()!.closest("button")!.click());
    const readOnly = [...document.querySelectorAll<HTMLButtonElement>("button")].find(el => el.textContent?.startsWith("composer.mode.readOnly"))!;
    await act(async () => readOnly.click());
    await page.pick("claude");
    const inherited = page.host.querySelector<HTMLElement>("[data-claude-inherit]")!;
    expect(inherited.textContent).toBe(settings === "pending" || settings === "failed" ? "agent-config.newAgent.hostDefaultMode" : "agent-config.newAgent.inheritDefault");
    expect(inherited.classList.contains("text-warn")).toBe(settings === "legacy");
    expect(warning()?.textContent).toContain("agent-config.newAgent.permissionChange");
    await page.pick("codex");
    expect(page.mode()?.textContent).toBe("composer.mode.readOnly");
    expect(warning()).toBeNull();
    await page.pick("claude");
    await act(async () => warning()!.querySelector("button")!.click());
    expect(page.host.querySelector("[data-claude-inherit]")?.closest("button")?.getAttribute("aria-expanded")).toBe("true");
    const plan = [...document.querySelectorAll<HTMLButtonElement>("button")].find(el => el.textContent?.startsWith("composer.claudeMode.plan"))!;
    await act(async () => plan.click());
    expect(warning()).toBeNull();
    expect((await page.create()).launch).toEqual({ claudePermissionMode: "plan" });
  } finally { page.done(); }
});

it.each([
  [{ ...codex, authKind: "apiKey", authPresent: false }, "projects.newDirector.needsKey"],
  [{ ...codex, authKind: "none", providerFamily: "openai-chatgpt", authPresent: false }, "projects.newDirector.needsLogin"],
] as const)("rejects an incomplete account even on direct submission, then accepts a usable account (%s)", async (profile, message) => {
  fx.profiles = [profile, claude];
  const page = await render();
  try {
    await page.pick("codex");
    expect(page.host.querySelector("[role=alert]")?.textContent).toContain(message);
    expect(await page.create()).toBeNull();
    await page.pick("claude");
    expect(page.host.textContent).not.toContain(message);
    expect((await page.create()).profile).toBe("claude");
  } finally { page.done(); }
});

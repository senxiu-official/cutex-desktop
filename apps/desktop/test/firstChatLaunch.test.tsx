// @vitest-environment jsdom
import { act, StrictMode, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProfileItem } from "../src/shared/ipc";
import { FirstChatLaunch } from "../src/renderer/src/modules/start/FirstChatLaunch";
import { getStartState } from "../src/renderer/src/modules/start/state";
import { useFirstChatSessions } from "../src/renderer/src/lib/firstChatSession";
import { recoveryFor, useFirstAgentRecovery, useRetainedCreate, useUnresolvedCreate } from "../src/renderer/src/lib/firstAgent";
import { FirstChatHints } from "../src/renderer/src/components/FirstChatHints";
import { zhCN } from "../src/renderer/src/lib/firstAgentMessages";

const fx = vi.hoisted(() => ({
  createAgent: vi.fn(), sessionAction: vi.fn(), openAgent: vi.fn(), refreshHostSidebar: vi.fn(), submit: vi.fn(),
  profileModels: vi.fn(), pick: vi.fn(), back: vi.fn(),
  names: [] as string[], accounts: [] as string[],
  features: new Set(["human-agent-scratch-cwd", "launch-approvals-reviewer"]),
}));
vi.mock("../src/renderer/src/store", () => ({
  useApp: Object.assign((read: (s: typeof fx) => unknown) => read(fx), { getState: () => fx }),
  featuresOf: () => fx.features,
  sidebarOf: () => ({ active: fx.names.map(displayName => ({ displayName, cutexSessionId: "stranger" })) }),
}));
vi.mock("../src/renderer/src/bridge", () => ({ apiFor: () => fx }));
vi.mock("../src/renderer/src/lib/profileSnapshot", () => ({ cachedProfileList: () => ({ profiles: fx.accounts.map(name => ({ name })) }) }));
vi.mock("../src/renderer/src/lib/settingsHost", () => ({ setSettingsHost: vi.fn() }));
vi.mock("../src/renderer/src/lib/remoteMode", () => ({ folderPickBlockedOn: () => false, pickDirectory: fx.pick }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: keyof typeof zhCN) => zhCN[key] ?? key }) }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Button: ({ onClick, disabled, children }: { onClick: () => void; disabled: boolean; children: ReactNode }) =>
    <button disabled={disabled} onClick={onClick}>{children}</button>,
  TextInput: ({ value }: { value: string }) => <input readOnly value={value} />,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root, el: HTMLDivElement;
const profile = { id: "a", name: "DS key", cliKind: "codex", authPresent: true } as ProfileItem;
const mount = (p = profile, model = "deepseek-v4-flash") => act(async () => {
  root.render(<StrictMode><FirstChatLaunch hostId="local" profile={p} model={model} onBack={fx.back} /></StrictMode>);
});
const click = async (text: string) => act(async () => {
  const button = [...el.querySelectorAll("button")].find(b => b.textContent === text);
  expect(button?.disabled).toBe(false);
  button!.click();
});
beforeEach(() => {
  vi.resetAllMocks();
  fx.names = []; fx.accounts = [];
  fx.features.add("human-agent-scratch-cwd");
  fx.features.add("human-create-agent");
  fx.createAgent.mockResolvedValue({ cutexSessionId: "our-id" });
  fx.sessionAction.mockResolvedValue(undefined);
  fx.openAgent.mockResolvedValue(undefined);
  fx.refreshHostSidebar.mockResolvedValue(undefined);
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
  useFirstChatSessions.setState({}, true);
  useUnresolvedCreate.setState({}, true);
  useRetainedCreate.setState({}, true);
  useFirstAgentRecovery.setState({}, true);
  expect(fx.submit).not.toHaveBeenCalled();
});

it("opens the confirmed session once under StrictMode, without any task or extra writable roots", async () => {
  await mount();
  expect(fx.createAgent).toHaveBeenCalledExactlyOnceWith({
    name: "助手", profile: "DS key", requestId: expect.any(String), start: false,
    launch: { model: "deepseek-v4-flash", sandbox: "workspace-write", approvalPolicy: "on-request",
      networkAccess: true, writableRoots: [], approvalsReviewer: "user" },
  });
  expect(fx.sessionAction).toHaveBeenCalledExactlyOnceWith("our-id", "cutex/runtime/online", { openVisibleTerminal: false }, "local");
  expect(fx.openAgent).toHaveBeenCalledExactlyOnceWith("our-id", "local");
  expect(getStartState().agent).toEqual({ hostId: "local", sessionId: "our-id" });
  await act(async () => root.render(null));
  await mount();
  expect(fx.createAgent).toHaveBeenCalledTimes(1);
  expect(fx.sessionAction).toHaveBeenCalledTimes(1);
});

it("reserves profile, active and rejected names before choosing a suffix", async () => {
  fx.accounts = ["助手"];
  fx.names = ["助手2"];
  fx.createAgent.mockRejectedValueOnce(new Error("name_is_profile"));
  await mount();
  const [a, b] = fx.createAgent.mock.calls.map(([r]) => r);
  expect([a.name,b.name]).toEqual(["助手3","助手4"]);
  expect(a.requestId).not.toBe(b.requestId);
  expect(fx.openAgent).toHaveBeenCalledExactlyOnceWith("our-id", "local");
});

it("recovers a timeout only on explicit replay of the same request, never by matching names", async () => {
  fx.createAgent.mockRejectedValueOnce(new Error("request_timeout"));
  await mount();
  fx.names = ["助手"];
  await act(async () => root.render(null));
  await mount();
  expect(fx.createAgent).toHaveBeenCalledTimes(1);
  expect(fx.openAgent).not.toHaveBeenCalled();
  await click(zhCN["firstAgent.recover"]);
  expect(fx.createAgent.mock.calls[0]).toEqual(fx.createAgent.mock.calls[1]);
  expect(fx.openAgent).toHaveBeenCalledExactlyOnceWith("our-id", "local");
  expect(recoveryFor("local", "our-id")(useFirstAgentRecovery.getState())?.task).toBe(false);
});

it.each(["agent_name_taken", "agent_name_conflict", "request_outcome_unknown"])("does not retry or adopt a session for %s", async code => {
  fx.createAgent.mockRejectedValueOnce(new Error(code));
  await mount();
  expect(fx.createAgent).toHaveBeenCalledTimes(1);
  expect(fx.openAgent).not.toHaveBeenCalled();
  expect(fx.sessionAction).not.toHaveBeenCalled();
});

it("hands a partially saved session to S5 instead of a second create", async () => {
  fx.createAgent.mockRejectedValueOnce({ code: "agent_setup_incomplete", details: {
    cutexSessionId: "saved", step: "start", startRetryable: true, startError: { code: "launch_access_denied" },
  } });
  await mount();
  expect(fx.openAgent).toHaveBeenCalledExactlyOnceWith("saved", "local");
  await recoveryFor("local", "saved")(useFirstAgentRecovery.getState())!.retry!(false);
  expect(fx.sessionAction).toHaveBeenCalledExactlyOnceWith("saved", "cutex/runtime/online", { openVisibleTerminal: false }, "local");
  expect(fx.createAgent).toHaveBeenCalledTimes(1);
});

it("retries access once and requires an explicit folder change before using another path", async () => {
  fx.createAgent.mockRejectedValueOnce(new Error("agent_creation_access_denied")).mockRejectedValueOnce(new Error("agent_creation_access_denied"));
  fx.pick.mockResolvedValue("/chosen");
  await mount();
  expect(fx.createAgent).toHaveBeenCalledTimes(2);
  expect(fx.createAgent.mock.calls[0]).toEqual(fx.createAgent.mock.calls[1]);
  await click(zhCN["firstChat.changeFolder"]);
  expect(fx.createAgent).toHaveBeenCalledTimes(2);
  await click(zhCN["firstChat.open"]);
  expect(fx.createAgent.mock.calls[2]![0].cwd).toBe("/chosen");
  expect(fx.createAgent.mock.calls[2]![0].requestId).not.toBe(fx.createAgent.mock.calls[0]![0].requestId);
});

it("only retries starting the same session after launch access denial", async () => {
  fx.sessionAction.mockRejectedValueOnce(new Error("launch_access_denied"));
  await mount();
  expect(fx.sessionAction).toHaveBeenCalledTimes(2);
  expect(fx.createAgent).toHaveBeenCalledTimes(1);
  expect(fx.openAgent).toHaveBeenCalledExactlyOnceWith("our-id", "local");
});

it("uses explicit Claude approval and never inherits a bypass-only default", async () => {
  const claude = { ...profile, cliKind: "claude", claudeLaunchPermissionModes: ["bypassPermissions"] } as ProfileItem;
  await mount(claude, "sonnet");
  expect(fx.createAgent).not.toHaveBeenCalled();
  expect(el.textContent).toContain(zhCN["firstChat.permissionsMissing"]);
  await act(async () => root.render(null));
  await mount({ ...claude, claudeLaunchPermissionModes: ["default","bypassPermissions"] }, "sonnet");
  expect(fx.createAgent.mock.calls[0]![0].launch).toEqual({ model: "sonnet", claudePermissionMode: "default" });
});

it("resolves a single visible model, asks on multiple options and honors the selected candidate", async () => {
  fx.profileModels.mockResolvedValue({ models: [{ id: "hidden", hidden: true }, { id: "m1" }, { id: "m2" }] });
  await mount(profile, "");
  expect(fx.createAgent).not.toHaveBeenCalled();
  expect(el.textContent).toContain("start.message.model.needed");
  expect(el.textContent).toContain("选择模型后会创建助手并打开对话。所选模型只用于这位助手。助手会在临时文件夹里工作。");
  await click("m2");
  expect(fx.createAgent.mock.calls[0]![0].launch.model).toBe("m2");
});

it("explains model actions without promising a temporary folder on older hosts", async () => {
  fx.features.delete("human-agent-scratch-cwd");
  fx.profileModels.mockResolvedValue({ models: [{ id: "m1" }, { id: "m2" }] });
  await mount(profile, "");
  expect(el.textContent).toContain("选择模型后会创建助手并打开对话");
  expect(el.textContent).not.toContain("临时文件夹");
  expect(el.querySelector("button:disabled")?.textContent).toBe("m1");
  expect(fx.createAgent).not.toHaveBeenCalled();
});

it("shows the launched model and never claims a restricted workspace for a wider runtime", async () => {
  await mount();
  const session = useFirstChatSessions.getState().local!;
  const onOpen = vi.fn();
  const hints = (sandbox: string) => <FirstChatHints onOpen={onOpen} session={session} profile={null} model={null}
    sandbox={sandbox} approval="on-request" extraRoots={false} claudeMode={null} />;
  await act(async () => root.render(hints("workspaceWrite")));
  expect(el.textContent).toBe("DS keydeepseek-v4-flash只能改临时文件夹");
  await click("deepseek-v4-flash");
  await click("只能改临时文件夹");
  expect(onOpen.mock.calls).toEqual([["model"], ["permissions"]]);
  expect(fx.sessionAction).toHaveBeenCalledTimes(1);
  await act(async () => root.render(hints("dangerFullAccess")));
  expect(el.textContent).not.toContain("只能改临时文件夹");
});

it("uses the sole visible model when the account has no default", async () => {
  fx.profileModels.mockResolvedValue({ models: [{ id: "m1" }, { id: "hidden", visibility: "hide" }] });
  await mount(profile, "");
  expect(fx.createAgent).toHaveBeenCalledTimes(1);
  expect(fx.createAgent.mock.calls[0]![0].launch.model).toBe("m1");
});

it("uses a sole host candidate once after a definitive model refusal", async () => {
  const refused = Object.assign(new Error("profile_model_unset"), { diagnostic: {
    code: "profile_model_unset", candidateModels: ["new-model"],
  } });
  fx.createAgent.mockRejectedValueOnce(refused);
  await mount();
  expect(fx.createAgent).toHaveBeenCalledTimes(2);
  const [first, next] = fx.createAgent.mock.calls.map(([value]) => value);
  expect(next.launch.model).toBe("new-model");
  expect(first.requestId).not.toBe(next.requestId);
  expect(fx.profileModels).not.toHaveBeenCalled();
});

it("coalesces remounts during create and does not create on a host without a scratch folder", async () => {
  fx.features.delete("human-agent-scratch-cwd");
  await mount();
  expect(fx.createAgent).not.toHaveBeenCalled();
  await act(async () => root.render(null));
  fx.features.add("human-agent-scratch-cwd");
  fx.features.add("human-create-agent");
  let finish!: (value: unknown) => void;
  fx.createAgent.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await mount();
  await act(async () => root.render(null));
  await mount();
  await act(async () => finish({ cutexSessionId: "pinned" }));
  expect(fx.createAgent).toHaveBeenCalledTimes(1);
  expect(fx.openAgent).toHaveBeenCalledExactlyOnceWith("pinned", "local");
});

it("keeps a stopped session for inspection when the runtime substituted different permissions", async () => {
  fx.createAgent.mockResolvedValueOnce({ cutexSessionId: "stopped", permissionFallback: "not supported" });
  await mount();
  expect(fx.sessionAction).not.toHaveBeenCalled();
  expect(fx.openAgent).toHaveBeenCalledExactlyOnceWith("stopped", "local");
  expect(recoveryFor("local", "stopped")(useFirstAgentRecovery.getState())?.retry).toBeUndefined();
  expect(useFirstChatSessions.getState().local?.permissionFallback).toBe(true);
});

it.each(["request_outcome_unknown", "http_502", "host", "empty"])("dismisses %s locally and pins the request across a remount", async code => {
  if (code === "empty") fx.createAgent.mockResolvedValueOnce({ cutexSessionId: "" });
  else if (code === "host") fx.createAgent.mockRejectedValueOnce({ code: "agent_name_taken", outcomeUnknown: true });
  else fx.createAgent.mockRejectedValueOnce(new Error(code));
  await mount();
  fx.names = ["助手"];
  expect(el.textContent).not.toContain(zhCN["firstAgent.rename"]);
  await click(zhCN["firstAgent.refresh"]);
  expect(fx.createAgent).toHaveBeenCalledTimes(1);
  await click(zhCN["firstAgent.abandon"]);
  expect(useUnresolvedCreate.getState()).toEqual({});
  await act(async () => root.render(null));
  await mount();
  expect(fx.createAgent).toHaveBeenCalledTimes(1);
  expect(fx.openAgent).not.toHaveBeenCalled();
  await click(zhCN["firstAgent.recover"]);
  expect(fx.createAgent).toHaveBeenCalledTimes(2);
  expect(fx.createAgent.mock.calls[1]).toEqual(fx.createAgent.mock.calls[0]);
  expect(fx.openAgent).toHaveBeenCalledExactlyOnceWith("our-id", "local");
  expect(fx.sessionAction).not.toHaveBeenCalled();
});

it("requires a deliberate new name on a definitive conflict", async () => {
  fx.createAgent.mockRejectedValueOnce(new Error("agent_name_taken"));
  await mount();
  await click(zhCN["firstAgent.rename"]);
  expect(fx.createAgent).toHaveBeenCalledTimes(1);
  expect(el.querySelector("input")?.value).toBe("助手2");
  await click(zhCN["firstAgent.retry"]);
  const [a, b] = fx.createAgent.mock.calls.map(([r]) => r);
  expect(b).toEqual({ ...a, name: "助手2", requestId: expect.any(String) });
  expect(b.requestId).not.toBe(a.requestId);
  expect(fx.openAgent).toHaveBeenCalledExactlyOnceWith("our-id", "local");
});

it("does not create on an unsupported host, or replay after capability loss", async () => {
  fx.features.delete("human-create-agent");
  await mount();
  expect(el.textContent).toContain("firstChat.upgrade");
  expect(fx.createAgent).not.toHaveBeenCalled();
  fx.createAgent.mockRejectedValueOnce(new Error("request_timeout"));
  fx.features.add("human-create-agent");
  await mount();
  expect(el.textContent).toContain(zhCN["firstAgent.recover"]);
  fx.features.delete("human-create-agent");
  await mount();
  expect(el.textContent).not.toContain(zhCN["firstAgent.recover"]);
  await click(zhCN["firstAgent.refresh"]);
  expect(fx.createAgent).toHaveBeenCalledTimes(1);
  expect(fx.openAgent).not.toHaveBeenCalled();
});

it.each(["expired", "replaced"])("never recreates after abandonment if the operation is %s", async reason => {
  const { fireHostReset } = await import("../src/renderer/src/lib/hostSwitch");
  fx.createAgent.mockRejectedValueOnce(new Error("request_timeout"));
  await mount();
  if (reason === "expired") {
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 86_400_001);
    try { await click(zhCN["firstAgent.abandon"]); } finally { now.mockRestore(); }
  } else {
    act(() => fireHostReset("local"));
    await click(zhCN["firstAgent.abandon"]);
  }
  expect(el.textContent).toContain(zhCN["firstAgent.noReplay"]);
  expect(el.textContent).not.toContain(zhCN["firstAgent.recover"]);
  expect(fx.createAgent).toHaveBeenCalledTimes(1);
});

it("retains a chosen model across dismissal and does not treat a later name conflict as a receipt", async () => {
  fx.profileModels.mockResolvedValue({ models: [{ id: "m1" }, { id: "m2" }] });
  fx.createAgent.mockRejectedValueOnce(new Error("http_502")).mockRejectedValueOnce(new Error("agent_name_taken"));
  await mount(profile, "");
  await click("m2");
  await click(zhCN["firstAgent.abandon"]);
  await act(async () => root.render(null));
  await mount(profile, "");
  await click(zhCN["firstAgent.recover"]);
  expect(fx.createAgent.mock.calls[1]).toEqual(fx.createAgent.mock.calls[0]);
  expect(el.textContent).not.toContain(zhCN["firstAgent.rename"]);
  expect(fx.openAgent).not.toHaveBeenCalled();
  expect(fx.sessionAction).not.toHaveBeenCalled();
});

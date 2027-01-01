// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { agentDiagnosticWire, readAgentDiagnostic } from "../src/shared/agentDiagnostics";
import { firstAgent, firstAgentIssue, useFirstAgentRecovery, recoveryFor, unresolvedFor, useUnresolvedCreate } from "../src/renderer/src/lib/firstAgent";
import { FirstAgentNotice, FirstAgentRecovery } from "../src/renderer/src/components/FirstAgentNotice";
import { zhCN, en } from "../src/renderer/src/lib/firstAgentMessages";
import { NO_PROGRESS } from "../src/renderer/src/lib/newAgentSteps";

const app = vi.hoisted(() => ({
  refreshInputs: vi.fn(), refreshAdmission: vi.fn(), refreshHostSidebar: vi.fn(), openSettings: vi.fn(),
}));
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => app } }));
vi.mock("../src/renderer/src/lib/settingsHost", () => ({ setSettingsHost: vi.fn() }));
vi.mock("../src/renderer/src/i18n", () => ({
  useI18n: () => ({ t: (key: keyof typeof zhCN, vars: { name?: string } = {}) => (zhCN[key] ?? key).replace("{name}", vars.name ?? "") }),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
afterEach(() => {
  useFirstAgentRecovery.setState({}, true);
  useUnresolvedCreate.setState({}, true);
  vi.clearAllMocks();
});
const detail = { stage: "runtime_spawn", path: "C:\\a b\\<img src=x>", osCode: 5, recovery: "checkPathAccess" };
function wire(code: string, details: unknown, retryable = false) {
  const text = agentDiagnosticWire({ code, details, retryable })!;
  return Object.assign(new Error(code + ": "), { diagnostic: readAgentDiagnostic(text) });
}
function harness() {
  const ops = {
    create: vi.fn(async () => "existing"),
    start: vi.fn(async () => {}),
    refresh: vi.fn(async () => {}),
    assignDirector: vi.fn(async () => {}),
    submit: vi.fn(async () => {}),
  };
  const open = vi.fn(async () => {});
  const done = vi.fn();
  const update = vi.fn();
  const run = () => firstAgent("other", ops, { name: "Robin", start: true, director: false, message: " hello " }, NO_PROGRESS, update, open, done);
  const row = () => recoveryFor("other", "existing")(useFirstAgentRecovery.getState());
  return { ops, run, open, done, update, row };
}
describe("first agent errors", () => {
  it("keeps only diagnostic fields, preserves the OS code and escapes path text", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(zhCN).sort());
    const text = agentDiagnosticWire({ code: "launch_access_denied", details: { ...detail, adoptRequest: "secret" }, retryable: true })!;
    expect(text).not.toContain("secret");
    expect(readAgentDiagnostic(text)).toMatchObject(detail);
    expect(readAgentDiagnostic("launch_access_denied:cutex-agent-diagnostic-v1:{")).toBeNull();
    const issue = firstAgentIssue(wire("launch_access_denied", detail, true));
    const div = document.createElement("div");
    const root = createRoot(div);
    const retry = vi.fn();
    act(() => root.render(h(FirstAgentNotice, { issue, host: "other", retry })));
    expect(div.textContent).toContain("主机没有访问权限");
    expect(div.textContent).toContain("启动运行程序");
    expect(div.textContent).toContain(detail.path);
    expect(div.querySelector("img")).toBeNull();
    act(() => Array.from(div.querySelectorAll("button")).find(b => b.textContent === "重试创建")!.click());
    expect(retry).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
  });
  it("takes only a host suggestion, never retries a name automatically", () => {
    const issue = firstAgentIssue(wire("name_is_profile", { suggestedName: "Robin", suggestion: "old" }, true));
    expect(issue).toMatchObject({ name: true, retry: false, d: { suggestedName: "Robin" } });
    const div = document.createElement("div");
    const root = createRoot(div);
    const useName = vi.fn();
    act(() => root.render(h(FirstAgentNotice, { issue, host: "other", useName })));
    expect(useName).not.toHaveBeenCalled();
    act(() => div.querySelector("button")!.click());
    expect(useName).toHaveBeenCalledWith("Robin");
    act(() => root.unmount());
  });
  it.each(["inspectSavedNative", "adoptSavedNative"])("respects %s even for retryable errors", recovery => {
    const issue = firstAgentIssue(wire("agent_name_taken", { recovery, nativeThreadId: "n", suggestedName: "no" }, true));
    expect(issue).toMatchObject({ saved: true, retry: false, name: false, d: { thread: "n" } });
  });
  it.each([true, false])("opens a partially created agent and obeys startRetryable=%s", async startRetryable => {
    const h = harness();
    h.ops.create.mockRejectedValueOnce(wire("agent_setup_incomplete", {
      cutexSessionId: "existing", step: "start", startRetryable, startError: { code: "launch_access_denied", details: detail, outcomeUnknown: false },
    }));
    await h.run();
    expect(h.open).toHaveBeenCalledWith("existing", "other");
    expect(h.update).toHaveBeenCalledWith(expect.objectContaining({ agent: "existing" }));
    expect(h.row()?.issue.d).toMatchObject({ ...detail, startCode: "launch_access_denied" });
    expect(h.ops.start).not.toHaveBeenCalled();
    expect(h.ops.submit).not.toHaveBeenCalled();
    const retry = h.row()?.retry;
    if (!startRetryable) return expect(retry).toBeUndefined();
    await Promise.all([retry!(false), retry!(false)]);
    expect(h.ops.create).toHaveBeenCalledTimes(1);
    expect(h.ops.start).toHaveBeenCalledExactlyOnceWith("existing");
    expect(h.ops.submit).toHaveBeenCalledExactlyOnceWith("existing", "hello", []);
    expect(h.done).toHaveBeenCalledWith("existing");
    expect(h.row()).toBeUndefined();
  });
  it("keeps an ordinary start refusal on the right host and switches to message-only retry", async () => {
    const h = harness();
    h.ops.start.mockRejectedValueOnce(wire("launch_access_denied", detail));
    h.ops.submit.mockRejectedValueOnce(new Error("admission_busy: refused"));
    await h.run();
    expect(h.open).toHaveBeenCalledWith("existing", "other");
    expect(recoveryFor("local", "existing")(useFirstAgentRecovery.getState())).toBeUndefined();
    await h.row()?.retry!(false);
    expect(h.row()?.issue.step).toBe("message");
    await h.row()?.retry!(true);
    expect(h.ops.create).toHaveBeenCalledTimes(1);
    expect(h.ops.start).toHaveBeenCalledTimes(2);
    expect(h.ops.submit).toHaveBeenCalledTimes(2);
  });
  it("never starts again if the host reports an unknown nested start", async () => {
    const h = harness();
    h.ops.create.mockRejectedValueOnce(wire("agent_setup_incomplete", {
      cutexSessionId: "existing", step: "start", startRetryable: true, startError: { code: "launch_access_denied", details: detail, outcomeUnknown: true },
    }));
    await h.run();
    expect(h.row()?.issue.unknown).toBe(true);
    expect(h.row()?.retry).toBeUndefined();
    expect(h.ops.submit).not.toHaveBeenCalled();
  });
  it("keeps the original evidence without authorizing a replay", async () => {
    const h = harness();
    h.ops.create.mockRejectedValueOnce(wire("request_outcome_unknown", { originalCode: "launch_access_denied", originalDetails: detail }, true));
    await expect(h.run()).rejects.toMatchObject({ step: "create" });
    expect(unresolvedFor("other", "robin")(useUnresolvedCreate.getState())).toMatchObject({ retry: false, unknown: true, d: detail });
    expect(h.open).not.toHaveBeenCalled();
    await expect(h.run()).rejects.toMatchObject({ step: "create" });
    expect(h.ops.create).toHaveBeenCalledTimes(1);
    expect(unresolvedFor("other", "Jamie")(useUnresolvedCreate.getState())).toBeUndefined();
  });
  it.each(["connection reset", "request_outcome_unknown: lost", "user_input_in_progress: wait", "request_timed_out: wait", "http_502: proxy"])("only reads the conversation after %s", async message => {
    const fixture = harness();
    fixture.ops.submit.mockRejectedValueOnce(new Error(message));
    await fixture.run();
    expect(fixture.row()?.retry).toBeUndefined();
    const div = document.createElement("div");
    const root = createRoot(div);
    act(() => root.render(h(FirstAgentRecovery, { id: "existing", host: "other", online: true, starting: false })));
    expect(div.textContent).toContain("是否送达");
    expect(div.textContent).not.toContain("重试");
    await act(async () => div.querySelector("button")!.click());
    expect(app.refreshInputs).toHaveBeenCalledWith("existing", "other");
    expect(fixture.ops.submit).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
  });
});

it("does not replay a creation after the backend’s completed-request retention period", async () => {
  const h = harness();
  const replay = vi.fn(async () => "late");
  const now = vi.spyOn(Date, "now").mockReturnValue(1000);
  h.ops.create.mockRejectedValueOnce(new Error("socket closed"));
  try {
    await expect(firstAgent("other", h.ops, { name: "Robin", wizard: { folder: "", replay }, start: true, director: false }, NO_PROGRESS, h.update, h.open)).rejects.toMatchObject({ step: "create" });
    const pending = () => unresolvedFor("other", "")(useUnresolvedCreate.getState());
    expect(pending()?.resume).toBeDefined();
    now.mockReturnValue(1000 + 24 * 60 * 60 * 1000);
    await pending()!.resume!();
    expect(pending()?.resume).toBeUndefined();
    expect(replay).not.toHaveBeenCalled();
    expect(h.open).not.toHaveBeenCalled();
  } finally { now.mockRestore(); }
});

it("does not run a second creation while the original wizard is unmounted and the host is still working", async () => {
  const h = harness();
  let release!: (id: string) => void;
  h.ops.create.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const run = (name: string) => firstAgent("other", h.ops, { name, wizard: { folder: "" }, start: true, director: false }, NO_PROGRESS, h.update, h.open);
  const original = run("Robin");
  await run("Jamie");
  release("existing");
  await original;
  expect(h.ops.create).toHaveBeenCalledTimes(1);
  expect(h.open).toHaveBeenCalledExactlyOnceWith("existing", "other");
});

it("keeps unconfirmed, recoverable and edited guidance separate in both source languages", () => {
  expect(zhCN["firstAgent.createUnknownRetry"].replace("{button}", "创建并发送")).toBe("结果未确认，可以再按一次「创建并发送」，不会重复创建。");
  expect(zhCN["firstAgent.createUnknownChanged"]).toContain("请查看左侧列表，或选择「放弃这次」后再继续");
  expect(en["firstAgent.createUnknownRetry"].replace("{button}", "Create and send")).toContain("press “Create and send” again");
  expect(en["firstAgent.createUnknownChanged"]).toContain("Dismiss this attempt");
  for (const messages of [zhCN, en]) {
    for (const key of ["firstAgent.createUnknown", "firstAgent.createUnknownChanged"] as const) {
      expect(messages[key]).not.toMatch(/无法创建|没能创建|不会重复创建|couldn’t create|without creating a duplicate/i);
    }
  }
});

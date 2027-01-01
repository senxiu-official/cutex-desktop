// @vitest-environment jsdom
// The agent page's 管理 and 信息 (owner 2026-12-22, 方案 1): 编辑信息 is who the agent is (名称 · 徽章 · 备注 · 头像), so its
// setup leaves the start switches out (lib/menus identityInfoSetup); those switches are on 管理, each written the moment
// it is ticked (components/AgentStartSwitches); the header's 暂停 / 继续 is the menu's 暂停{{agent}} (./AgentPauseButton).
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  agentPause: vi.fn(async () => ({ agentPause: { cutexSessionId: "eva", phase: "pausing", requestedAt: "2026-12-22T01:00:00Z", by: "owner" }, changed: true })),
  agentResume: vi.fn(async (): Promise<unknown> => ({ agentPause: null, changed: true })),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api, apiFor: () => api, onEvent: () => () => {}, bridge: { on: () => () => {} } }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));

import { useApp } from "../src/renderer/src/store";
import { identityInfoSetup, type AgentInfoSetup } from "../src/renderer/src/lib/menus";
import { AgentStartSwitches, hasStartSwitches } from "../src/renderer/src/components/AgentStartSwitches";
import { AgentPauseButton } from "../src/renderer/src/modules/conversation/AgentPauseButton";
import { useAgentPauses } from "../src/renderer/src/lib/agentPause";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
document.body.append(host);
const root = createRoot(host);
afterEach(() => { act(() => root.render(null)); api.agentPause.mockClear(); api.agentResume.mockClear(); });

const row = (over: Record<string, unknown> = {}) => ({ cutexSessionId: "eva", displayName: "Eva", lifecycle: "active", revision: 1, runtime: { activeTurnId: null }, ...over });
function seed(features: string[], resource: Record<string, unknown>, sessionAction?: (...a: unknown[]) => Promise<unknown>) {
  useApp.setState({ features: new Set(features), sidebar: { active: [resource], hostRows: {} } as never, ...(sessionAction ? { sessionAction } : {}) } as never);
  useAgentPauses.setState({ byKey: {} });
}

it("编辑信息 without the start switches: nothing of them shown or saved", () => {
  const full = {
    session: row(), host: "local", name: "Eva", color: null, seed: "eva",
    initial: { avatar: null, note: "n", memoryInjection: false, autoOnlineOnBoot: true },
    options: { editName: true, realName: "Eva", combineColor: false, startLock: { host: "local", sessionId: "eva", name: "Eva" } },
    before: { avatar: null, note: "n" }, memory: false, autoOnline: true, current: () => true,
  } as unknown as AgentInfoSetup;
  const id = identityInfoSetup(full);
  expect(id.initial).toEqual({ avatar: null, note: "n" });
  expect(id.memory).toBeUndefined();
  expect(id.autoOnline).toBeUndefined();
  expect(id.options.startLock).toBeNull();
  // Who the agent is stays as it was.
  expect(id.options.editName).toBe(true);
  expect(id.before).toBe(full.before);
});

it("管理's start switches write the moment they are ticked; a refusal says so and the box goes back", async () => {
  const calls: unknown[][] = [];
  let fail = false;
  const resource = row({ memoryInjection: true, autoOnlineOnBoot: false });
  seed(["agent-memory-injection", "runtime-auto-online-on-boot"], resource, async (...a: unknown[]) => { calls.push(a); if (fail) throw new Error("refused"); });
  expect(hasStartSwitches(resource as never, "local", new Set(["agent-memory-injection"]))).toBe(true);
  expect(hasStartSwitches(resource as never, "local", new Set())).toBe(false);
  act(() => root.render(<AgentStartSwitches session={resource as never} hostId="local" />));
  const memory = () => host.querySelector("[data-testid=agent-start-memory]") as HTMLButtonElement;
  const auto = () => host.querySelector("[data-testid=agent-start-auto-online]") as HTMLButtonElement;
  expect(memory().getAttribute("aria-checked")).toBe("true");
  expect(auto().getAttribute("aria-checked")).toBe("false");
  await act(async () => { memory().click(); });
  await act(async () => { auto().click(); });
  expect(calls).toEqual([
    ["eva", "cutex/session/defaults/update", { patch: { memoryInjection: false } }, "local"],
    ["eva", "cutex/session/autoOnlineOnBoot/update", { enabled: true }, "local"],
  ]);
  fail = true;
  await act(async () => { memory().click(); });
  expect(host.querySelector("[data-testid=agent-start-memory-error]")!.textContent).toBe("conversation.agentPage.switchFailed");
  const error = host.querySelector("[data-testid=agent-start-memory-error]")!;
  expect(memory().getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
  // cutex's value again (the row did not change).
  expect(memory().getAttribute("aria-checked")).toBe("true");
});

it("both management panes route labels, controls and descriptions to their own agent", async () => {
  const active = ["eva", "alden"].map(cutexSessionId => row({ cutexSessionId, displayName: cutexSessionId, memoryInjection: true, autoOnlineOnBoot: false, ownerStartLocked: false }));
  const previous = useApp.getState();
  const calls: unknown[][] = [];
  useApp.setState({
    features: new Set(["agent-memory-injection", "runtime-auto-online-on-boot", "runtime-owner-start-lock"]),
    sidebar: { active, retired: [], hostRows: {} }, selectedId: "alden",
    refreshHostSidebar: async () => {},
    sessionAction: async (...args: unknown[]) => { calls.push(args); return { ownerStartLocked: true }; },
  } as never);
  try {
    act(() => root.render(<>{active.map(session => (
      <section key={session.cutexSessionId} data-session={session.cutexSessionId}>
        <AgentStartSwitches session={session as never} hostId="local" />
      </section>
    ))}</>));
    for (const sessionId of ["alden", "eva"]) {
      const pane = host.querySelector(`[data-session=${sessionId}]`)!;
      const labels = [...pane.querySelectorAll("label")];
      expect(labels).toHaveLength(3);
      for (const label of labels) {
        const control = label.parentElement!.querySelector("button[role=switch]")!;
        expect(label.control).toBe(control);
        const hint = document.getElementById(control.getAttribute("aria-describedby")!);
        expect(hint).toBe(label.parentElement!.querySelector("[role=tooltip]"));
        expect(hint).not.toBeNull();
      }
      for (const target of ["label", "button[role=switch]"]) {
        calls.length = 0;
        for (const control of pane.querySelectorAll<HTMLElement>(target)) await act(async () => { control.click(); });
        expect(calls.map(([agent, method, , hostId]) => [agent, method, hostId])).toEqual([
          [sessionId, "cutex/session/defaults/update", "local"],
          [sessionId, "cutex/session/autoOnlineOnBoot/update", "local"],
          [sessionId, "cutex/session/ownerStartLock/update", "local"],
        ]);
      }
    }
  } finally {
    act(() => root.render(null));
    useApp.setState(previous, true);
  }
});

it("开机自动上线 shows only where the host reports the agent's value; an archived agent has none", () => {
  seed(["agent-memory-injection", "runtime-auto-online-on-boot"], row());
  act(() => root.render(<AgentStartSwitches session={row() as never} hostId="local" />));
  expect(host.querySelector("[data-testid=agent-start-auto-online]")).toBeNull();
  expect(host.querySelector("[data-testid=agent-start-memory]")).not.toBeNull();
  const archived = row({ lifecycle: "retired", autoOnlineOnBoot: true });
  expect(hasStartSwitches(archived as never, "local", new Set(["agent-memory-injection", "runtime-auto-online-on-boot"]))).toBe(false);
});

it("the header's 暂停 / 继续 pauses and resumes the agent; nothing on a host without agent-pause", async () => {
  seed([], row());
  act(() => root.render(<AgentPauseButton hostId="local" sessionId="eva" />));
  expect(host.querySelector("[data-agent-page-pause]")).toBeNull();
  seed(["agent-pause"], row());
  act(() => root.render(<AgentPauseButton hostId="local" sessionId="eva" />));
  const button = () => host.querySelector("[data-agent-page-pause]") as HTMLButtonElement;
  expect(button().getAttribute("data-agent-page-pause")).toBe("running");
  expect(button().textContent).toBe("agentPause.pause");
  await act(async () => { button().click(); });
  expect(api.agentPause).toHaveBeenCalledTimes(1);
  seed(["agent-pause"], row({ agentPause: { cutexSessionId: "eva", phase: "paused", requestedAt: "2026-12-22T01:00:00Z", pausedAt: "2026-12-22T01:00:01Z", by: "owner" } }));
  act(() => root.render(<AgentPauseButton hostId="local" sessionId="eva" />));
  expect(button().getAttribute("data-agent-page-pause")).toBe("paused");
  expect(button().textContent).toBe("agentPause.resume");
  await act(async () => { button().click(); });
  expect(api.agentResume).toHaveBeenCalledTimes(1);
  // An archived agent (not in the live list): no button.
  useApp.setState({ sidebar: { active: [], hostRows: {} } as never } as never);
  act(() => root.render(<AgentPauseButton hostId="local" sessionId="eva" />));
  expect(host.querySelector("[data-agent-page-pause]")).toBeNull();
});

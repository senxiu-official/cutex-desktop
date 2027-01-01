// @vitest-environment jsdom
// Owner 2026-12-12: the Maidling card for Bohr (工作中) showed only 「…」, and no sub-agent showed its model or
// reasoning effort. A failed read now shows why and retries by itself (cutex's heavy-read refusal and its lost
// answer alike); the header names the model and effort from the parent's spawn call, else the child's thread.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRoot } from "react-dom/client";
import { act, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  state: { selectedId: "s1", selectedHost: null, hosts: null, sessions: {}, backgroundItems: {}, outbox: {}, features: new Set<string>(), byHost: {}, subTimelines: {} } as Record<string, unknown>,
  read: vi.fn<(sessionId: string, threadId: string, opts?: unknown) => Promise<unknown>>(),
  agents: new Map<string, unknown>(),
}));

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: { on: () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, p?: Record<string, unknown>) => (p ? `${key}(${Object.values(p).join(",")})` : key), locale: "en" }),
}));
vi.mock("../src/renderer/src/store", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  agentHost: () => "local",
  selectedSidebar: () => null,
  sessionApi: () => ({ subAgentThread: fx.read }),
  useApp: Object.assign((select: (s: unknown) => unknown) => select(fx.state), {
    getState: () => ({ ...fx.state, setSubAgentStatus: () => {} }),
    setState: () => {},
    subscribe: () => () => {},
  }),
}));
vi.mock("../src/renderer/src/modules/subagents/threadState", () => ({ useBoundSubAgents: () => fx.agents }));
vi.mock("../src/renderer/src/lib/background", async (importOriginal) => ({ ...(await importOriginal<object>()), useAgentRuntimeGeneration: () => 1 }));
vi.mock("../src/renderer/src/lib/ownerNotifyStore", async (importOriginal) => ({ ...(await importOriginal<object>()), useHostOwnerNotes: () => ({}) }));
vi.mock("../src/renderer/src/modules/react", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSlot: () => [],
  useModuleEnabled: () => false,
  usePlacement: () => () => "show",
}));
vi.mock("../src/renderer/src/lib/foldView", () => ({ useMessageFold: () => ({ overflowing: false, canFold: false, folded: false, setFolded: () => {} }) }));
vi.mock("../src/renderer/src/components/Foldable", () => ({ Foldable: ({ children }: { children: unknown }) => children }));

const { SubagentThreadBody } = await import("../src/renderer/src/modules/subagents/SubagentThread");

const child = JSON.parse(readFileSync(resolve(__dirname, "fixtures/subagent-read/r77-running-child.json"), "utf8")) as { threadReadLight: { thread: Record<string, unknown> }; turnsListFull: { data: unknown[] } };
const THREAD = String(child.threadReadLight.thread.id);
const answer = { ...child.threadReadLight, thread: { ...child.threadReadLight.thread, turns: child.turnsListFull.data } };

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  fx.read.mockReset();
  fx.agents = new Map();
  fx.state.subTimelines = {};
  // The card's timeline lives in the store; keep what the card sets.
  fx.state.setSubTimeline = (threadId: string, timeline: unknown) => {
    fx.state.subTimelines = { ...(fx.state.subTimelines as object), [threadId]: { timeline, version: 1 } };
  };
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  vi.useRealTimers();
});

async function mount() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(h(SubagentThreadBody, { instance: { id: "i1", state: { threadId: THREAD } } as never, sessionId: "s1" } as never));
  });
}

describe("sub-agent card read", () => {
  it("shows why a refused read failed and retries it by itself", async () => {
    fx.read.mockRejectedValueOnce(new Error("Error invoking remote method 'subAgentThread': CutexApiError: heavy_read_capacity_exceeded: heavy reads are busy"));
    fx.read.mockRejectedValueOnce(new Error("Error invoking remote method 'subAgentThread': CutexApiError: request_outcome_unknown: cutex lost the native response"));
    fx.read.mockResolvedValue(answer);
    await mount();
    let line = host!.querySelector("[data-read-issue]");
    expect(line?.getAttribute("data-read-issue")).toBe("retrying");
    expect(line?.textContent).toContain("subagents.card.readRetrying");
    expect(line?.getAttribute("title")).toContain("heavy_read_capacity_exceeded");
    expect(fx.read).toHaveBeenCalledTimes(1);
    expect(fx.read.mock.calls[0]![2]).toBeUndefined();

    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    line = host!.querySelector("[data-read-issue]");
    expect(line?.getAttribute("data-read-issue")).toBe("retrying");
    expect(line?.getAttribute("title")).toContain("request_outcome_unknown");

    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    expect(fx.read).toHaveBeenCalledTimes(3);
    expect(host!.querySelector("[data-read-issue]")).toBeNull();
    expect(host!.textContent).not.toContain("…");
  });

  it("names the model and effort from the spawn call", async () => {
    fx.agents = new Map([[THREAD, { threadId: THREAD, name: "Hegel", task: null, status: "running", message: null, nickname: "Hegel", role: null, path: null, model: "gpt-5.4", effort: "medium" }]]);
    fx.read.mockResolvedValue(answer);
    await mount();
    const model = host!.querySelector("[data-subagent-model]");
    expect(model?.textContent).toBe("gpt-5.4 · medium"); // the test t() has no level names: effortName shows the id
    expect(model?.getAttribute("title")).toContain("subagents.card.modelTip(gpt-5.4)");
  });

  it("falls back to the child's own model when the spawn row is not loaded", async () => {
    fx.read.mockResolvedValue(answer);
    await mount();
    expect(host!.querySelector("[data-subagent-model]")?.textContent).toBe("gpt-5.4");
  });
});

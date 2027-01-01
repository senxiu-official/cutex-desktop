// lib/operationAgent: where a 后台操作 item's agent belongs (project name, "" = 独立, null = not listed) and opening it,
// reading the host's archived agents first when the agent may be one of them.
import { beforeEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => {
  const state = {
    index: new Map<string, { hostId: string; session: { cutexSessionId: string }; row?: { projectId?: string | null } }>(),
    sidebars: {} as Record<string, unknown>,
    ensureArchived: vi.fn(async () => {}),
    openAgent: vi.fn(async () => {}),
  };
  return { state };
});
vi.mock("../src/renderer/src/lib/agentLook", () => ({ agentIndex: (s: typeof fx.state) => s.index }));
vi.mock("../src/renderer/src/store", () => ({
  useApp: { getState: () => fx.state },
  sidebarOf: (s: typeof fx.state, hostId: string) => s.sidebars[hostId] ?? null,
}));

const { agentMaybeUnread, agentPlace, openOperationAgent } = await import("../src/renderer/src/lib/operationAgent");
const s = fx.state as never;

beforeEach(() => {
  fx.state.index = new Map([
    ["a", { hostId: "local", session: { cutexSessionId: "a" }, row: { projectId: "reader" } }],
    ["b", { hostId: "local", session: { cutexSessionId: "b" }, row: { projectId: null } }],
    ["c", { hostId: "local", session: { cutexSessionId: "c" }, row: { projectId: "gone" } }],
    ["r", { hostId: "remote", session: { cutexSessionId: "r" }, row: { projectId: "reader" } }],
  ]);
  fx.state.sidebars = { local: { projects: { projects: [{ project_id: "reader", presentation: { display_name: "Reader" } }] } } };
  fx.state.ensureArchived.mockClear();
  fx.state.openAgent.mockClear();
});

it("names the project, 独立, or the project ID when the list lacks it; null for an agent not listed", () => {
  expect(agentPlace(s, "local", "a")).toBe("Reader");
  expect(agentPlace(s, "local", "b")).toBe("");
  expect(agentPlace(s, "local", "c")).toBe("gone");
  expect(agentPlace(s, "local", "x")).toBeNull();
});

it("looks only on the operation's host", async () => {
  expect(agentPlace(s, "local", "r")).toBeNull();
  expect(agentPlace(s, "remote", "a")).toBeNull();
  expect(await openOperationAgent("local", "r")).toBe(false);
  expect(fx.state.openAgent).not.toHaveBeenCalled();
});

it("opens a listed agent on its host without reading the archived ones", async () => {
  expect(await openOperationAgent("local", "a")).toBe(true);
  expect(fx.state.ensureArchived).not.toHaveBeenCalled();
  expect(fx.state.openAgent).toHaveBeenCalledWith("a", "local");
});

it("reads the host's archived agents first when the agent may be one of them", async () => {
  fx.state.sidebars.local = { archivedPending: { count: 4 } };
  expect(agentMaybeUnread(s, "local", "z")).toBe(true);
  expect(agentMaybeUnread(s, "local", "a")).toBe(false);
  fx.state.ensureArchived.mockImplementationOnce(async () => {
    fx.state.index.set("z", { hostId: "local", session: { cutexSessionId: "z" } });
  });
  expect(await openOperationAgent("local", "z")).toBe(true);
  expect(fx.state.ensureArchived).toHaveBeenCalledWith("local");
  expect(fx.state.openAgent).toHaveBeenCalledWith("z", "local");
});

it("says false when the host still does not list it after the read", async () => {
  fx.state.sidebars.local = { archivedPending: { count: 4 } };
  expect(await openOperationAgent("local", "gone-for-good")).toBe(false);
  expect(fx.state.openAgent).not.toHaveBeenCalled();
});

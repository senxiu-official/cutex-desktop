// @vitest-environment jsdom
import { act, createElement as h, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RawItem } from "../src/renderer/src/lib/timeline";
import { standardToolRow } from "../src/renderer/src/lib/standardToolRows";
const peerFixture = vi.hoisted(() => ({ peers: vi.fn(), agents: vi.fn(), pictures: vi.fn(), event: new Set<(value: unknown) => void>() }));
vi.mock("../src/renderer/src/bridge", () => ({
 api: {},
 apiFor: (host: string) => ({ peers: () => peerFixture.peers(host), peerAgents: (peer: string) => peerFixture.agents(host, peer), agentAvatarPicture: (id: string, version: string) => peerFixture.pictures(host, id, version) }),
 bridge: { apiFor: () => ({}), on: (name: string, listener: (value: unknown) => void) => {
  if (name === "hostEvent") peerFixture.event.add(listener);
  return () => peerFixture.event.delete(listener);
 } },
 onEvent: () => () => {}, cleanIpcMessage: (m: string) => m,
}));
vi.mock("../src/renderer/src/i18n", () => ({
  useI18n: () => ({ t: (k: string, v?: Record<string, unknown>) => {
    if (k === "unknownCode.with" && v) return `${v.words} (${v.code})`;
    if (k === "conversation.tools.agentsNamed") return `${k} {who}`;
    return v ? `${k}:${v.n}` : k;
  } }),
}));
const { StandardToolRow } = await import("../src/renderer/src/modules/conversation/StandardToolRow");
const { ConversationScope } = await import("../src/renderer/src/lib/conversationScope");
const { Who } = await import("../src/renderer/src/components/Parties");
const { resetRemotePictures } = await import("../src/renderer/src/lib/agentPictureRemote");
const { useApp } = await import("../src/renderer/src/store");
const initialApp = useApp.getState();
const native = (tool: string, args: unknown = {}, over = {}): RawItem => ({ type: "dynamicToolCall", namespace: "claude", tool, arguments: args, id: "native", status: "completed", success: true, contentItems: [{ type: "inputText", text: "returned text" }], ...over }) as RawItem;
const command = (actions: unknown[]): RawItem => ({ type: "commandExecution", id: "cmd", command: "rg needle src", commandActions: actions, status: "completed", aggregatedOutput: "src/a.ts:10:needle", exitCode: 0 }) as RawItem;
const list = (result: unknown, over = {}): RawItem => ({ type: "mcpToolCall", server: "cutex", tool: "agent_list", arguments: { limit: 5 }, result: { structuredContent: result }, id: "list", status: "completed", ...over }) as RawItem;
const agentId = "cutex.00000000-0000-4000-8000-000000000001";
const east = "ci-" + "a".repeat(32);
const west = "ci-" + "b".repeat(32);
const remotePage = (peerId: string, name: string, count: number, offline: number) => ({
 peerId, label: "lab", agents: [{ id: agentId, name, status: "idle" }], agentCount: count, offlineCount: offline,
});
describe("structured common tools", () => {
 it("Read keeps path/range and accepts JSON arguments", () => {
  const m = standardToolRow(native("Read", JSON.stringify({ file_path: "C:/work/a.ts", offset: 12, limit: 30, pages: "1-2" })))!;
  expect(m.summary).toBe("C:/work/a.ts:12"); expect(m.fields).toContainEqual({ name: "limit", value: "30" }); expect(m.fields).toContainEqual({ name: "pages", value: "1-2" });
 });
 it("Codex/old Claude read, search and listFiles actions use structured fields", () => {
  expect(standardToolRow(command([{ type: "read", path: "src/a.ts", name: "a.ts" }]))?.kind).toBe("read");
  expect(standardToolRow(command([{ type: "search", query: "needle", path: "src" }]))?.summary).toBe("needle · src");
  expect(standardToolRow(command([{ type: "listFiles", path: "." }]))?.kind).toBe("search");
 });
 it("mixed/unknown/malformed and shell text stay generic", () => {
  for (const a of [[], [null], [{ type: "unknown", command: "cat a" }], [{ type: "read" }], [{ type: "read", path: "a" }, { type: "unknown", command: "rm b" }]]) expect(standardToolRow(command(a))).toBeNull();
  expect(standardToolRow({ ...command([]), command: "Read src/a.ts" })).toBeNull();
 });
 it("Grep/Glob retain scope/options without guessing result counts", () => {
  const m = standardToolRow(native("Grep", { pattern: "foo.*bar", path: "src", glob: "*.ts", "-i": true, output_mode: "content", head_limit: 20, "-A": 3 }))!;
  expect(m.fields).toContainEqual({ name: "-A", value: "3" }); expect(m.summary).toBe("foo.*bar · src"); expect(m.fields).toContainEqual({ name: "-i", value: "true" });
  expect(standardToolRow(native("Glob", { pattern: "**/*.tsx", path: "app" }))?.kind).toBe("search");
 });
 it("ToolSearch discovery is scoped to Claude and requires a query", () => {
  expect(standardToolRow(native("ToolSearch", { query: "select:mcp__cutex__agent_list", max_results: 3 }))?.kind).toBe("tools");
  for (const i of [native("Read", "{bad"), native("ToolSearch", []), native("Read", { file_path: "a" }, { namespace: "other" }), native("WebFetch", { url: "https://example.invalid" })]) expect(standardToolRow(i)).toBeNull();
 });
 it("agent inventory supports MCP structured/text and Claude dynamic results, including empty lists", () => {
  const data = { agents: [{ id: "agent-1", name: "Kai", status: "busy" }, null, { name: "bad" }], agents_total: 20, next_cursor: 5 };
  const m = standardToolRow(list(data))!;
  expect(m.agents).toEqual([{ id: "agent-1", name: "Kai", status: "busy", project: null, profile: null, model: null, runtime: null }]); expect(m.agentCount).toBe(1);
  // What Avatar draws for an agent the app does not hold (owner 2026-12-11).
  expect(standardToolRow(list({ agents: [{ id: "cutex.…064750", name: "model-packaging", project: "ml", profile: "gamma", model: "gpt-5.5", provider_runtime: "codex" }] }))?.agents[0]).toMatchObject({ project: "ml", profile: "gamma", model: "gpt-5.5", runtime: "codex" });
  expect(standardToolRow(list(null, { result: { content: [{ type: "text", text: JSON.stringify(data) }] } }))?.agents).toEqual(m.agents);
  expect(standardToolRow(native("agent_list", {}, { contentItems: [{ type: "inputText", text: JSON.stringify(data) }] }))?.agents).toEqual(m.agents);
  expect(standardToolRow(list({ agents: [] }))?.agentCount).toBe(0);
  expect(standardToolRow(list({ ok: false }))?.agentCount).toBeNull(); expect(standardToolRow(list(data, { server: "other" }))).toBeNull();
 });
 it("uses the requested peer pages and their counts, including the assistant shape with a duplicate top-level page", () => {
  const pageA = remotePage(east, "Remote East", 5, 2);
  const pageB = remotePage(west, "Remote West", 2, 1);
  const wrong = { ...remotePage("ci-" + "c".repeat(32), "Different Host", 7, 1), label: "somewhere" };
  const result = { agents: pageA.agents, agents_total: 500, agents_offline: 100, otherHosts: [pageA, pageB, wrong] };
  const model = standardToolRow(list(result, { arguments: { host: "lab" } }));
  expect(model?.agentCount).toBe(2);
  expect(model?.presence).toEqual({ online: 4, offline: 3 });
  expect(model?.agents.map(agent => [agent.name, agent.peer])).toEqual([
   ["Remote East", { label: "lab", id: east }], ["Remote West", { label: "lab", id: west }],
  ]);
  const restricted = { ...pageA, agents: [{ ...pageA.agents[0], mentionGrant: true }, { id: "cutex.…000001", name: "Old result" }] };
  const compact = standardToolRow(list({ agents: [], otherHosts: [restricted] }, { arguments: { host: "lab" } }));
  expect(compact?.agents.map(agent => agent.peer)).toEqual([{ label: "lab", id: null }, { label: "lab", id: null }]);
 });
});
let root: Root | undefined; let box: HTMLDivElement;
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
function mountElement(element: ReactElement) { box = document.createElement("div"); document.body.append(box); root = createRoot(box); act(() => root!.render(element)); }
function mount(item: RawItem) { mountElement(h(StandardToolRow, { item, sessionId: "eva" })); }
function update(item: RawItem) { act(() => root!.render(h(StandardToolRow, { item, sessionId: "eva" }))); }
function toggle() { act(() => box.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click()); }
afterEach(() => {
 if (root) act(() => root!.unmount());
 root = undefined;
 box?.remove();
 useApp.setState({ selectedHost: initialApp.selectedHost, hosts: initialApp.hosts, byHost: initialApp.byHost, sidebar: initialApp.sidebar, openAgent: initialApp.openAgent });
 peerFixture.peers.mockReset();
 peerFixture.agents.mockReset();
 peerFixture.pictures.mockReset();
 resetRemotePictures();
 vi.useRealTimers();
});
function receiveOnOtherHost() {
 const sidebar = { active: [{ cutexSessionId: agentId, displayName: "Wrong Local Agent" }], retired: [], projects: null, hostRows: {} };
 useApp.setState({
  sidebar, selectedHost: "receiver", hosts: { active: "local", hosts: [{ id: "local", label: "Focus" }, { id: "receiver", label: "SSH Host", conn: { epoch: "receiver-1" } }] },
  byHost: { receiver: { sidebar: null, daemon: { kind: "connected", baseUrl: "fixture" }, features: new Set(["peers-v2"]) } },
 } as never);
}
const paired = (id: string) => ({ id, label: "lab", enabled: true, state: "online", policy: { outbound: { visibility: "all" } } });
const sshPicture = "a".repeat(64);
const sshPictureUrl = "data:image/png;base64,cmVtb3Rl";
function sshAgents() {
 const sidebar = (displayName: string, model: string, avatar: object) => ({
  active: [{ cutexSessionId: agentId, displayName, createdAt: "2026-12-30T01:00:00Z",
   runtime: { status: "offline", runtimeGeneration: 1, backend: "codex" }, runtimeDefaults: { model }, avatarMode: "fixed", avatar }],
  retired: [], projects: null, hostRows: {},
 });
 receiveOnOtherHost();
 const remote = sidebar("SSH Agent", "claude-opus-4-6", { kind: "picture", version: sshPicture });
 useApp.setState(s => ({
  sidebar: sidebar("Focus Agent", "gpt-5.5", { kind: "emoji", value: "🦊" }),
  byHost: { receiver: { ...s.byHost.receiver, sidebar: remote } },
 }) as never);
 peerFixture.pictures.mockImplementation(async (host: string) => host === "receiver" ? { dataUrl: sshPictureUrl } : null);
 return remote;
}
describe("dedicated tool row interactions", () => {
 it("keeps one collapsed row while streaming; expansion survives completion and reveals full input/output", () => {
  const i = native("Read", { file_path: "src/a.ts", offset: 12, limit: 30 }, { status: "inProgress", contentItems: null }); mount(i);
  expect(box.querySelector('[data-tool-view="read"]')).not.toBeNull(); expect(box.querySelector(".animate-spin")).not.toBeNull(); expect(box.querySelector("pre")).toBeNull();
  toggle(); expect(box.textContent).toContain("offset12");
  update({ ...i, status: "completed", contentItems: [{ type: "inputText", text: "late reply" }] });
  expect(box.querySelector('button[aria-expanded="true"]')).not.toBeNull(); expect(box.querySelector("pre")?.textContent).toBe("late reply");
  toggle(); expect(box.querySelector("pre")).toBeNull();
 });
 it("search retains native options and full command output", () => {
  mount(command([{ type: "search", query: "needle", path: "src" }])); toggle(); expect(box.querySelector("pre")?.textContent).toBe("src/a.ts:10:needle");
 });
 it("discovery summarizes query, with max_results on expansion", () => {
  mount(native("ToolSearch", { query: "select:mcp__cutex__agent_list", max_results: 3 })); expect(box.textContent).toContain("conversation.tools.toolsLoaded"); expect(box.textContent).toContain("agent_list"); expect(box.textContent).not.toContain("mcp__cutex__"); toggle(); expect(box.textContent).toContain("max_results3");
 });
 it("agent lists show returned count, expandable identities and complete result pagination metadata", () => {
  mount(list({ agents: [{ id: "agent-1", name: "Kai", status: "busy" }], next_cursor: 10 })); expect(box.textContent).toContain("conversation.tools.agentPresence"); expect(standardToolRow(list({ agents: [{ id: "agent-1", name: "Kai", status: "busy" }] }))?.presence).toEqual({ online: 1, offline: 0 }); expect(box.querySelector("ul")).toBeNull(); toggle(); expect(box.querySelector("ul [data-who] .truncate")?.textContent).toBe("Kai"); expect(box.querySelector("ul")?.textContent).toMatch(/Kaiagent-1status.running$/); expect(box.querySelector("pre")?.textContent).toContain('"next_cursor": 10');
 });
 it("binds the named summary and expanded member to the SSH conversation host", async () => {
  const remote = sshAgents();
  const openAgent = vi.fn().mockResolvedValue(undefined);
  useApp.setState({ openAgent });
  const item = list({ agents: [{ id: agentId, name: "Stored SSH Agent" }] }, { arguments: { name: agentId } });
  const conversation = { paneId: "main", hostId: "receiver", sessionId: "eva", focused: true, visible: true };
  mountElement(h(ConversationScope.Provider, { value: conversation }, h(StandardToolRow, { item, sessionId: "eva" })));
  toggle();
  await act(async () => {});
  const members = () => [...box.querySelectorAll<HTMLElement>("[data-who]")];
  expect(members()).toHaveLength(2);
  for (const member of members()) {
   expect(member.querySelector(".truncate")?.textContent).toBe("SSH Agent");
   expect(member.querySelector('[data-avatar-frame="claude"] img')?.getAttribute("src")).toBe(sshPictureUrl);
   expect(member.getAttribute("role")).toBe("link");
   expect(member.querySelector("[data-who-host]")).toBeNull();
  }
  expect(peerFixture.pictures.mock.calls).toEqual([["receiver", agentId, sshPicture]]);
  act(() => members()[0]!.click());
  expect(openAgent).toHaveBeenCalledWith(agentId, "receiver", { requireListedHost: true });
  act(() => useApp.setState(s => ({ byHost: { receiver: { ...s.byHost.receiver!, sidebar: { ...remote, active: [] } } } }) as never));
  for (const member of members()) {
   expect(member.querySelector(".truncate")?.textContent).toBe("Stored SSH Agent");
   expect(member.getAttribute("role")).toBeNull();
   expect(member.querySelector("[data-avatar-frame]")).toBeNull();
  }
  expect(box.textContent).not.toContain("Focus Agent");
  expect(peerFixture.pictures).toHaveBeenCalledTimes(1);
 });
 it("keeps an explicit host on a shared Who label outside the tool row", async () => {
  vi.useFakeTimers();
  sshAgents();
  mountElement(h(Who, { id: agentId, name: "Stored SSH Agent", hostId: "receiver" }));
  await act(async () => {});
  expect(box.querySelector("[data-who] .truncate")?.textContent).toBe("SSH Agent");
  expect(box.querySelector("[data-who-host]")?.textContent).toBe("@SSH Host");
  expect(box.querySelector('[data-avatar-frame="claude"] img')?.getAttribute("src")).toBe(sshPictureUrl);
  act(() => box.querySelector<HTMLElement>("[data-who]")!.focus());
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  const hover = document.querySelector(`[data-agent-card="${agentId}"]`);
  expect(hover?.textContent).toContain("SSH Agent");
  expect(hover?.querySelector('[data-avatar-frame="claude"] img')?.getAttribute("src")).toBe(sshPictureUrl);
  expect(peerFixture.pictures.mock.calls).toEqual([["receiver", agentId, sshPicture]]);
 });
 it("binds equal remote session IDs to their peer instances and reverts to a globe on revocation", async () => {
  vi.useFakeTimers();
  receiveOnOtherHost();
  peerFixture.peers.mockResolvedValue({ peers: [paired(east), paired(west)] });
  peerFixture.agents.mockImplementation(async (_host, id) => ({ agents: [{ cutexSessionId: agentId, name: "Remote",
   ...(id === east ? { avatar: { kind: "emoji", value: "🦉" } } : {}),
   presentation: id === east ? { providerCategory: "codex", accountDisplayName: "East account", badgeColor: "#315EB7" }
    : { providerCategory: "claude", accountDisplayName: "West account", badgeColor: "#946BC0" },
  }] }));
  mount(list({ agents: [], otherHosts: [remotePage(east, "Remote East", 1, 0), remotePage(west, "Remote West", 1, 0)] }, { arguments: { host: "lab" } }));
  toggle();
  await act(async () => {});
  const parties = () => [...box.querySelectorAll('[data-testid="peer-party"]')];
  const account = (party: Element) => party.querySelector("[data-peer-presentation]")?.getAttribute("title");
  expect(parties().map(account)).toEqual(["East account", "West account"]);
  expect(parties().map(party => party.querySelector("[data-avatar-frame]")?.getAttribute("data-avatar-frame"))).toEqual(["openai", "claude"]);
  expect(parties()[0]?.querySelector('[data-avatar="emoji"] img[alt="owl"]')?.getAttribute("src")).toBeTruthy();
  expect(box.querySelectorAll('ul [role="link"]')).toHaveLength(0);
  expect(box.querySelector("ul")?.textContent).not.toContain("Wrong Local Agent");
  expect(peerFixture.peers.mock.calls).toEqual([["receiver"]]);
  expect(peerFixture.agents.mock.calls).toEqual([["receiver", east], ["receiver", west]]);

  peerFixture.peers.mockResolvedValue({ peers: [paired(west)] });
  act(() => {
   for (const listener of peerFixture.event) listener({ hostId: "receiver", epoch: "receiver-1", envelope: { cutex: { method: "cutex/peers/changed" } } });
  });
  expect(parties().map(account)).toEqual([undefined, undefined]);
  await act(async () => vi.advanceTimersByTimeAsync(100));
  expect(parties().map(account)).toEqual([undefined, "West account"]);
  expect(parties()[0]?.textContent).toContain("Remote East");
  expect(parties()[0]?.querySelector("[data-avatar]")).toBeNull();
  expect(peerFixture.agents.mock.calls).toEqual([["receiver", east], ["receiver", west], ["receiver", west]]);
 });
 it("keeps a label-only exact remote result neutral in its summary and details", async () => {
  receiveOnOtherHost();
  peerFixture.peers.mockResolvedValue({ peers: [paired(east)] });
  mount(list({ agents: [{ id: agentId, name: "Remote East", status: "idle", mentionGrant: true }], otherHosts: [{ label: "lab", peerId: east }] }, { arguments: { name: `${agentId}@lab` } }));
  const party = () => [...box.querySelectorAll('[data-testid="peer-party"]')];
  expect(party()).toHaveLength(1);
  toggle();
  await act(async () => {});
  expect(party()).toHaveLength(2);
  for (const node of party()) {
   expect(node.textContent).toMatch(/Remote East.*@lab/);
   expect(node.querySelector('[role="link"], [data-peer-presentation], [data-avatar]')).toBeNull();
  }
  expect(box.textContent).not.toContain("Wrong Local Agent");
  expect(peerFixture.peers).not.toHaveBeenCalled();
  expect(peerFixture.agents).not.toHaveBeenCalled();
 });
 it("pending notices: counts on the row, titles in the details; an older host or none pending adds nothing", () => {
  const pending = { total: 3, counts: { answer: 2, question: 0, state: 1 }, more: true, entries: [{ delivery_id: "d1", delegation: "ask-1", kind: "answer", title: "Fix the sidebar" }, { delivery_id: "d2", delegation: "ask-2", kind: "newKind", title: "" }, { title: "no delegation" }] };
  expect(standardToolRow(list({ agents: [], pending_notices: pending }))?.pendingNotices).toEqual({ total: 3, counts: { answer: 2, question: 0, state: 1 }, more: true, entries: [{ id: "d1", delegation: "ask-1", kind: "answer", title: "Fix the sidebar" }, { id: "d2", delegation: "ask-2", kind: null, title: "ask-2" }] });
  expect(standardToolRow(list({ agents: [] }))?.pendingNotices).toBeNull();
  // total 0 = checked, none waiting (kept apart from a missing field); it adds nothing to the row either.
  expect(standardToolRow(list({ agents: [], pending_notices: { total: 0, counts: {}, entries: [] } }))?.pendingNotices).toEqual({ total: 0, counts: { answer: 0, question: 0, state: 0 }, entries: [], more: false });
  mount(list({ agents: [{ id: "agent-1", name: "Kai", status: "busy" }], pending_notices: pending }));
  expect(box.textContent).toContain("conversation.tools.pendingNotices:3 · conversation.tools.pendingNotices.answer 2 · conversation.tools.pendingNotices.state 1");
  toggle(); expect(box.textContent).toContain("Fix the sidebar"); expect(box.textContent).toContain("conversation.tools.pendingNotices.more:2");
 });
 // cutex agent_list sections (2026-12-03): a by-name lookup answers agents + resolution notes only; other calls pick
 // sections. A missing `agents` / `pending_notices` means "not asked" — the row draws no count, list or verdict for it.
 it("agent_list by name (new shape): agents and resolution notes, nothing about notices", () => {
  const item = list({ ok: true, agents: [{ id: "agent-1", name: "Kai", status: "idle" }], resolutionNotes: ["Kai: exact name"] }, { arguments: { name: "Kai" } });
  const m = standardToolRow(item)!;
  expect(m.agentCount).toBe(1); expect(m.pendingNotices).toBeNull();
  mount(item);
  expect(box.textContent).toContain("conversation.tools.agentsNamed"); expect(box.textContent).not.toContain("agentCount"); expect(box.textContent).not.toContain("agentPresence"); expect(box.textContent).not.toContain("pendingNotices");
  toggle(); expect(box.querySelectorAll("ul")).toHaveLength(1); expect(box.querySelector("pre")?.textContent).toContain("resolutionNotes");
 });
 it("agent_list with sections: an absent agents / pending_notices says nothing; total 0 adds nothing", () => {
  // Only notices requested: no agent count, no empty list; the waiting notices show as before.
  const notices = list({ ok: true, pending_notices: { total: 1, counts: { answer: 1 }, entries: [{ delivery_id: "d1", delegation: "ask-1", kind: "answer", title: "Fix the sidebar" }], more: false } }, { arguments: { sections: ["notices"] } });
  const m = standardToolRow(notices)!;
  expect(m.agentCount).toBeNull(); expect(m.agents).toEqual([]); expect(m.pendingNotices?.total).toBe(1);
  mount(notices);
  expect(box.textContent).not.toContain("agentCount"); expect(box.textContent).toContain("conversation.tools.pendingNotices:1 · conversation.tools.pendingNotices.answer 1");
  toggle(); expect(box.querySelectorAll("ul")).toHaveLength(1); expect(box.textContent).toContain("Fix the sidebar");
  act(() => root!.unmount()); root = undefined; box.remove();
  // Delegations only: neither agents nor notices were asked for, so neither is concluded.
  const delegations = list({ ok: true, delegations: { open: [] } }, { arguments: { sections: ["delegations"] } });
  expect(standardToolRow(delegations)).toMatchObject({ agentCount: null, agents: [], pendingNotices: null });
  mount(delegations);
  expect(box.textContent).not.toContain("agentCount"); expect(box.textContent).not.toContain("pendingNotices"); expect(box.querySelector("ul")).toBeNull();
  act(() => root!.unmount()); root = undefined; box.remove();
  // Notices checked, none waiting: known, but the row adds no verdict.
  const none = list({ ok: true, pending_notices: { total: 0, counts: {}, entries: [] } }, { arguments: { sections: ["notices"] } });
  expect(standardToolRow(none)?.pendingNotices?.total).toBe(0);
  mount(none);
  expect(box.textContent).not.toContain("pendingNotices"); expect(box.textContent).not.toContain("agentCount"); expect(box.querySelector("ul")).toBeNull();
 });
 it("agent_list old shape (every field) is read as before", () => {
  const old = list({ agents: [{ id: "agent-1", name: "Kai", status: "busy" }], pending_notices: { total: 0, counts: { answer: 0, question: 0, state: 0 }, entries: [], more: false }, next_cursor: null });
  expect(standardToolRow(old)).toMatchObject({ agentCount: 1, pendingNotices: { total: 0 } });
  mount(old);
  expect(box.textContent).toContain("conversation.tools.agentPresence"); expect(box.textContent).not.toContain("pendingNotices");
 });
 it("failed native calls retain visible error and stay collapsed", () => {
  mount(native("Read", { file_path: "missing" }, { status: "failed", success: false, contentItems: [{ type: "inputText", text: "file not found" }] })); expect(box.textContent).toContain("taskrow.outcome.failed"); expect(box.textContent).toContain("file not found"); expect(box.querySelector('button[aria-expanded="false"]')).not.toBeNull();
 });
});

const operation = (tool: string, args: unknown, result: unknown = {}, over = {}): RawItem => ({ type: "mcpToolCall", server: "cutex", tool, arguments: args, result: { structuredContent: result }, id: "operation", status: "completed", ...over }) as RawItem;
const paArgs = { target: "cutex.00000000-0000-0000-0000-000000000123", change: "restart", actionId: "pa-runtime-1" };
const paReceipt = (over: Record<string, unknown> = {}) => ({
  ok: true, result: { ...paArgs, ok: false, status: "response_uncertain", ...over },
});
const actionArgs = { tool: "agent_delegate", action_id: "action-1" };
const receipt = (status: string, over = {}) => ({ schema: "cutex.tool-action-receipt.v1", ok: true, ...actionArgs, status, outcomeUnknown: status === "unknown" || status === "notFound", ...over });

describe("operation tool projections", () => {
 it("member lifecycle is the requested operation/target, never an inferred online state", () => {
  for (const change of ["online", "offline", "restart"]) {
   const m = standardToolRow(operation("member_runtime", { cutex_session_id: "agent-kai", change }, { outcome: { status: "complete" } }))!;
   expect(m.kind).toBe("memberRuntime"); expect(m.operation).toBe(change); expect(m.summary).toBe("agent-kai"); expect(m.state).toBeUndefined();
  }
  expect(standardToolRow(operation("member_runtime", { change: "restart" }))).toBeNull();
  expect(standardToolRow(operation("member_runtime", { cutex_session_id: "kai", change: "delete" }))).toBeNull();
 });
 it("TaskStop supports task_id and historical shell_id only in the Claude namespace", () => {
  expect(standardToolRow(native("TaskStop", { task_id: "task-a" }))?.summary).toBe("task-a");
  expect(standardToolRow(native("TaskStop", { shell_id: "shell-old" }))?.kind).toBe("taskStop");
  expect(standardToolRow(native("TaskStop", {}))).toBeNull();
  expect(standardToolRow(native("TaskStop", { task_id: "x" }, { namespace: "other" }))).toBeNull();
 });
 it("artifact pages retain ref/version, zero offsets and continuation metadata with text", () => {
  const m = standardToolRow(operation("artifact_read", { ref: "af-test@latest", cursor: 0 }, { ok: true, name: "Design", ref: "af-test@2", version: 2, media_type: "text/markdown", cursor: 0, next_cursor: 8192, text: "page text" }))!;
  expect(m.summary).toBe("Design · cursor=0"); // the name, not the ref (owner 2026-11-18) expect(m.body).toBe("page text"); expect(m.resultFields).toContainEqual({ name: "next_cursor", value: "8192" });
  const binary = standardToolRow(operation("artifact_read", { ref: "af-test@2" }, { ok: true, binary: true, text: null, detail: "metadata only", next_cursor: null }))!;
  expect(binary.body).toBeNull(); expect(binary.resultFields).toContainEqual({ name: "next_cursor", value: "null" });
  expect(standardToolRow(operation("artifact_read", { cursor: 0 }))).toBeNull();
 });
 it("exact receipts show operation status; mismatched identities or schemas never claim completion", () => {
  for (const state of ["running", "completed", "failed", "awaitingApproval", "unknown", "notFound"]) expect(standardToolRow(operation("action_status", actionArgs, receipt(state)))?.state).toBe(state);
  for (const wrong of [{ action_id: "other" }, { tool: "agent_create" }, { schema: "other" }, { ok: false }, { status: "done" }]) expect(standardToolRow(operation("action_status", actionArgs, receipt("completed", wrong)))?.state).toBeUndefined();
  expect(standardToolRow(operation("action_status", { action_id: "action-1" }))).toBeNull();
  expect(standardToolRow(operation("artifact_read", { ref: "x" }, {}, { server: "other" }))).toBeNull();
 });
 it("MCP text and dynamic legacy envelopes preserve refusal/uncertainty rather than showing success", () => {
  const data = { outcome: { status: "no_write", code: "response_uncertain", detail: "Outcome cannot be proved" } };
  const args = { cutex_session_id: "kai", change: "restart" };
  expect(standardToolRow(operation("member_runtime", args, data))?.outcome?.kind).toBe("uncertain");
  expect(standardToolRow(native("member_runtime", JSON.stringify(args), { contentItems: [{ type: "inputText", text: JSON.stringify(data) }] }))?.outcome?.kind).toBe("uncertain");
  const item = operation("artifact_read", { ref: "af-missing@1" }, null, { result: { content: [{ type: "text", text: JSON.stringify({ ok: false, code: "artifact_not_found" }) }] } });
  expect(standardToolRow(item)?.outcome?.kind).toBe("failed");
  expect(standardToolRow(operation("artifact_read", { ref: "x" }, null, { result: { isError: true, structuredContent: { ok: true } } }))?.outcome?.kind).toBe("failed");
 });
});

describe("operation tool views", () => {
 it("renders an uncertain PA member runtime reply as a safe history row", async () => {
  const { chatWorkLine } = await import("../src/renderer/src/lib/paChat");
  const { summarize, workGroupOutcome } = await import("../src/renderer/src/lib/workGroups");
  const item = operation("pa_member_runtime", { ...paArgs, projectRef: { instanceId: "PRIVATE" } },
    paReceipt({ code: "runtime.future:lost", message: "PRIVATE", detail: "PRIVATE" }));
  const steps = [{ kind: "tool" as const, id: item.id, turnId: "t", item }];
  expect(workGroupOutcome(steps).status).toBe("unknown");
  expect(summarize(steps).failed).toBe(0);
  expect(chatWorkLine(steps, (key) => key, false)).toBe("conversation.tools.memberRuntime.restart");
  mount(item);
  expect(box.querySelector('[data-tool-view="paMemberRuntime"]')).not.toBeNull();
  expect(box.textContent).toContain("taskrow.outcome.uncertain");
  expect(box.textContent).toContain("runtime.future:lost");
  expect(box.textContent).not.toContain("taskrow.outcome.failed");
  toggle();
  expect(box.innerHTML).not.toContain("PRIVATE");

  const refused = operation("pa_member_runtime", paArgs, paReceipt({ status: "no_write", code: "PRIVATE/refusal", detail: "PRIVATE" }));
  expect(summarize([{ ...steps[0]!, item: refused }]).failed).toBe(1);
  update(refused);
  expect(box.textContent).toContain("tool.declined");
  expect(box.innerHTML).not.toContain("PRIVATE");

  update(operation("pa_member_runtime", paArgs, paReceipt({ ok: true, status: "complete" })));
  expect(box.textContent).toContain("taskrow.paRuntime.restarted");
  expect(box.textContent).not.toContain("taskrow.outcome.uncertain");

  const owner = operation("pa_member_runtime", paArgs, paReceipt({ status: "owner_action_required", code: "maintenance_in_progress", detail: "PRIVATE" }));
  expect(workGroupOutcome([{ ...steps[0]!, item: owner }])).toMatchObject({ status: "ownerActionRequired", ownerAction: true });
  update(owner);
  expect(box.textContent).toContain("taskrow.paRuntime.owner");
  expect(box.textContent).toContain("host-maintenance.error.maintenance_in_progress");
  expect(box.innerHTML).not.toContain("PRIVATE");
 });

 it("requires an exact PA runtime receipt and scopes its MCP and dynamic names", async () => {
  const { paMemberRuntimeHistory } = await import("../src/renderer/src/lib/paMemberRuntimeHistory");
  const result = paReceipt({ ok: true, status: "complete" });
  const reply = (over: Record<string, unknown> = {}) => operation("pa_member_runtime", paArgs, result, over);
  expect(paMemberRuntimeHistory(reply())?.status).toBe("completed");
  expect(paMemberRuntimeHistory(reply({ result: null }))?.status).toBe("unknown");
  expect(paMemberRuntimeHistory(reply({ truncated: true }))?.status).toBe("unknown");
  expect(paMemberRuntimeHistory(reply({ status: "inProgress", result: null }))?.status).toBe("running");
  expect(paMemberRuntimeHistory(reply({ arguments: { ...paArgs, actionId: "other" } }))?.status).toBe("unknown");
  for (const item of [
    reply({ status: "failed" }), reply({ success: false }), reply({ error: { message: "PRIVATE" } }),
    reply({ result: { structuredContent: result, isError: true } }),
    reply({ result: { structuredContent: { ...result, outcomeUnknown: true } } }),
    reply({ result: { structuredContent: { ...result, status: "no_write" } } }),
    operation("pa_member_runtime", paArgs, paReceipt({ ok: true, status: "complete", code: "outcome_unknown" })),
    operation("pa_member_runtime", paArgs, paReceipt({ ok: true, status: "complete", change: "offline" })),
    operation("pa_member_runtime", paArgs, paReceipt({ ok: true, status: "complete", target: "cutex.123456" })),
  ]) {
    expect(paMemberRuntimeHistory(item)?.status).toBe("unknown");
    expect(paMemberRuntimeHistory(item)?.resultKey).toBeUndefined();
  }
  expect(paMemberRuntimeHistory(reply({ server: "third-party", tool: "mcp__cutex__pa_member_runtime" }))).toBeNull();
  expect(paMemberRuntimeHistory(reply({ server: "claude", tool: "mcp__cutex__pa_member_runtime" }))?.status).toBe("completed");
  expect(paMemberRuntimeHistory(native("pa_member_runtime", JSON.stringify(paArgs), {
    contentItems: [{ type: "inputText", text: JSON.stringify(result) }],
  }))?.status).toBe("completed");
  expect(paMemberRuntimeHistory(operation("pa_member_runtime", paArgs, { ok: false, status: "approval_required" }))?.status)
    .toBe("approvalRequired");
 });

 it("member runtime has an operation-specific request label and preserves owner expansion through completion", () => {
  const i = operation("member_runtime", { cutex_session_id: "kai", change: "restart" }, null, { status: "inProgress" }); mount(i);
  expect(box.textContent).toContain("conversation.tools.memberRuntime.restart"); expect(box.querySelector("pre")).toBeNull(); toggle();
  const cutex_session_id = "cutex.00000000-0000-0000-0000-000000000123";
  const action_id = "runtime-1";
  update(operation("member_runtime", { cutex_session_id, change: "restart", action_id }, {
    schema: "cutex/agent-management/v1", action_id,
    outcome: { status: "complete", receipt: {
      schema: "cutex/agent-management-receipt/v1", action_id, operation: "restart", project_id: "desktop",
      result: { kind: "lifecycle", agent: { cutex_session_id }, observation: { cutex_session_id, active: true, cwd: "PRIVATE" } },
    } },
  }));
  expect(box.querySelector('button[aria-expanded="true"]')).not.toBeNull();
  expect(box.textContent).toContain("taskrow.memberRun.restart");
  expect(box.querySelector("pre")).toBeNull();
  expect(box.innerHTML).not.toContain("PRIVATE");
 });
 it("TaskStop shows its task identity and keeps returned stop details expandable", () => {
  mount(native("TaskStop", { task_id: "task-1" }, { contentItems: [{ type: "inputText", text: "Task stopped" }] }));
  expect(box.textContent).toContain("conversation.tools.taskStop"); expect(box.textContent).toContain("task-1"); toggle(); expect(box.querySelector("pre")?.textContent).toBe("Task stopped");
 });
 it("artifact reading shows page text as text and preserves complete raw metadata", () => {
  mount(operation("artifact_read", { ref: "af-test@2", cursor: 0 }, { ok: true, name: "Design", version: 2, text: "<script>plain text</script>", next_cursor: 8192 }));
  expect(box.querySelector("pre")).toBeNull(); toggle(); expect(box.querySelector("pre")?.textContent).toBe("<script>plain text</script>"); expect(box.querySelector("script")).toBeNull(); expect(box.textContent).toContain("next_cursor8192"); expect(box.querySelector("details pre")?.textContent).toContain('"version": 2');
 });
 it("completed action status says the tool call completed and explains the distinction from delegated work", () => {
  mount(operation("action_status", actionArgs, receipt("completed", { result: { delegation: "delegation-1" } })));
  expect(box.textContent).toContain("conversation.tools.actionStatus.delegate.completed"); expect(box.textContent).not.toContain("taskrow.outcome.failed"); toggle(); expect(box.textContent).toContain("conversation.tools.actionStatus.hint"); expect([...box.querySelectorAll("dt")].map(d => d.textContent)).not.toContain("action_id");
 });
 it("notFound/unknown states never display completion and operation failure does not imply query failure", () => {
  mount(operation("action_status", actionArgs, receipt("notFound"))); expect(box.textContent).toContain("conversation.tools.actionStatus.notFound"); expect(box.textContent).not.toContain("actionStatus.completed");
  update(operation("action_status", actionArgs, receipt("failed", { result: { ok: false } }))); expect(box.textContent).toContain("conversation.tools.actionStatus.delegate.failed"); expect(box.textContent).not.toContain("taskrow.outcome.failed");
 });
 it("a failed agent_create says the member exists only when its receipt shows it (bugs §14)", () => {
  const createArgs = { tool: "agent_create", action_id: "action-2" };
  const createReceipt = (result: unknown) => ({ schema: "cutex.tool-action-receipt.v1", ok: true, ...createArgs, status: "failed", outcomeUnknown: false, result });
  mount(operation("action_status", createArgs, createReceipt({ outcome: { status: "complete", receipt: { result: { agent: { name: "Mika" }, delegation: { ok: false } } } } })));
  expect(box.textContent).toContain("conversation.tools.actionStatus.create.delegationFailed"); expect(box.textContent).toContain("Mika");
  update(operation("action_status", createArgs, createReceipt({ ok: false })));
  expect(box.textContent).toContain("conversation.tools.actionStatus.create.failed"); expect(box.textContent).not.toContain("delegationFailed");
 });
 it("preserves failure and uncertainty while hiding legacy management diagnostics", () => {
  mount(operation("member_runtime", { cutex_session_id: "kai", change: "online" }, { outcome: { status: "no_write", code: "response_uncertain", detail: "check exact receipt" } }));
  expect(box.textContent).toContain("taskrow.outcome.uncertain");
  expect(box.textContent).not.toContain("taskrow.outcome.failed");
  expect(box.innerHTML).not.toContain("check exact receipt");
  update(operation("member_runtime", { cutex_session_id: "kai", change: "online" }, { outcome: { status: "no_write", code: "denied", detail: "permission missing" } }));
  expect(box.textContent).toContain("taskrow.outcome.failed");
  expect(box.textContent).toContain("taskrow.memberChange.refused (denied)");
  toggle();
  expect(box.querySelector("[data-selection-actions]")?.textContent).toContain("denied");
  expect(box.innerHTML).not.toContain("permission missing");
 });
 it("read failures stay visible and counted when the surrounding work group folds", async () => {
  const { summarize, isFailed } = await import("../src/renderer/src/lib/workGroups");
  const item = operation("artifact_read", { ref: "missing" }, { ok: false, code: "artifact_not_found", detail: "not found" });
  expect(isFailed(item)).toBe(true); expect(summarize([{ kind: "tool", id: item.id, turnId: "t", item }]).failed).toBe(1);
  mount(item); expect(box.textContent).toContain("taskrow.outcome.failed"); expect(box.textContent).toContain("not found");
 });
});

// @vitest-environment jsdom
// Mention grants v1 in the composer (owner 2026-11-28): a picked / pasted chip carries read-only access (checked, no
// confirmation); messaging / delegation need the menu's 应用 and default to seven days; Esc drops an unapplied change;
// a send names only chips that add access, prepares a resource on another host first and, refused, keeps the draft with
// the reason on the chip; on a host without `mention-grants-v1` nothing of this exists (old-host behaviour unchanged).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key) }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const resolve = vi.fn();
const prepare = vi.fn();
const getSettings = vi.fn(async () => ({ agentSecurity: { externalAgents: [] as { project: string; agent: string }[] } }));
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => ({ mentionGrantResolve: resolve, mentionGrantPrepare: prepare, getSettings }) }));

const store = await import("../src/renderer/src/lib/mentionGrantStore");
const { AgentMentionChip } = await import("../src/renderer/src/components/AgentMentionChip");
const { MentionGrantBadge } = await import("../src/renderer/src/components/MentionGrantBadge");
const { failureText, useGrantMenu } = await import("../src/renderer/src/lib/mentionGrantMenu");
const { useMentionGrantsComposer } = await import("../src/renderer/src/lib/useMentionGrantsComposer");
const { mentionWireText, wireForSend } = await import("../src/renderer/src/lib/mentionWire");
const { useApp } = await import("../src/renderer/src/store");
const { agentMentionMarkdown, artifactLinkMarkdown, chipIdOf, composerMentionTokens, draftKeyOf, grantResourceKey } = await import("@cutex-desktop/cutex-client/mentions");

const ME = { hostId: "local", sessionId: "cutex.ag-me" };
const OTHER = { hostId: "local", sessionId: "cutex.ag-other" };
const FAR = { hostId: "remote", sessionId: "cutex.ag-far" };
const DRAFT = draftKeyOf(ME.hostId, ME.sessionId);
const ready = (existing: string[] = [], allowed = ["see", "message", "delegate"]) => async (body: { recipient: unknown; resource: unknown }) =>
  ({ ok: true, value: { recipient: body.recipient, resource: body.resource, label: "Other", existingRights: existing, allowedRights: allowed, state: "ready", needsOwnerConnection: false } });
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
// What the daemons reported when they connected (`/v2/host` `hostId`): the identities the bodies carry (owner 2026-12-02).
const LOCAL_ID = "WORKSTATION", FAR_ID = "remote-box";
const connected = (hostId: string) => ({ kind: "connected", baseUrl: "http://127.0.0.1:1", hostId });
function seedHosts(far: boolean = true) {
  useApp.setState({
    daemon: connected(LOCAL_ID),
    byHost: {},
    hosts: { active: "local", hosts: [{ id: "local", kind: "local", conn: { epoch: 1, daemon: connected(LOCAL_ID) } }, { id: "remote", kind: "ssh", conn: far ? { epoch: 2, daemon: connected(FAR_ID) } : { epoch: null, daemon: { kind: "unreachable", baseUrl: "", message: "down" } } }] },
  } as never);
}
const wire = (agent: { hostId: string; sessionId: string }) => ({ ...agent, hostId: agent.hostId === "local" ? LOCAL_ID : agent.hostId === "remote" ? FAR_ID : agent.hostId });

beforeEach(() => {
  seedHosts();
  resolve.mockReset(); prepare.mockReset();
  store.useMentionGrants.setState({ drafts: {}, offers: {}, labels: {}, sent: {}, grants: {}, sending: {} });
  useGrantMenu.setState({ open: null });
});

describe("the draft's chips", () => {
  it("a picked agent the recipient cannot reach carries read-only access until revoked; one it reaches is a plain reference", async () => {
    resolve.mockImplementation(ready());
    const key = store.addChip(DRAFT, ME, { kind: "agent", agent: OTHER }, "Other");
    expect(store.useMentionGrants.getState().drafts[DRAFT]![key]).toMatchObject({ level: "view", duration: "untilRevoked", check: { state: "checking" } });
    await flush();
    expect(store.useMentionGrants.getState().drafts[DRAFT]![key]!.check).toMatchObject({ state: "ready" });
    resolve.mockImplementation(ready(["see"]));
    const far = store.addChip(DRAFT, ME, { kind: "agent", agent: FAR });
    await flush();
    expect(store.useMentionGrants.getState().drafts[DRAFT]![far]!.check.state).toBe("sufficient");
  });

  it("a send names only what adds access; another host's resource is prepared there first, bound to the message id", async () => {
    resolve.mockImplementation(ready());
    prepare.mockResolvedValue({ ok: true, value: { preparationId: "prep-1", digest: "d", expiresAt: "2026-11-28T10:00:00Z" } });
    const near = store.addChip(DRAFT, ME, { kind: "agent", agent: OTHER });
    const far = store.addChip(DRAFT, ME, { kind: "agent", agent: FAR });
    await flush();
    const plan = await store.planGrantSend(DRAFT, ME, new Set([near, far]));
    expect(plan.kind).toBe("ready");
    if (plan.kind !== "ready") return;
    expect(plan.mentionGrants.items).toEqual([
      { intent: { chipId: chipIdOf(near), recipient: wire(ME), resource: { kind: "agent", agent: wire(OTHER) }, rights: ["see"], duration: "untilRevoked" } },
      { intent: expect.objectContaining({ chipId: chipIdOf(far), recipient: wire(ME), resource: { kind: "agent", agent: wire(FAR) } }), preparationId: "prep-1" },
    ]);
    expect(prepare).toHaveBeenCalledWith(expect.objectContaining({ clientMessageId: plan.messageId, intent: expect.objectContaining({ recipient: expect.objectContaining({ hostId: LOCAL_ID }) }), actionId: `${plan.messageId}:${chipIdOf(far)}` }));
  });

  // Regression (owner 2026-12-02 「共享失败（invalidIntent）」): `local` is a connection key, never a host identity.
  it("on this machine the check and the send name it by its daemon's identity, never the connection key `local`", async () => {
    resolve.mockImplementation(ready());
    const key = store.addChip(DRAFT, ME, { kind: "agent", agent: OTHER });
    await flush();
    expect(resolve).toHaveBeenCalledWith({ recipient: wire(ME), resource: { kind: "agent", agent: wire(OTHER) }, actionId: expect.stringMatching(/^resolve-/) });
    const plan = await store.planGrantSend(DRAFT, ME, new Set([key]));
    if (plan.kind !== "ready") throw new Error(plan.kind);
    const body = JSON.stringify(plan.mentionGrants);
    expect(body).not.toContain('"local"');
    expect(plan.mentionGrants.items[0]!.intent.recipient.hostId).toBe(LOCAL_ID);
    expect(prepare).not.toHaveBeenCalled();
    // The draft's own keys stay connection keys (the chip, its label, the routing).
    expect(Object.keys(store.useMentionGrants.getState().drafts[DRAFT]!)).toEqual([key]);
  });

  it("an SSH host's recipient: checked on that host, the local resource prepared here for the remote grantee, by identity", async () => {
    resolve.mockImplementation(ready());
    prepare.mockResolvedValue({ ok: true, value: { preparationId: "prep-r", digest: "d", expiresAt: "2026-12-02T10:00:00Z" } });
    const draft = draftKeyOf(FAR.hostId, FAR.sessionId);
    const key = store.addChip(draft, FAR, { kind: "agent", agent: OTHER });
    await flush();
    expect(resolve).toHaveBeenCalledWith({ recipient: wire(FAR), resource: { kind: "agent", agent: wire(OTHER) }, actionId: expect.stringMatching(/^resolve-/) });
    const plan = await store.planGrantSend(draft, FAR, new Set([key]));
    if (plan.kind !== "ready") throw new Error(plan.kind);
    expect(prepare).toHaveBeenCalledWith(expect.objectContaining({ intent: expect.objectContaining({ recipient: wire(FAR), resource: { kind: "agent", agent: wire(OTHER) } }) }));
    expect(plan.mentionGrants.items).toEqual([{ intent: expect.objectContaining({ recipient: wire(FAR), resource: { kind: "agent", agent: wire(OTHER) } }), preparationId: "prep-r" }]);
  });

  it("a host whose identity is not known now holds the check and the send with a plain reason; the draft and 仅发送引用 stay", async () => {
    seedHosts(false);
    resolve.mockImplementation(ready());
    const key = store.addChip(DRAFT, ME, { kind: "agent", agent: FAR });
    await flush();
    expect(resolve).not.toHaveBeenCalled();
    expect(store.useMentionGrants.getState().drafts[DRAFT]![key]!.check).toMatchObject({ state: "failed", code: "hostIdentityUnknown", retryable: true });
    const plan = await store.planGrantSend(DRAFT, ME, new Set([key]));
    expect(plan).toMatchObject({ kind: "blocked", key, reason: "hostIdentityUnknown" });
    expect(failureText((k: string) => k, "hostIdentityUnknown")).toBe("mention-grants.failure.hostIdentityUnknown");
    expect(failureText((k: string) => k, "invalidIntent")).toBe("mention-grants.reason.invalidIntent");
    store.referenceOnly(DRAFT);
    expect(await store.planGrantSend(DRAFT, ME, new Set([key]))).toEqual({ kind: "none" });
  });

  it("an old or unreachable peer holds the send and keeps the draft; 仅发送引用 sends the plain references", async () => {
    resolve.mockImplementation(ready());
    prepare.mockResolvedValue({ ok: false, error: { code: "peerUnavailable", retryable: true } });
    const far = store.addChip(DRAFT, ME, { kind: "agent", agent: FAR });
    await flush();
    const plan = await store.planGrantSend(DRAFT, ME, new Set([far]));
    expect(plan).toMatchObject({ kind: "blocked", key: far, reason: "peerUnavailable" });
    expect(store.useMentionGrants.getState().sending[DRAFT]).toMatchObject({ phase: "failed", key: far, error: { code: "peerUnavailable" } });
    expect(store.useMentionGrants.getState().drafts[DRAFT]![far]!.failure).toMatchObject({ code: "peerUnavailable" });
    store.referenceOnly(DRAFT);
    expect(await store.planGrantSend(DRAFT, ME, new Set([far]))).toEqual({ kind: "none" });
  });

  it("an offline peer at check time holds the send with the chip's reason", async () => {
    resolve.mockResolvedValue({ ok: true, value: { recipient: ME, resource: { kind: "agent", agent: FAR }, label: "", existingRights: [], allowedRights: [], state: "offline", needsOwnerConnection: false } });
    const far = store.addChip(DRAFT, ME, { kind: "agent", agent: FAR });
    await flush();
    expect(await store.planGrantSend(DRAFT, ME, new Set([far]))).toMatchObject({ kind: "blocked", reason: "offline" });
  });
});

describe("the badge and its menu", () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ""; });

  it("a personal assistant offers no 可委托 (requests and notes only, owner 2026-12-02); another agent still does", async () => {
    const { usePa } = await import("../src/renderer/src/lib/personalAssistantStore");
    usePa.setState({ byHost: { local: { assistants: [{ sessionId: OTHER.sessionId }] } } } as never);
    try {
      resolve.mockImplementation(ready());
      const pa = store.addChip(DRAFT, ME, { kind: "agent", agent: OTHER });
      await flush();
      await act(async () => root.render(h(MentionGrantBadge, { draft: DRAFT, grantKey: pa, recipient: ME, recipientName: "Me", name: "PA" })));
      act(() => host.querySelector<HTMLButtonElement>("[data-grant-badge]")!.click());
      const levels = () => [...document.querySelectorAll<HTMLElement>("[data-grant-menu] [data-grant-level]")].map(b => b.dataset.grantLevel);
      expect(levels()).toEqual(["reference", "view", "message"]);
      act(() => useGrantMenu.setState({ open: null }));
      usePa.setState({ byHost: {} });
      const other = store.addChip(DRAFT, ME, { kind: "agent", agent: FAR });
      await flush();
      await act(async () => root.render(h(MentionGrantBadge, { draft: DRAFT, grantKey: other, recipient: ME, recipientName: "Me", name: "Far" })));
      act(() => host.querySelector<HTMLButtonElement>("[data-grant-badge]")!.click());
      expect(levels()).toContain("delegate");
    } finally {
      usePa.setState({ byHost: {} });
    }
  });

  it("read-only applies at once; messaging needs 应用 with seven days; Esc drops the unapplied change", async () => {
    resolve.mockImplementation(ready());
    const key = store.addChip(DRAFT, ME, { kind: "agent", agent: OTHER });
    await flush();
    await act(async () => root.render(h(MentionGrantBadge, { draft: DRAFT, grantKey: key, recipient: ME, recipientName: "Me", name: "Other" })));
    const badge = host.querySelector<HTMLButtonElement>("[data-grant-badge]")!;
    expect(badge.dataset.grantBadge).toBe("view");
    act(() => badge.click());
    const menu = () => document.querySelector<HTMLElement>("[data-grant-menu]");
    expect(menu()).not.toBeNull();
    act(() => menu()!.querySelector<HTMLButtonElement>('[data-grant-level="message"]')!.click());
    // Not applied yet: the chip still gives view; the duration offered is seven days.
    expect(store.useMentionGrants.getState().drafts[DRAFT]![key]!.level).toBe("view");
    expect(menu()!.querySelector("select")!.value).toBe("7d");
    // Esc: closed, nothing changed, and the input box never sees it.
    const composerKey = vi.fn();
    document.addEventListener("keydown", composerKey);
    act(() => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    document.removeEventListener("keydown", composerKey);
    expect(composerKey).not.toHaveBeenCalled();
    expect(menu()).toBeNull();
    expect(store.useMentionGrants.getState().drafts[DRAFT]![key]!.level).toBe("view");
    // Again, applied: 可发消息 for seven days.
    act(() => host.querySelector<HTMLButtonElement>("[data-grant-badge]")!.click());
    act(() => menu()!.querySelector<HTMLButtonElement>('[data-grant-level="message"]')!.click());
    act(() => menu()!.querySelector<HTMLButtonElement>("[data-grant-apply]")!.click());
    expect(store.useMentionGrants.getState().drafts[DRAFT]![key]).toMatchObject({ level: "message", duration: "7d" });
    // 仅引用 applies at once.
    act(() => host.querySelector<HTMLButtonElement>("[data-grant-badge]")!.click());
    act(() => menu()!.querySelector<HTMLButtonElement>('[data-grant-level="reference"]')!.click());
    expect(menu()).toBeNull();
    expect(store.useMentionGrants.getState().drafts[DRAFT]![key]!.level).toBe("reference");
  });

  it("a level the host does not allow is greyed with why", async () => {
    resolve.mockImplementation(ready([], ["see"]));
    const key = store.addChip(DRAFT, ME, { kind: "agent", agent: OTHER });
    await flush();
    await act(async () => root.render(h(MentionGrantBadge, { draft: DRAFT, grantKey: key, recipient: ME, recipientName: "Me", name: "Other" })));
    act(() => host.querySelector<HTMLButtonElement>("[data-grant-badge]")!.click());
    const delegate = document.querySelector<HTMLButtonElement>('[data-grant-level="delegate"]')!;
    expect(delegate.disabled).toBe(true);
    expect(delegate.title).toBe("mention-grants.levelNotAllowed");
  });
});

// Owner 2026-12-15: D-cleaner (another project) was shared 可查看 once; the next @ showed no menu, so it could not be
// raised to 发消息. The badge stays, names what the agent already has, and its menu raises it or leads to lowering.
describe("an agent the recipient already has access to", () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ""; });
  const menu = () => document.querySelector<HTMLElement>("[data-grant-menu]");
  const level = (l: string) => menu()!.querySelector<HTMLButtonElement>(`[data-grant-level="${l}"]`)!;

  it("keeps a badge saying 已可查看; its menu marks 当前, greys lower levels, raises to 发消息, and links to lowering", async () => {
    const { currentLevel, shownLevel } = await import("../src/renderer/src/lib/mentionGrantMenu");
    resolve.mockImplementation(ready(["see"]));
    const key = store.addChip(DRAFT, ME, { kind: "agent", agent: OTHER }, "D-cleaner");
    await flush();
    const chip = () => store.useMentionGrants.getState().drafts[DRAFT]![key]!;
    expect(chip().check.state).toBe("sufficient");
    expect([currentLevel(chip()), shownLevel(chip())]).toEqual(["view", "view"]);
    await act(async () => root.render(h(MentionGrantBadge, { draft: DRAFT, grantKey: key, recipient: ME, recipientName: "Alice", name: "D-cleaner" })));
    const badge = host.querySelector<HTMLButtonElement>("[data-grant-badge]")!;
    expect(badge.dataset.grantState).toBe("current");
    expect(badge.textContent).toContain("mention-grants.chip.current");
    act(() => badge.click());
    expect(menu()!.querySelector("[data-grant-current]")!.closest("[data-grant-level]")!.getAttribute("data-grant-level")).toBe("view");
    expect(level("view").getAttribute("aria-checked")).toBe("true");
    expect(level("reference").disabled).toBe(false);
    // Raise: 发消息 with 应用; the recheck says it adds access, so the send carries it.
    act(() => level("message").click());
    act(() => menu()!.querySelector<HTMLButtonElement>("[data-grant-apply]")!.click());
    await flush();
    expect(chip()).toMatchObject({ level: "message", check: { state: "ready", existing: ["see"] } });
    expect(currentLevel(chip())).toBe("view");
    const plan = await store.planGrantSend(DRAFT, ME, new Set([key]));
    if (plan.kind !== "ready") throw new Error(plan.kind);
    expect(plan.mentionGrants.items[0]!.intent.rights).toEqual(["see", "message"]);
    // Lowering goes through 共享的访问 (cutex has no update; a revoke then a new share).
    const openSettings = vi.fn();
    useApp.setState({ openSettings } as never);
    act(() => host.querySelector<HTMLButtonElement>("[data-grant-badge]")!.click());
    act(() => menu()!.querySelector<HTMLButtonElement>("[data-grant-lower]")!.click());
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(menu()).toBeNull();
  });

  // The menu once looped (a fresh target object per store read): render it with a real sidebar.
  it("offers 长期允许 for an agent outside the recipient's project, or says it is already listed", async () => {
    const sidebar = { active: [], retired: [], hostRows: { [ME.sessionId]: { projectId: "p-e" }, [OTHER.sessionId]: { projectId: "p-d" } }, projects: { projects: [{ project_id: "p-e", presentation: { display_name: "cutex-E" } }] } };
    useApp.setState({ sidebar } as never);
    onTestFinished(() => useApp.setState({ sidebar: null } as never));
    resolve.mockImplementation(ready(["see"]));
    const key = store.addChip(DRAFT, ME, { kind: "agent", agent: OTHER });
    await flush();
    await act(async () => root.render(h(MentionGrantBadge, { draft: DRAFT, grantKey: key, recipient: ME, recipientName: "Alice", name: "D-cleaner" })));
    act(() => host.querySelector<HTMLButtonElement>("[data-grant-badge]")!.click());
    await flush();
    const entry = menu()!.querySelector<HTMLElement>("[data-grant-long-term]")!;
    expect(entry.tagName).toBe("BUTTON");
    expect(entry.textContent).toContain('"project":"cutex-E"');
    act(() => useGrantMenu.setState({ open: null }));
    getSettings.mockResolvedValueOnce({ agentSecurity: { externalAgents: [{ project: "p-e", agent: OTHER.sessionId }] } });
    act(() => host.querySelector<HTMLButtonElement>("[data-grant-badge]")!.click());
    await flush();
    expect(menu()!.querySelector<HTMLElement>("[data-grant-long-term]")!.dataset.grantLongTerm).toBe("listed");
  });

  it("a level below what it already has is greyed with why", async () => {
    resolve.mockImplementation(ready(["see", "message"]));
    const key = store.addChip(DRAFT, ME, { kind: "agent", agent: OTHER });
    await flush();
    await act(async () => root.render(h(MentionGrantBadge, { draft: DRAFT, grantKey: key, recipient: ME, recipientName: "Me", name: "Other" })));
    act(() => host.querySelector<HTMLButtonElement>("[data-grant-badge]")!.click());
    expect(level("view").disabled).toBe(true);
    expect(level("view").title).toContain("mention-grants.levelBelowCurrent");
    expect(level("message").querySelector("[data-grant-current]")).not.toBeNull();
    expect(level("delegate").disabled).toBe(false);
  });

  it("a requested menu (改权限) opens once its badge is on screen", async () => {
    const { requestGrantMenu } = await import("../src/renderer/src/lib/mentionGrantMenu");
    resolve.mockImplementation(ready(["see"]));
    const key = store.addChip(DRAFT, ME, { kind: "agent", agent: OTHER });
    requestGrantMenu(DRAFT, key);
    expect(useGrantMenu.getState().open).toBeNull();
    await flush();
    await act(async () => root.render(h(MentionGrantBadge, { draft: DRAFT, grantKey: key, recipient: ME, recipientName: "Me", name: "Other" })));
    expect(useGrantMenu.getState()).toMatchObject({ open: { draft: DRAFT, key }, pending: null });
    expect(menu()).not.toBeNull();
  });
});

describe("an older host", () => {
  it("has no sharing: no badge, the paste is the ordinary paste, artifact links stay text", async () => {
    useApp.setState({ features: new Set(["workspace-fs"]) } as never);
    let api: ReturnType<typeof useMentionGrantsComposer> | null = null;
    const Probe = () => { api = useMentionGrantsComposer({ hostId: "local", sessionId: ME.sessionId, text: "" }); return null; };
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(h(Probe)));
    expect(api!.on).toBe(false);
    const paste = { clipboardData: { getData: () => "cutex:artifact/af-" + "b".repeat(32) + "@2" }, preventDefault: vi.fn() };
    expect(api!.paste(paste as never, () => {})).toBe(false);
    expect(paste.preventDefault).not.toHaveBeenCalled();
    expect(api!.chipExtra({ kind: "agent", id: OTHER.sessionId, host: null, name: "Other", raw: "", start: 0, end: 0 })).toBeNull();
    const md = artifactLinkMarkdown("plan.md", "af-" + "b".repeat(32), 2);
    expect(composerMentionTokens(md)).toEqual([]);
    expect(composerMentionTokens(md, true)).toHaveLength(1);
    expect(resolve).not.toHaveBeenCalled();
    act(() => root.unmount());
  });

  it("on a host with it, a standalone link paste becomes a chip carrying view access", async () => {
    useApp.setState({ features: new Set(["workspace-fs", "mention-grants-v1"]) } as never);
    resolve.mockImplementation(ready());
    let api: ReturnType<typeof useMentionGrantsComposer> | null = null;
    const Probe = () => { api = useMentionGrantsComposer({ hostId: "local", sessionId: ME.sessionId, text: "" }); return null; };
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(h(Probe)));
    const inserted: string[] = [];
    const paste = { clipboardData: { getData: () => ` [plan v3](cutex:artifact/af-${"c".repeat(32)}@3) ` }, preventDefault: vi.fn() };
    expect(api!.paste(paste as never, text => inserted.push(text))).toBe(true);
    await flush();
    expect(paste.preventDefault).toHaveBeenCalled();
    expect(inserted).toEqual([`${artifactLinkMarkdown("plan", "af-" + "c".repeat(32), 3)} `]);
    const key = grantResourceKey({ kind: "artifact", hostId: "local", artifactId: "af-" + "c".repeat(32), version: 3 });
    expect(store.useMentionGrants.getState().drafts[DRAFT]![key]).toMatchObject({ level: "view", duration: "untilRevoked" });
    // A block keeps its text and offers its links.
    const block = { clipboardData: { getData: () => `see cutex:artifact/af-${"d".repeat(32)}@1 and more` }, preventDefault: vi.fn() };
    expect(api!.paste(block as never, () => {})).toBe(false);
    expect(block.preventDefault).not.toHaveBeenCalled();
    expect(store.useMentionGrants.getState().offers[DRAFT]).toHaveLength(1);
    act(() => root.unmount());
  });
});

describe("mention grant host identity", () => {
  const evaSessionId = "cutex.11111111-2222-4333-8444-555555555555";
  const instance = `ci-${"c".repeat(32)}`;
  const otherInstance = `ci-${"d".repeat(32)}`;
  const localLink = agentMentionMarkdown("Local", OTHER.sessionId);
  const qualified = agentMentionMarkdown("Remote", OTHER.sessionId, "fixture", instance);
  const row = (cutexSessionId: string, displayName: string) => ({ cutexSessionId, displayName });
  const sidebar = (active: ReturnType<typeof row>[]) => ({ active, retired: [], hostRows: {}, projects: null });
  function seedCollision() {
    const remoteDaemon = { ...connected(FAR_ID), instanceId: instance };
    const anotherDaemon = { ...connected("another-fixture"), instanceId: otherInstance };
    useApp.setState({
      features: new Set(["mention-grants-v1"]),
      sidebar: sidebar([row(ME.sessionId, "Local Recipient"), row(OTHER.sessionId, "Local")]),
      byHost: {
        remote: { daemon: remoteDaemon, sidebar: sidebar([row(ME.sessionId, "Wrong Recipient"), row(OTHER.sessionId, "Remote")]) },
        spare: { daemon: anotherDaemon, sidebar: sidebar([row(OTHER.sessionId, "Another")]) },
      },
      hosts: { active: "local", hosts: [
        { id: "local", label: "local" },
        { id: "remote", label: "fixture", conn: { epoch: "epoch-a", daemon: remoteDaemon } },
        { id: "spare", label: "fixture", conn: { epoch: "epoch-b", daemon: anotherDaemon } },
      ] },
    } as never);
  }
  function seedEva(local: boolean, remote: boolean) {
    seedCollision();
    useApp.setState(state => ({
      sidebar: { ...state.sidebar!, active: local ? [row(evaSessionId, "LocalTwin")] : [] },
      byHost: { ...state.byHost, remote: { ...state.byHost.remote!, sidebar: {
        ...state.byHost.remote!.sidebar!, active: remote ? [row(evaSessionId, "FarAgent")] : [],
      } } },
      hosts: { ...state.hosts!, hosts: state.hosts!.hosts.map(host => host.id === "remote" ? { ...host, label: "remote" } : host) },
    } as never));
  }
  async function mount(text: string) {
    const element = document.createElement("div");
    const root = createRoot(element);
    onTestFinished(() => { act(() => root.unmount()); });
    let result!: ReturnType<typeof useMentionGrantsComposer>;
    const Probe = ({ value }: { value: string }) => { result = useMentionGrantsComposer({ ...ME, text: value }); return null; };
    const draw = (value: string) => act(async () => root.render(h(Probe, { value })));
    await draw(text);
    return { get api() { return result; }, draw };
  }
  const clip = (value: string) => ({ clipboardData: { getData: () => value }, preventDefault: vi.fn() });

  it.each([true, false])("keeps a legacy @remote link separate from the local twin (remote row verified: %s)", async (verified) => {
    seedEva(true, verified);
    resolve.mockImplementation(ready());
    prepare.mockResolvedValue({ ok: true, value: { preparationId: "fixture-prep" } });
    const id = evaSessionId;
    const link = `[@FarAgent@remote](cutex:agent/${id}@remote)`;
    const probe = await mount(link);
    expect([...probe.api.cited]).toEqual(verified ? [`agent:remote/${id}`] : []);
    const event = clip(link);
    const inserted = vi.fn();
    await act(async () => { expect(probe.api.paste(event as never, inserted)).toBe(verified); });
    await flush();
    expect(mentionWireText(link, ME.hostId, ME.sessionId)).toBe(link);
    const chips = store.useMentionGrants.getState().drafts[DRAFT] ?? {};
    expect(Object.hasOwn(chips, `agent:local/${id}`)).toBe(false);
    if (verified) {
      expect(event.preventDefault).toHaveBeenCalledOnce();
      expect(inserted).toHaveBeenCalledExactlyOnceWith(`${link} `);
      expect(Object.keys(chips)).toEqual([`agent:remote/${id}`]);
      expect(resolve).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        resource: { kind: "agent", agent: { hostId: FAR_ID, sessionId: id } },
      }));
      await act(async () => { expect(await probe.api.plan()).toMatchObject({ kind: "ready" }); });
      expect(prepare).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ intent: expect.objectContaining({
        resource: { kind: "agent", agent: { hostId: FAR_ID, sessionId: id } },
      }) }));
    } else {
      expect(event.preventDefault).not.toHaveBeenCalled();
      expect(inserted).not.toHaveBeenCalled();
      expect(Object.keys(chips)).toEqual([]);
      expect(await probe.api.plan()).toEqual({ kind: "none" });
      expect(resolve).not.toHaveBeenCalled();
      expect(prepare).not.toHaveBeenCalled();
    }
  });

  it("leaves a bare link alone in a conversation that has no matching session", async () => {
    seedEva(false, true);
    const bare = `[@FarAgent](cutex:agent/${evaSessionId})`;
    const probe = await mount(bare);
    const event = clip(bare);
    const insert = vi.fn();
    expect(probe.api.paste(event as never, insert)).toBe(false);
    await flush();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
    expect(Object.keys(store.useMentionGrants.getState().drafts[DRAFT] ?? {})).toEqual([]);
    expect([...probe.api.cited]).toEqual([]);
    expect(wireForSend(ME.hostId, ME.sessionId, bare)).toBe(bare);
    expect(await probe.api.plan()).toEqual({ kind: "none" });
    expect(resolve).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
  });

  it.each([false, true])("copies a bare remote chip and grants only remote after local paste (local twin: %s)", async (local) => {
    seedEva(local, true);
    resolve.mockImplementation(ready());
    prepare.mockResolvedValue({ ok: true, value: { preparationId: "fixture-prep" } });
    const element = document.createElement("div");
    document.body.append(element);
    const root = createRoot(element);
    onTestFinished(() => { document.getSelection()?.removeAllRanges(); act(() => root.unmount()); element.remove(); });
    await act(async () => root.render(h(AgentMentionChip, { hostId: "remote", id: evaSessionId, name: "FarAgent", interactive: false })));

    const chip = element.querySelector<HTMLElement>("[data-agent-mention]")!;
    const copied = `[@FarAgent@remote](cutex:agent/${evaSessionId}@remote/${instance})`;
    expect(chip.getAttribute("data-mention-host")).toBe("remote");
    expect(chip.getAttribute("data-agent-mention-wire")).toBe(copied);
    const range = document.createRange();
    range.selectNodeContents(chip.querySelector("[data-agent-mention-name]")!);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const clipboard = { setData: vi.fn() };
    const copy = new Event("copy", { bubbles: true, cancelable: true });
    Object.defineProperty(copy, "clipboardData", { value: clipboard });
    chip.dispatchEvent(copy);
    expect(copy.defaultPrevented).toBe(true);
    expect(clipboard.setData).toHaveBeenCalledWith("text/plain", copied);
    const copiedText = clipboard.setData.mock.calls.find(([type]) => type === "text/plain")![1] as string;

    const probe = await mount("");
    const event = clip(copiedText);
    const insert = vi.fn();
    await act(async () => { expect(probe.api.paste(event as never, insert)).toBe(true); });
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(insert).toHaveBeenCalledExactlyOnceWith(`${copied} `);
    const draft = `请看 ${insert.mock.calls[0]![0]}`;
    await probe.draw(draft);
    const remoteKey = `agent:remote/${evaSessionId}`;
    expect(Object.keys(store.useMentionGrants.getState().drafts[DRAFT] ?? {})).toEqual([remoteKey]);
    expect([...probe.api.cited]).toEqual([remoteKey]);
    expect(wireForSend(ME.hostId, ME.sessionId, draft)).toBe(`请看 ${copied} `);
    const resource = { kind: "agent", agent: { hostId: FAR_ID, sessionId: evaSessionId } };
    expect(resolve).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ resource }));
    await act(async () => { expect(await probe.api.plan()).toMatchObject({ kind: "ready" }); });
    expect(prepare).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ intent: expect.objectContaining({ resource }) }));

    await act(async () => useApp.setState(state => ({ byHost: { ...state.byHost, remote: { ...state.byHost.remote!, sidebar: null } } })));
    expect([...probe.api.cited]).toEqual([]);
    expect(await probe.api.plan()).toEqual({ kind: "none" });
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(wireForSend(ME.hostId, ME.sessionId, draft)).toBe(`请看 ${copied} `);
  });

  it("keeps unknown and ambiguous label-only references verbatim and excludes them from the send plan", async () => {
    seedCollision();
    resolve.mockImplementation(ready());
    store.addChip(DRAFT, ME, { kind: "agent", agent: OTHER });
    await flush();
    resolve.mockClear();
    const absent = agentMentionMarkdown("Ghost", OTHER.sessionId, "unknown");
    const ambiguous = agentMentionMarkdown("Remote", OTHER.sessionId, "fixture");
    const probe = await mount(`${absent} ${ambiguous}`);
    for (const text of [absent, ambiguous, `${absent} ${ambiguous}`]) {
      const event = clip(text);
      expect(probe.api.paste(event as never, vi.fn())).toBe(false);
      expect(event.preventDefault).not.toHaveBeenCalled();
    }
    expect(probe.api.recipientName).toBe("Local Recipient");
    expect(probe.api.offers).toEqual([]);
    expect(await probe.api.plan()).toEqual({ kind: "none" });
    expect(resolve).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
  });

  it("shares the exact same-host or verified remote session and drops a remote citation after it goes away", async () => {
    seedCollision();
    resolve.mockImplementation(ready());
    prepare.mockResolvedValue({ ok: true, value: { preparationId: "fixture-prep" } });
    const probe = await mount(`${localLink} ${qualified}`);
    const insert = vi.fn();
    await act(async () => {
      expect(probe.api.paste(clip(localLink) as never, insert)).toBe(true);
      expect(probe.api.paste(clip(qualified) as never, insert)).toBe(true);
    });
    expect(insert.mock.calls).toEqual([[`${localLink} `], [`${qualified} `]]);
    expect(resolve.mock.calls.map(([body]) => body.resource.agent.hostId)).toEqual([LOCAL_ID, FAR_ID]);
    await act(async () => { expect(await probe.api.plan()).toMatchObject({ kind: "ready" }); });
    expect(prepare).toHaveBeenCalledTimes(1);
    prepare.mockClear();
    await act(async () => useApp.setState(state => ({ byHost: { ...state.byHost, remote: { ...state.byHost.remote!, sidebar: null } } })));
    await act(async () => { expect(await probe.api.plan()).toMatchObject({ kind: "ready", items: [{ resource: { kind: "agent", agent: OTHER } }] }); });
    expect(prepare).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
// Owner 2026-12-02: an artifact from a Remote assistant, pasted into a conversation on EVA, read 「找不到这一项」. A
// `cutex:artifact/af-…@N` link names no host and the composer stamped every artifact chip with the conversation's host,
// so the share was checked on a host that never had it. Now the chip carries the artifact's own host (where it was
// copied, else where a lookup finds it), the send prepares it there, and a refusal says which host / project and why.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key) }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const resolve = vi.fn();
const prepare = vi.fn();
/** Which host has which artifact (detail); every lookup is recorded. */
const shelves: Record<string, Record<string, unknown>> = {};
const lookups: string[] = [];
vi.mock("../src/renderer/src/lib/hostLists", () => ({
  hostApi: (hostId: string) => ({
    mentionGrantResolve: resolve, mentionGrantPrepare: prepare,
    artifactStoreGet: async (id: string) => { lookups.push(hostId); return shelves[hostId]?.[id] ?? null; },
  }),
}));

const store = await import("../src/renderer/src/lib/mentionGrantStore");
const { failureText } = await import("../src/renderer/src/lib/mentionGrantMenu");
const { useMentionGrantsComposer } = await import("../src/renderer/src/lib/useMentionGrantsComposer");
const origins = await import("../src/renderer/src/lib/artifactOrigins");
const { MentionGrantBadge } = await import("../src/renderer/src/components/MentionGrantBadge");
const { useGrantMenu } = await import("../src/renderer/src/lib/mentionGrantMenu");
const { useApp } = await import("../src/renderer/src/store");
const { artifactLinkMarkdown, citedKeys, draftKeyOf, grantResourceKey } = await import("@cutex-desktop/cutex-client/mentions");

const ME = { hostId: "local", sessionId: "cutex.ag-me" };
const DRAFT = draftKeyOf(ME.hostId, ME.sessionId);
const LOCAL_ID = "WORKSTATION", FAR_ID = "remote-box";
const ART = "af-" + "e".repeat(32);
const detail = (projectId: string) => ({ artifact: { artifactId: ART, name: "周报", latestVersion: 4, scope: { kind: "project", id: projectId } }, versions: [] });
const connected = (hostId: string) => ({ kind: "connected", baseUrl: "http://127.0.0.1:1", hostId });
const flush = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
const ready = async (body: { recipient: unknown; resource: unknown }) =>
  ({ ok: true, value: { recipient: body.recipient, resource: body.resource, label: "周报 v4", existingRights: [], allowedRights: ["read"], state: "ready", needsOwnerConnection: false } });

beforeEach(() => {
  useApp.setState({
    daemon: connected(LOCAL_ID), byHost: {}, features: new Set(["workspace-fs", "mention-grants-v1"]),
    hosts: { active: "local", hosts: [{ id: "local", kind: "local", label: "WORKSTATION", conn: { epoch: 1, daemon: connected(LOCAL_ID) } }, { id: "remote", kind: "ssh", label: "Remote", conn: { epoch: 2, daemon: connected(FAR_ID) } }] },
  } as never);
  resolve.mockReset(); prepare.mockReset(); lookups.length = 0;
  for (const key of Object.keys(shelves)) delete shelves[key];
  origins.useArtifactOrigins.setState({ byId: {} });
  store.useMentionGrants.setState({ drafts: {}, offers: {}, labels: {}, sent: {}, grants: {}, sending: {} });
  useGrantMenu.setState({ open: null });
});

async function mountComposer(text = "") {
  let api: ReturnType<typeof useMentionGrantsComposer> | null = null;
  const Probe = ({ value }: { value: string }) => { api = useMentionGrantsComposer({ hostId: "local", sessionId: ME.sessionId, text: value }); return null; };
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(h(Probe, { value: text })));
  return { api: () => api!, rerender: (value: string) => act(async () => root.render(h(Probe, { value }))), unmount: () => act(() => root.unmount()) };
}
async function pasteLink(api: ReturnType<typeof useMentionGrantsComposer>, link: string): Promise<string[]> {
  const inserted: string[] = [];
  const paste = { clipboardData: { getData: () => link }, preventDefault: vi.fn() };
  expect(api.paste(paste as never, text => inserted.push(text))).toBe(true);
  await flush();
  return inserted;
}

describe("a pasted artifact link shares the artifact from the host it lives on", () => {
  it("another host's artifact (a Remote assistant's, pasted on EVA): found there, checked and prepared as Remote's", async () => {
    shelves.remote = { [ART]: detail("pa-internal") };
    resolve.mockImplementation(ready);
    prepare.mockResolvedValue({ ok: true, value: { preparationId: "prep-far", digest: "d", expiresAt: "2026-12-02T10:00:00Z" } });
    const c = await mountComposer();
    const inserted = await pasteLink(c.api(), `cutex:artifact/${ART}@latest`);
    // Looked up here first, then on Remote; the version and name come from Remote.
    expect(lookups).toEqual(["local", "remote"]);
    const md = artifactLinkMarkdown("周报", ART, 4);
    expect(inserted).toEqual([`${md} `]);
    const key = grantResourceKey({ kind: "artifact", hostId: "remote", artifactId: ART, version: 4 });
    expect(store.useMentionGrants.getState().drafts[DRAFT]![key]).toMatchObject({ level: "view" });
    // The check names Remote by its identity (never EVA, which answered resourceNotFound before).
    expect(resolve).toHaveBeenCalledWith({ recipient: { ...ME, hostId: LOCAL_ID }, resource: { kind: "artifact", hostId: FAR_ID, artifactId: ART, version: 4 }, actionId: expect.stringMatching(/^resolve-/) });
    // The draft still cites it under Remote's key (not pruned), and the send prepares it on Remote.
    await c.rerender(`${md} `);
    expect(c.api().cited.has(key)).toBe(true);
    const plan = await store.planGrantSend(DRAFT, ME, c.api().cited);
    expect(plan.kind).toBe("ready");
    expect(prepare).toHaveBeenCalledWith(expect.objectContaining({ intent: expect.objectContaining({ recipient: expect.objectContaining({ hostId: LOCAL_ID }), resource: { kind: "artifact", hostId: FAR_ID, artifactId: ART, version: 4 } }) }));
    if (plan.kind === "ready") expect(plan.mentionGrants.items[0]).toMatchObject({ preparationId: "prep-far" });
    c.unmount();
  });

  it("this host's artifact (another project here) stays this host's: one lookup, no prepare", async () => {
    shelves.local = { [ART]: detail("other-project") };
    resolve.mockImplementation(ready);
    const c = await mountComposer();
    await pasteLink(c.api(), `[周报 v4](cutex:artifact/${ART}@4)`);
    expect(lookups).toEqual(["local"]);
    expect(Object.keys(store.useMentionGrants.getState().drafts[DRAFT]!)).toEqual([grantResourceKey({ kind: "artifact", hostId: "local", artifactId: ART, version: 4 })]);
    c.unmount();
  });

  it("a link copied on Remote (复制链接) is Remote's without asking around", async () => {
    origins.rememberArtifactOrigin(ART, { hostId: "remote", located: true, projectId: null });
    shelves.remote = { [ART]: detail("pa-internal") };
    resolve.mockImplementation(ready);
    const c = await mountComposer();
    await pasteLink(c.api(), `[周报 v4](cutex:artifact/${ART}@4)`);
    expect(lookups).toEqual(["remote"]);
    expect(Object.keys(store.useMentionGrants.getState().drafts[DRAFT]!)).toEqual([grantResourceKey({ kind: "artifact", hostId: "remote", artifactId: ART, version: 4 })]);
    c.unmount();
  });

  it("no connected host has it: the chip says so (not 「找不到这一项」) and the draft keeps the link", async () => {
    resolve.mockResolvedValue({ ok: false, error: { code: "resourceNotFound", retryable: false } });
    const c = await mountComposer();
    const inserted = await pasteLink(c.api(), `[周报 v4](cutex:artifact/${ART}@4)`);
    expect(inserted).toEqual([`${artifactLinkMarkdown("周报", ART, 4)} `]);
    expect(origins.artifactOriginOf(ART)).toEqual({ hostId: "local", located: false, projectId: null });
    const where = { ...origins.artifactWhere(ART, "local"), remote: false };
    const t = (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key);
    expect(failureText(t as never, "resourceNotFound", where)).toBe("mention-grants.failure.artifactNowhere");
    c.unmount();
  });
});

describe("refusals name the host and project", () => {
  const t = (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key);
  it("not found / denied / its host offline, with what can be done; an agent chip keeps the plain texts", () => {
    useApp.setState({ byHost: { remote: { sidebar: { projects: { projects: [{ project_id: "pa-internal", presentation: { display_name: "助理协调" } }] } } } } } as never);
    origins.rememberArtifactOrigin(ART, { hostId: "remote", located: true, projectId: "pa-internal" });
    const where = { ...origins.artifactWhere(ART, "remote"), remote: true };
    expect(where).toMatchObject({ host: "Remote", located: true });
    expect(failureText(t as never, "resourceNotFound", where)).toMatch(/^mention-grants\.failure\.artifactNotFound:/);
    expect(failureText(t as never, "peerPolicyDenied", where)).toMatch(/^mention-grants\.failure\.artifactDenied:/);
    expect(failureText(t as never, "peerUnavailable", where)).toBe('mention-grants.failure.artifactHostOffline:{"host":"Remote"}');
    expect(failureText(t as never, "resourceNotFound")).toBe("mention-grants.reason.unavailable");
  });

  it("the chip's menu says where the artifact is", async () => {
    resolve.mockImplementation(ready);
    origins.rememberArtifactOrigin(ART, { hostId: "remote", located: true, projectId: null });
    const key = store.addChip(DRAFT, ME, { kind: "artifact", hostId: "remote", artifactId: ART, version: 4 }, "周报 v4");
    await flush();
    useGrantMenu.setState({ open: { draft: DRAFT, key } });
    const box = document.createElement("div"); document.body.append(box);
    const root = createRoot(box);
    await act(async () => root.render(h(MentionGrantBadge, { draft: DRAFT, grantKey: key, recipient: ME, recipientName: "Me", name: "周报 v4" })));
    expect(document.querySelector("[data-grant-where]")?.textContent).toBe('mention-grants.chip.where:{"where":"Remote"}');
    act(() => root.unmount()); box.remove();
  });
});

describe("citedKeys", () => {
  it("takes the conversation's host or, per artifact, the host it lives on", () => {
    const text = artifactLinkMarkdown("周报", ART, 4);
    expect([...citedKeys(text, () => null, "local")]).toEqual([grantResourceKey({ kind: "artifact", hostId: "local", artifactId: ART, version: 4 })]);
    expect([...citedKeys(text, () => null, () => "remote")]).toEqual([grantResourceKey({ kind: "artifact", hostId: "remote", artifactId: ART, version: 4 })]);
  });
});

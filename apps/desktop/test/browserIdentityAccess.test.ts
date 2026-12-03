// @vitest-environment jsdom
// r308 浏览器身份与智能体 (owner 2026-12-01): who may use an identity as the renderer shows it, the tab's 「谁 · 哪个身份」,
// the partitions a mount may name, the owner tab opened in an agent's identity, and the send confirmation's lifecycle.
import { describe, expect, it } from "vitest";
import { assistantMayUse, withAssistant, DEFAULT_BROWSER_IDENTITY_ACCESS, type BrowserIdentityAccess, type BrowserIdentityWithAccess } from "../src/renderer/src/lib/browserIdentityAccess";
import { browserAgentPartition, identityDisplayInitial, identityDisplayName, loginWarningText, mountPartitionAllowed, tabAgentLabel } from "../src/renderer/src/modules/browser/identityLabel";
import { browserIdentityEn, browserIdentityZhCN } from "../src/renderer/src/modules/browser/identityMessages";
import { initBrowser, isOwnerAgentIdentity, parseBrowserParams, restoreBrowser } from "../src/renderer/src/modules/browser/browserState";
import { dropSendConfirm, handleSendConfirmEvent, useSendConfirms } from "../src/renderer/src/modules/browser/sendConfirms";
import type { BrowserEvent, BrowserTabView } from "../src/shared/browser";

const LIFE = { hostId: "local", assistantId: "pa-life" };
const READ = { hostId: "remote", assistantId: "pa-read" };
const view = (access: BrowserIdentityAccess): BrowserIdentityWithAccess =>
  ({ id: "1a2b3c4d", name: "工作邮箱", color: "teal", initial: "工", isDefault: false, createdAt: 0, updatedAt: 0, revision: 3, hosts: [], openTabs: 0, access });
const AG = `ag-${"a".repeat(32)}`;
const ONCE = `once-${"b".repeat(32)}`;
const words = { own: "自己的", once: "一次性" };

describe("who may use an identity", () => {
  it("none / chosen by (host, assistant) / all", () => {
    expect(assistantMayUse(view(DEFAULT_BROWSER_IDENTITY_ACCESS), LIFE)).toBe(false);
    const chosen = view({ ...DEFAULT_BROWSER_IDENTITY_ACCESS, assistants: "chosen", chosen: [LIFE] });
    expect(assistantMayUse(chosen, LIFE)).toBe(true);
    expect(assistantMayUse(chosen, { hostId: "remote", assistantId: "pa-life" })).toBe(false);
    expect(assistantMayUse(view({ ...DEFAULT_BROWSER_IDENTITY_ACCESS, assistants: "all" }), READ)).toBe(true);
  });

  it("ticking from the assistant's side: none becomes chosen, the last untick becomes none, all stays all", () => {
    const on = withAssistant(DEFAULT_BROWSER_IDENTITY_ACCESS, LIFE, true);
    expect(on).toMatchObject({ assistants: "chosen", chosen: [LIFE], confirmSends: true, directors: false });
    expect(withAssistant(withAssistant(on, READ, true), LIFE, false)).toMatchObject({ assistants: "chosen", chosen: [READ] });
    expect(withAssistant(on, LIFE, false)).toMatchObject({ assistants: "none", chosen: [] });
    const all = { ...DEFAULT_BROWSER_IDENTITY_ACCESS, assistants: "all" as const };
    expect(withAssistant(all, LIFE, false)).toBe(all);
  });
});

describe("the tab's identity", () => {
  const tab = (over: Partial<BrowserTabView> & { identity?: { kind: "owner" | "own" | "once"; id?: string; name: string } }) =>
    ({ guestId: "g", tabKey: "k", hostId: "local", pageGeneration: 1, url: "", title: "", loading: false, canGoBack: false, canGoForward: false, status: "attached", ...over }) as BrowserTabView & typeof over;

  it("「小爱 · 工作邮箱」, 「小爱 · 自己的」, 「小爱 · 一次性」; an owner tab without an agent has none", () => {
    const lease = { leaseId: "l", sessionId: "s", agentName: "小爱", state: "active", origin: "owner" } as BrowserTabView["lease"];
    expect(tabAgentLabel(tab({ pool: "owner", lease, identity: { kind: "owner", id: "1a2b3c4d", name: "工作邮箱" } }), undefined, words)).toEqual({ agent: "小爱", identity: "工作邮箱" });
    expect(tabAgentLabel(tab({ pool: "agent", identity: { kind: "own", id: AG, name: "小爱" } }), undefined, words)).toEqual({ agent: "小爱", identity: "自己的" });
    expect(tabAgentLabel(tab({ pool: "agent", identity: { kind: "once", name: "小爱" } }), undefined, words)).toEqual({ agent: "小爱", identity: "一次性" });
    expect(tabAgentLabel(tab({ pool: "owner", identity: { kind: "owner", id: "1a2b3c4d", name: "工作邮箱" } }), undefined, words)).toBeNull();
    // An older main names no identity: an owner tab still takes its identity's name, an agent-pool tab none.
    expect(tabAgentLabel(tab({ pool: "owner", lease }), "个人", words)).toEqual({ agent: "小爱", identity: "个人" });
    expect(tabAgentLabel(tab({ pool: "agent", lease }), undefined, words)).toBeNull();
  });

  it("a mount may name only its own partition", () => {
    expect(browserAgentPartition("legacy-agent", "local")).toBe("persist:browser-agent-local");
    expect(browserAgentPartition(AG, "local")).toBe(`persist:browser-${AG}-local`);
    expect(browserAgentPartition(ONCE, "local")).toBe(`browser-${ONCE}-local`);
    expect(browserAgentPartition("default", "local")).toBeNull();
    expect(mountPartitionAllowed({ pool: "agent", agentIdentity: AG, partition: `persist:browser-${AG}-local` }, "local", false)).toBe(true);
    expect(mountPartitionAllowed({ pool: "agent", agentIdentity: AG, partition: `persist:browser-${AG}-remote` }, "local", false)).toBe(false);
    expect(mountPartitionAllowed({ pool: "agent", agentIdentity: ONCE, partition: `persist:browser-${ONCE}-local` }, "local", false)).toBe(false);
    // An older main: no agentIdentity is the old shared pool, and only it.
    expect(mountPartitionAllowed({ pool: "agent", partition: "persist:browser-agent-local" }, "local", false)).toBe(true);
    expect(mountPartitionAllowed({ pool: "agent", partition: `persist:browser-${AG}-local` }, "local", false)).toBe(false);
    expect(mountPartitionAllowed({ pool: "owner", partition: "persist:browser-local" }, "local", false)).toBe(true);
    expect(mountPartitionAllowed({ pool: "owner", partition: "persist:browser-agent-local" }, "local", false)).toBe(false);
  });

  it("替它登录: an owner tab asked in an agent's identity keeps the key for its mount", () => {
    expect(isOwnerAgentIdentity(AG)).toBe(true);
    expect(isOwnerAgentIdentity("legacy-agent")).toBe(true);
    expect(isOwnerAgentIdentity(ONCE)).toBe(false);
    expect(parseBrowserParams({ url: "about:blank", browserIdentityId: AG })).toMatchObject({ browserIdentityId: AG });
    expect(parseBrowserParams({ url: "about:blank", browserIdentityId: "ag-zz" })).not.toHaveProperty("browserIdentityId");
    expect(initBrowser({ url: "about:blank", browserIdentityId: AG }, null)).toMatchObject({ newOwner: true, newIdentity: AG });
    const key = "0f0e0d0c-0b0a-4908-8706-050403020100";
    expect(restoreBrowser({ url: "https://mail.example.com/", title: "", tabKey: key, agentIdentity: AG }, 1)).toMatchObject({ agentIdentity: AG });
    expect(restoreBrowser({ url: "https://mail.example.com/", title: "", tabKey: key, agentIdentity: "default" }, 1)).not.toHaveProperty("agentIdentity");
  });
});

describe("an agent open in an owner identity", () => {
  it("is a visible owner-pool page: pendingOpen without agentOpened (never the background carrier)", () => {
    const key = "0f0e0d0c-0b0a-4908-8706-050403020100";
    const params = parseBrowserParams({ url: "https://mail.example.com/", tabKey: key, pendingOpen: "req-1", ownerPool: true })!;
    expect(params).toMatchObject({ pendingOpen: "req-1", ownerPool: true });
    const state = initBrowser(params, null);
    expect(state).toMatchObject({ pendingOpen: "req-1", ownerPool: true });
    expect(state).not.toHaveProperty("agentOpened");
    expect(initBrowser(parseBrowserParams({ url: "https://mail.example.com/", tabKey: key, pendingOpen: "req-2" })!, null)).toMatchObject({ agentOpened: true });
  });
});

describe("发送、提交前问我", () => {
  const event = (kind: string, sendConfirm: unknown) => ({ kind, hostId: "local", epoch: "e", tabKey: "tab-1", guestId: "g", sendConfirm }) as unknown as BrowserEvent;

  it("a card per tab from send-confirm, gone on send-confirm-ended; other events are not taken", () => {
    useSendConfirms.setState({ byTab: {} });
    expect(handleSendConfirmEvent(event("send-confirm", { confirmId: "c1", sessionId: "s", agentName: "小爱", identityId: "1a2b3c4d", identityName: "工作邮箱", action: "click", label: "发送\u0007", expiresAt: 5 }))).toBe(true);
    expect(Object.values(useSendConfirms.getState().byTab)).toEqual([expect.objectContaining({ confirmId: "c1", tabKey: "tab-1", label: "发送", action: "click" })]);
    // A malformed one (unknown action) is dropped.
    handleSendConfirmEvent(event("send-confirm", { confirmId: "c2", action: "drag" }));
    expect(Object.keys(useSendConfirms.getState().byTab)).toHaveLength(1);
    expect(handleSendConfirmEvent(event("send-confirm-ended", { confirmId: "c1", outcome: "expired" }))).toBe(true);
    expect(useSendConfirms.getState().byTab).toEqual({});
    expect(handleSendConfirmEvent(event("changed", undefined))).toBe(false);
    dropSendConfirm("none");
  });
});

describe("the tab cache keeps the r308 identity", () => {
  it("own / once / owner identities and the agent identity key survive; malformed ones are dropped", async () => {
    const { createBrowserCache } = await import("../src/renderer/src/modules/browser/browserCache");
    const cache = createBrowserCache();
    const base = { hostId: "local", guestId: "g", pageGeneration: 1, url: "https://mail.example.com/", title: "", loading: false, canGoBack: false, canGoForward: false, status: "attached" } as const;
    cache.update({ ...base, tabKey: "a", pool: "agent", agentIdentity: AG, identity: { kind: "own", id: AG, name: "小爱" } } as BrowserTabView);
    cache.update({ ...base, tabKey: "b", pool: "agent", agentIdentity: ONCE, identity: { kind: "once", name: "小爱" } } as BrowserTabView);
    cache.update({ ...base, tabKey: "c", pool: "owner", browserIdentityId: "1a2b3c4d", identity: { kind: "owner", id: "1a2b3c4d", name: "工作邮箱" } } as BrowserTabView);
    cache.update({ ...base, tabKey: "d", pool: "agent", agentIdentity: "default", identity: { kind: "own", id: "default", name: "x" } } as BrowserTabView);
    expect(cache.get("local", "a")).toMatchObject({ agentIdentity: AG, identity: { kind: "own", id: AG, name: "小爱" } });
    expect(cache.get("local", "b")).toMatchObject({ agentIdentity: ONCE, identity: { kind: "once", name: "小爱" } });
    expect(cache.get("local", "c")).toMatchObject({ identity: { kind: "owner", id: "1a2b3c4d", name: "工作邮箱" } });
    expect(cache.get("local", "d")?.identity).toBeUndefined();
    expect(cache.get("local", "d")?.agentIdentity).toBeUndefined();
  });
});

describe("built-in identity names and the login warning (audit 2026-12-01)", () => {
  const en = ((key: string) => (browserIdentityEn as Record<string, string>)[key] ?? key) as never;
  const zh = ((key: string) => (browserIdentityZhCN as Record<string, string>)[key] ?? key) as never;
  it("an unrenamed built-in identity shows in the UI language; a renamed one, and any other, as named", () => {
    expect(identityDisplayName({ id: "legacy-agent", name: "智能体共用（旧）" }, en)).toBe("Legacy shared identity");
    expect(identityDisplayInitial({ id: "legacy-agent", name: "智能体共用（旧）", initial: "旧" }, en)).toBe("L");
    expect(identityDisplayName({ id: "default", name: "个人" }, en)).toBe("Personal");
    expect(identityDisplayInitial({ id: "default", name: "个人", initial: "个" }, en)).toBe("P");
    expect(identityDisplayName({ id: "default", name: "个人" }, zh)).toBe("个人");
    expect(identityDisplayName({ id: "legacy-agent", name: "Old pool" }, en)).toBe("Old pool");
    expect(identityDisplayInitial({ id: "default", name: "个人", initial: "我" }, en)).toBe("我");
    expect(identityDisplayName({ id: "1a2b3c4d", name: "个人" }, en)).toBe("个人");
  });
  it("an agent's own / one-time identity is not called the shared environment; an older main keeps the old words", () => {
    const t = ((key: string, v?: Record<string, string>) => (v ? `${key}:${Object.values(v).join(",")}` : key)) as never;
    expect(loginWarningText({ kind: "own", id: AG, name: "小爱" }, t)).toBe("browser.login.warningOwn:小爱");
    expect(loginWarningText({ kind: "once", name: "小爱" }, t)).toBe("browser.login.warningOnce:小爱");
    expect(loginWarningText({ kind: "owner", id: "legacy-agent", name: "智能体共用（旧）" }, t)).toBe("browser.login.warningLegacy:browser.identity.legacyName");
    expect(loginWarningText({ kind: "owner", id: "1a2b3c4d", name: "工作邮箱" }, t)).toBe("browser.login.warningOwner:工作邮箱");
    expect(loginWarningText(undefined, t)).toBe("browser.login.warning");
  });
});

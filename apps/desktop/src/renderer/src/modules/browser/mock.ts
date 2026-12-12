// Preview is deliberately an inert browser card. The ordinary mock bridge has no browser namespace;
// BrowserBody shows its localized placeholder and never creates a webview / loads an external URL.
// The host reports browser-open-full-access (r236), so Settings → 浏览器 shows the full-access hint
// (`?legacy`: the older wording).
// `?browserBackground`: every browser card previews a background agent tab (main's offscreen
// carrier, 2026-10-18) with a locally drawn live thumbnail that ticks once per second.
// `?browserChrome=none|granted|operating|paused|pending` (`&browserPool=agent`, `&browserZoom=1.25`): every browser card
// shows an attached page in that control state, so the card's three rows can be looked at without a host (the buttons
// reach no bridge; a click reports a failure in the row).
// `&browserBlocked=open|noopen`: main refused an automatic navigation into a private origin — the in-tab notice, with or
// without 仍然打开 (which reaches no bridge here: clicking it shows the inline failure).
// `&browserNotice=certificate[,download,popup]`: main's one-click owner notices (ownerNotices.ts) on that page.
// r308 `&browserTabIdentity=owner|own|once|legacy`: the tab names its identity (「Moth · 工作 Outlook」 / 自己的 / 一次性 /
// 智能体共用（旧）); `&browserSend`: main holds Moth's 「发送」 in 工作 Outlook (发送、提交前问我) on each preview tab.
// `?browserIdentitiesV1`: the host speaks browser-identities-v1 (no claim card / 自开页面审批 / BrowserClaim rule).
// `&browserCarried` (with browserChrome=granted|operating): main carries the owner tab in its background carrier for the
// agent holding it (owner 2026-12-02) — the card's live-picture view and 「X 后台操作中」.
// `&browserPresenter=available|active`: 演讲者视图 (docs/design/presenter-view.md) — the 「演讲者视图」 entry / the card while presenting.
// `&browserNotice=show`: main asks the owner to show the tab (「显示这个标签」, owner 2026-12-02).
// `&browserShowScene` (with browserChrome=granted): demo-cluster-r3 holds this tab and two more (grants last across turns);
// its ANU · Outlook tab waits to be shown, and its history has the refused fill with 「显示这个标签」.
import type { ModuleMock } from "../../dev/mockTypes";
import { browserActivation, type BrowserTabView } from "../../../../shared/browser";
import { DEFAULT_BROWSER_IDENTITY_ID, DEFAULT_BROWSER_IDENTITY_PREFS, type BrowserAgentIdentityView, type BrowserIdentityAccess, type BrowserHistoryEntry, type BrowserIdentityBridge, type BrowserIdentityEvent, type BrowserIdentityPrefs, type BrowserIdentityStorage, type BrowserIdentitySyncState, type BrowserIdentityView, type BrowserIdentityLook, type BrowserIdentityLookChange, type BrowserSavedLoginView } from "../../../../shared/browserIdentity";

// `?browserIdentities` (浏览器身份, package 0 skeleton): an in-memory identities / history / prefs / passwords bridge for
// the identity UI (switcher, settings, history page, password pages). The rest of the browser bridge is inert here.
// r308 (浏览器身份与智能体): each identity has 谁可以用 — 工作 Outlook is open to 生活助理, 智能体共用（旧） (the old shared
// agent pool) only to the owner — and the agents' own identities are listed (Kai, Eva; Rei's session is gone).
const LIFE_PA = { hostId: "local", assistantId: "pa-5c1f0e7a9b2d4c8e8f61a3b0d2c4e6f8" };
/** The preview's 「选择图片…」: a drawn 64 px picture standing for main's squared PNG. */
function mockIdentityPicture(seed: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "data:image/png;base64,";
  const hues = [[28, 200], [330, 260], [150, 45]][seed % 3]!;
  const g = ctx.createLinearGradient(0, 0, 64, 64);
  g.addColorStop(0, `hsl(${hues[0]} 80% 60%)`); g.addColorStop(1, `hsl(${hues[1]} 70% 45%)`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.beginPath(); ctx.arc(32, 26, 11, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(32, 60, 22, 16, 0, 0, Math.PI * 2); ctx.fill();
  return canvas.toDataURL("image/png");
}
const pickedPictures = new Map<string, string>();
function mockLook(look: BrowserIdentityLookChange): BrowserIdentityLook | undefined {
  if (look.kind === "icon") return { kind: "icon", icon: look.icon };
  if (look.kind === "image") { const src = pickedPictures.get(look.token); if (!src) throw new Error("browser_identity_image_expired"); return { kind: "image", src }; }
  return undefined;
}

export function mockBrowserIdentities(): BrowserIdentityBridge {
  const now = Date.now();
  const NONE: BrowserIdentityAccess = { assistants: "none", chosen: [], directors: false, confirmSends: true };
  const view = (id: string, name: string, color: BrowserIdentityView["color"], initial: string, openTabs: number, access: BrowserIdentityAccess = NONE, legacy = false): BrowserIdentityView =>
    ({ id, name, color, initial, isDefault: id === DEFAULT_BROWSER_IDENTITY_ID, createdAt: now - 864e5, updatedAt: now - 864e5, revision: 1, hosts: ["local"], openTabs, access: structuredClone(access), ...(legacy ? { legacy: true } : {}) });
  let identities: BrowserIdentityView[] = [view(DEFAULT_BROWSER_IDENTITY_ID, "个人", null, "人", 1), view("1a2b3c4d", "工作 Outlook", "teal", "工", 2, { ...NONE, assistants: "chosen", chosen: [LIFE_PA] }), view("5e6f7a8b", "学校", "violet", "学", 1),
    view("legacy-agent", "智能体共用（旧）", "orange", "旧", 0, NONE, true)];
  // `&browserIdentityLooks` (owner 2026-12-02): the new colours and marks — 个人 coloured, an icon, an own colour, a picture.
  if (typeof location !== "undefined" && new URLSearchParams(location.search).has("browserIdentityLooks")) {
    Object.assign(identities[0]!, { color: "amber" });
    Object.assign(identities[1]!, { color: "blue", look: { kind: "icon", icon: "briefcase" } });
    Object.assign(identities[2]!, { color: "#2a9d8f", look: { kind: "icon", icon: "graduation-cap" } });
    identities.splice(3, 0, { ...view("9a8b7c6d", "家庭", "fuchsia", "家", 1), look: { kind: "image", src: mockIdentityPicture(0) } }, view("3c4d5e6f", "购物", "lime", "购", 0));
  }
  let agents: BrowserAgentIdentityView[] = [
    { key: "ag-a1f0c3d2e4b5a6978877665544332211", hostId: "local", sessionId: "kai", agentName: "Kai", createdAt: now - 3 * 864e5, lastUsedAt: now - 2 * 3600e3, openTabs: 1 },
    { key: "ag-b2e1d4c3f5a6b7089988776655443322", hostId: "local", sessionId: "eva", agentName: "Eva", createdAt: now - 864e5, lastUsedAt: now - 864e5, openTabs: 0 },
    { key: "ag-c3d2e5f4a6b7c8190099887766554433", hostId: "ssh-7a3f01c2", sessionId: "rei-old", agentName: "Rei", createdAt: now - 20 * 864e5, lastUsedAt: now - 15 * 864e5, openTabs: 0 },
  ];
  let current = "1a2b3c4d";
  let prefs: BrowserIdentityPrefs = { ...DEFAULT_BROWSER_IDENTITY_PREFS };
  const sites: [string, string][] = [["https://outlook.office.com/mail/", "邮件 - 工作 Outlook"], ["https://outlook.office.com/calendar/", "日历"], ["https://teams.microsoft.com/v2/", "Teams 聊天"], ["https://www.electronjs.org/docs/latest/api/session", "Electron session API"]];
  let history: BrowserHistoryEntry[] = Array.from({ length: 60 }, (_, i) => {
    const [url, title] = sites[i % sites.length] as [string, string];
    return { id: `h${i}`, identityId: "1a2b3c4d", hostId: "local", url, title, visitedAt: now - i * 47 * 60_000, transition: i % 3 ? "link" as const : "typed" as const };
  });
  let logins: BrowserSavedLoginView[] = [
    { id: "pw1", identityId: "1a2b3c4d", origin: "https://login.microsoftonline.com", username: "yang.j@company.com", createdAt: now - 5 * 864e5, updatedAt: now - 864e5 },
    { id: "pw2", identityId: "1a2b3c4d", origin: "https://login.microsoftonline.com", username: "it-admin@company.com", createdAt: now - 9 * 864e5, updatedAt: now - 9 * 864e5 },
  ];
  let never: Record<string, string[]> = { "1a2b3c4d": ["https://accounts.example.org"] };
  const listeners = new Set<(event: BrowserIdentityEvent) => void>();
  const state = () => ({ identities: structuredClone(identities), current });
  const emit = (event: BrowserIdentityEvent) => { for (const l of listeners) l(event); };
  const changed = () => { emit({ kind: "identities", state: state() }); return state(); };
  // `&browserPassword=save|update|fill|granted`: every preview tab gets that password prompt / fill offer.
  const pw = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("browserPassword");
  if (pw && typeof window !== "undefined") {
    const sent = new Set<string>();
    window.addEventListener("cutex-preview-browser-tab", (event) => {
      const { hostId, tabKey } = (event as CustomEvent<{ hostId: string; tabKey: string }>).detail;
      if (sent.has(tabKey)) return;
      sent.add(tabKey);
      setTimeout(() => {
        if (pw === "save" || pw === "update") emit({ kind: "passwordPrompt", prompt: { promptId: `preview-prompt-${tabKey}`, hostId, tabKey, identityId: "1a2b3c4d", origin: "https://login.microsoftonline.com", username: "sam@uni.example.edu", kind: pw } });
        else emit({ kind: "fillOffer", offer: { offerId: `preview-offer-${tabKey}`, hostId, tabKey, identityId: "1a2b3c4d", origin: "https://login.microsoftonline.com", field: { x: 40, y: 120, width: 280, height: 32 },
          logins: [{ id: "l1", username: "sam@uni.example.edu" }, { id: "l2", username: "sam.work@example.com" }], ...(pw === "granted" ? { grantedTo: { agentName: "Mika" } } : {}) } });
      }, 400);
    });
  }
  const find = (id: string) => { const v = identities.find((i) => i.id === id); if (!v) throw new Error("unknown_identity"); return v; };
  // 跨主机同步: two hosts (this one synced, the workstation at the limit), an identity another host deleted whose data
  // is still here (清除 / 暂不), and a rename arriving from another host a moment later. `&browserSync=reasons` adds
  // hosts without a switch (old cutex, not the owner's connection); `&browserSync=none` = a main without sync.
  const syncMode = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("browserSync");
  const minutesAgo = (m: number) => new Date(now - m * 60_000).toISOString();
  let sync: BrowserIdentitySyncState = {
    hosts: [
      { hostId: "local", state: "synced", lastSyncAt: minutesAgo(3) },
      { hostId: "ssh-7a3f01c2", state: "limit", lastSyncAt: minutesAgo(42) },
      ...(syncMode === "reasons" ? [{ hostId: "ssh-ae3e47b1", state: "unsupported" as const, lastSyncAt: null }, { hostId: "dev-preview", state: "notOwner" as const, lastSyncAt: null }] : []),
    ],
    cleanups: [{ identityId: "9c0d1e2f", name: "旧项目", color: "orange", deletionRevision: 7, hosts: ["local", "ssh-7a3f01c2"] }],
  };
  // Per identity: this computer, a configured SSH host, and a leftover of an SSH host removed before removals were tracked.
  const MB = 1024 * 1024;
  const stored: Record<string, BrowserIdentityStorage[]> = {};
  const storageOf = (id: string) => (stored[id] ??= [
    { hostId: "local", siteDataBytes: 13 * MB, cacheBytes: 173 * MB },
    { hostId: "ssh-7a3f01c2", siteDataBytes: 4 * MB, cacheBytes: 38 * MB },
    { hostId: "ssh-b79c33a8", siteDataBytes: 21 * MB, cacheBytes: null, removedHost: true },
  ]);
  const syncChanged = () => { emit({ kind: "sync", state: structuredClone(sync) }); return structuredClone(sync); };
  if (syncMode !== "none" && typeof window !== "undefined") setTimeout(() => {
    const school = identities.find((i) => i.id === "5e6f7a8b");
    if (school) { Object.assign(school, { name: "学校 · 研究生", revision: school.revision + 1 }); changed(); }
  }, 1500);
  return {
    state: async () => state(),
    create: async (name, color, initial, look) => { const v = view(Math.random().toString(16).slice(2, 10).padEnd(8, "0"), name, color, initial ?? [...name][0]!, 0); const l = look && mockLook(look); if (l) v.look = l; identities = [...identities, v]; changed(); return v; },
    update: async (id, expectedRevision, { look, ...change }) => {
      const v = find(id);
      if (v.revision !== expectedRevision) throw new Error("revision_conflict");
      Object.assign(v, change, { revision: v.revision + 1, updatedAt: Date.now() });
      if (look) { const next = mockLook(look); if (next) v.look = next; else delete v.look; }
      changed(); return structuredClone(v);
    },
    pickImage: async () => { const token = Math.random().toString(16).slice(2).padEnd(32, "0").slice(0, 32); pickedPictures.set(token, mockIdentityPicture(pickedPictures.size + 1)); return { token, src: pickedPictures.get(token)! }; },
    setCurrent: async (id) => { find(id); current = id; return changed(); },
    signOut: async (id) => { find(id).openTabs = 0; changed(); },
    signOutHost: async (id, hostId) => { find(id); storageOf(id).forEach((s) => { if (s.hostId === hostId) Object.assign(s, { siteDataBytes: 0, cacheBytes: 0 }); }); changed(); },
    clearLeftover: async (id, hostId) => { find(id); stored[id] = storageOf(id).filter((s) => s.hostId !== hostId); changed(); },
    remove: async (id) => { if (id === DEFAULT_BROWSER_IDENTITY_ID) throw new Error("default_identity"); identities = identities.filter((i) => i.id !== id); if (current === id) current = DEFAULT_BROWSER_IDENTITY_ID; changed(); },
    storage: async (id) => structuredClone(storageOf(id)),
    signedInSites: async (id, hostId) => storageOf(id).some((s) => s.hostId === hostId && s.removedHost) ? [] : hostId === "local" ? ["outlook.office.com", "login.microsoftonline.com", "teams.microsoft.com"] : ["github.com", "outlook.office.com"],
    clearData: async (request) => {
      if (request.types.includes("history")) { history = history.filter((h) => h.identityId !== request.identityId); emit({ kind: "history", identityId: request.identityId, hostId: "local" }); }
    },
    prefs: async (patch) => (prefs = { ...prefs, ...patch }),
    history: async (query) => {
      const text = query.text?.toLowerCase();
      const rows = history.filter((h) => h.identityId === query.identityId && h.hostId === query.hostId && (query.before === undefined || h.visitedAt < query.before) && (!text || `${h.title} ${h.url}`.toLowerCase().includes(text)));
      const entries = rows.slice(0, query.limit ?? 100);
      return { entries, nextBefore: rows.length > entries.length ? entries.at(-1)!.visitedAt : null };
    },
    topSites: async (identityId, hostId, limit = 8) => sites.slice(0, limit).map(([url, title], i) => ({ url, title, visits: 20 - i })).filter(() => identityId !== "" && hostId !== ""),
    historyDelete: async (target) => { history = history.filter((h) => !("ids" in target ? target.ids.includes(h.id) : new URL(h.url).origin === target.origin)); emit({ kind: "history", identityId: target.identityId, hostId: target.hostId }); },
    passwords: async (identityId) => logins.filter((l) => l.identityId === identityId),
    passwordUpdate: async (id, username) => { logins = logins.map((l) => (l.id === id ? { ...l, username, updatedAt: Date.now() } : l)); },
    passwordRemove: async (id) => { logins = logins.filter((l) => l.id !== id); },
    passwordReveal: async () => {},
    passwordStatus: async () => ({ available: true, keyLost: false, unreadable: 0, graceMinutes: prefs.passwordHelloGrace ? 5 : 0 }),
    passwordCopy: async () => {},
    neverSave: async (identityId, remove) => (never[identityId] = (never[identityId] ?? []).filter((o) => o !== remove)),
    promptAnswer: async (promptId) => emit({ kind: "passwordPromptClosed", promptId }),
    fill: async (offerId) => emit({ kind: "fillOfferClosed", offerId }),
    dismissOffer: async (offerId) => emit({ kind: "fillOfferClosed", offerId }),
    syncState: async () => { if (syncMode === "none") throw new Error("unsupported_operation"); return structuredClone(sync); },
    setHostSync: async (hostId, enabled) => {
      sync = { ...sync, hosts: sync.hosts.map((h) => h.hostId === hostId ? { ...h, state: enabled ? "syncing" : "off" } : h) };
      return syncChanged();
    },
    confirmCleanup: async (identityId, deletionRevision) => {
      sync = { ...sync, cleanups: sync.cleanups.filter((c) => !(c.identityId === identityId && c.deletionRevision === deletionRevision)) };
      return syncChanged();
    },
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    setAccess: async (id, expectedRevision, access) => {
      const v = find(id);
      if (v.revision !== expectedRevision) throw new Error("revision_conflict");
      Object.assign(v, { access: structuredClone(access), revision: v.revision + 1, updatedAt: Date.now() });
      changed(); return structuredClone(v);
    },
    agentIdentities: async () => structuredClone(agents),
    clearAgentIdentity: async (key) => { agents = agents.filter((a) => a.key !== key); emit({ kind: "agentIdentities" } as unknown as BrowserIdentityEvent); },
  };
}


function previewNotices(kinds: string[], agentName = "Moth"): BrowserTabView["ownerNotices"] {
  const all = {
    certificate: { id: "preview-notice-certificate", kind: "certificate" as const, url: "https://10.0.0.1/cgi-bin/luci",
      detail: "3F:9A:0C:51:E2:7B:44:D8:19:A6:C3:72:5E:0B:8F:D1:26:4C:9E:B7:03:58:AA:E4:61:1D:F2:89:C5:37:6B:0E" },
    download: { id: "preview-notice-download", kind: "download" as const, url: "https://example.org/export/report-2026-11.csv", detail: "report-2026-11.csv" },
    popup: { id: "preview-notice-popup", kind: "popup" as const, url: "https://accounts.example.com/oauth/authorize?client_id=demo" },
    show: { id: "preview-notice-show", kind: "show" as const, url: "https://outlook.office.com/mail/", detail: agentName },
  };
  return kinds.flatMap(kind => kind in all ? [all[kind as keyof typeof all]] : []);
}
// `&browserIdentity=1a2b3c4d,default,5e6f7a8b`: the preview tabs take these 浏览器身份 in turn.
let identityTurn = 0;
function previewIdentity(params: URLSearchParams): { browserIdentityId?: string } {
  const list = params.get("browserIdentity")?.split(",").filter(Boolean) ?? [];
  return list.length ? { browserIdentityId: list[identityTurn++ % list.length] } : {};
}
function previewTabIdentity(params: URLSearchParams): { identity?: { kind: "owner" | "own" | "once"; id?: string; name: string }; browserIdentityId?: string } {
  const kind = params.get("browserTabIdentity");
  if (kind === "owner") return { identity: { kind: "owner", id: "1a2b3c4d", name: "工作 Outlook" }, browserIdentityId: "1a2b3c4d" };
  if (kind === "legacy") return { identity: { kind: "owner", id: "legacy-agent", name: "智能体共用（旧）" } };
  if (kind === "own") return { identity: { kind: "own", id: "ag-a1f0c3d2e4b5a6978877665544332211", name: "Moth" } };
  if (kind === "once") return { identity: { kind: "once", name: "Moth" } };
  return {};
}
function previewChrome(params: URLSearchParams): void {
  const state = params.get("browserChrome");
  if (!state) return;
  browserActivation.complete(browserActivation.begin());
  window.addEventListener("cutex-preview-browser-tab", (event) => {
    const { hostId, tabKey, url } = (event as CustomEvent<{ hostId: string; tabKey: string; url: string }>).detail;
    const service = url.startsWith("cutex:service/");
    const whatsApp = url.startsWith("https://web.whatsapp.com/");
    const scene = params.has("browserShowScene");
    const agent = scene ? { sessionId: SHOW_SCENE_AGENT, agentName: "demo-cluster-r3" } : { sessionId: "s-moth", agentName: "Moth" };
    const lease = state === "none" ? undefined : { leaseId: "preview-lease", ...agent, state: state === "pending" ? "pending" as const : "active" as const, origin: "owner" as const };
    const view: BrowserTabView = {
      hostId, tabKey, guestId: "preview-guest", pageGeneration: 1, status: "attached", loading: false, canGoBack: true, canGoForward: false,
      // `&browserBlank`: the page is about:blank (the new tab page of an owner tab).
      // WhatsApp's own page (`?wa&browserChrome=none`): its tab on web.whatsapp.com with 3 unread in the title (the Rail badge).
      url: service || whatsApp ? url : params.has("browserBlank") ? "about:blank" : "https://example.org/research/notes", title: service ? "RNA velocity" : whatsApp ? "(3) WhatsApp" : params.has("browserBlank") ? "" : "Research notes · Example",
      pool: params.get("browserPool") === "agent" || ["own", "once", "legacy"].includes(params.get("browserTabIdentity") ?? "") ? "agent" : "owner", ...previewIdentity(params), ...previewTabIdentity(params), zoom: Number(params.get("browserZoom")) || undefined, lease,
      control: lease && state !== "pending" ? { grantee: agent.agentName, state: state === "paused" ? "paused" : "granted", operating: state === "operating" } : undefined,
      ...(params.has("browserCarried") ? { carrier: "background" as const } : {}),
      // `&browserPresenter=available|active|returning`: 演讲者视图 — the entry on a page that offers progressReview, the card while presenting.
      // `&browserPresenter=page|pageLost`: the deck's own presenter page in this tab (the audience window elsewhere / its display lost).
      ...(params.get("browserPresenter") === "page" ? { presenter: "page" as const } : params.get("browserPresenter") === "pageLost" ? { presenter: "page" as const, presenterDisplayLost: true as const } : params.get("browserPresenter") === "pageWindow" ? { presenter: "page" as const, presenterWindow: true as const } : {}),
      ...(params.get("browserPresenter") === "available" ? { presenter: "available" as const } : params.get("browserPresenter") === "active" || params.get("browserPresenter") === "returning" ? { presenter: params.get("browserPresenter") as "active", carrier: "background" as const } : {}),
      ownerNotices: params.has("browserNotice") ? previewNotices(params.get("browserNotice")!.split(","), agent.agentName) : undefined,
      blockedNavigation: params.has("browserBlocked") ? { id: "preview-blocked-1", url: "http://10.0.0.20:8123/lovelace/0?kiosk", canOpen: params.get("browserBlocked") !== "noopen" } : undefined,
    };
    // browserCache.ts takes it (dev-only listener): a module mock reaches module state only through events.
    window.dispatchEvent(new CustomEvent("cutex-preview-browser-view", { detail: view }));
    if (scene && lease) for (const [key, title, url, asks] of [["preview-held-outlook", "Inbox · ANU · Outlook", "https://outlook.office.com/mail/", true], ["preview-held-canvas", "COMP4670 · Canvas", "https://canvas.example.edu/courses/12", false]] as const) {
      const held: BrowserTabView = { ...view, tabKey: key, guestId: `preview-guest-${key}`, url, title, lease: { ...lease, leaseId: `preview-lease-${key}` },
        ownerNotices: asks ? [{ id: `preview-notice-show-${key}`, kind: "show", url, detail: agent.agentName }] : undefined };
      window.dispatchEvent(new CustomEvent("cutex-preview-browser-view", { detail: held }));
    }
    if (params.has("browserSend")) setTimeout(() => window.dispatchEvent(new CustomEvent("cutex-preview-browser-send-confirm", { detail: { hostId, tabKey, sendConfirm: {
      confirmId: `preview-send-${tabKey}`, sessionId: "s-moth", agentName: "Moth", identityId: "1a2b3c4d", identityName: "工作 Outlook", action: "click", label: "发送", expiresAt: Date.now() + 120_000 } } })), 300);
  });
}

const SHOW_SCENE_AGENT = "demo-cluster";
/** `&browserShowScene`: demo-cluster-r3's history — the fill main refused on an owner-identity tab that was not on screen. */
function showSceneThread(): unknown {
  const sec = (ago: number) => Math.floor(Date.now() / 1000) - ago;
  // `&browserCarried`: main moved the tab into its background carrier for this write instead (owner 2026-12-02).
  const carried = new URLSearchParams(location.search).has("browserCarried");
  const refusal = carried ? { error: { code: "busy", message: "This tab is moving to the background", retryable: true, details: { reason: "moving_to_background" } } }
    : { error: { code: "unsupported_operation", message: "Keyboard input needs this page to hold the app's keyboard focus", retryable: false, details: { reason: "owner_asked_to_show" } } };
  return { thread: { id: `thread-${SHOW_SCENE_AGENT}`, turns: [{ id: "show-scene-t0", status: "completed", startedAt: sec(200), completedAt: sec(170), items: [
    { type: "userMessage", id: "show-scene-u0", content: [{ type: "text", text: "帮我回一下导师的邮件，说周四下午可以。" }] },
    { type: "mcpToolCall", id: "show-scene-c0", server: "cutex", tool: "browser_read", status: "completed", arguments: { title: "Read the Outlook inbox" }, result: { content: [{ type: "text", text: "{}" }], isError: false }, error: null, durationMs: 300 },
    { type: "mcpToolCall", id: "show-scene-c1", server: "cutex", tool: "browser_act", status: "failed", arguments: { title: "Type the reply", action: { kind: "fill", ref: "e12", text: "…" } },
      result: { content: [{ type: "text", text: JSON.stringify(refusal) }], isError: true }, error: null, durationMs: 4 },
    ...(carried ? [{ type: "mcpToolCall", id: "show-scene-c2", server: "cutex", tool: "browser_act", status: "completed", arguments: { title: "Type the reply", action: { kind: "fill", ref: "e14", text: "…" } },
      result: { content: [{ type: "text", text: "{}" }], isError: false }, error: null, durationMs: 180 }] : []),
    { type: "agentMessage", id: "show-scene-a0", text: carried ? "Outlook 标签在后台重新打开了，我重新读取后写好了回复草稿，等你看过再发送。" : "Outlook 标签没显示在屏幕上，我没法输入。已请你显示它，点一下「显示这个标签」后我再继续。" },
  ] }] } };
}

function drawThumbnail(tick: number): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = 480; canvas.height = 270;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#fafafa"; g.fillRect(0, 0, 480, 270);
  g.fillStyle = `hsl(${(tick * 37) % 360} 60% 55%)`; g.fillRect(0, 0, 48, 48);
  g.fillStyle = "#222"; g.font = "18px sans-serif";
  g.fillText("Agent page (preview)", 24, 90);
  g.fillText(`step ${tick}`, 24, 120);
  return canvas.toDataURL("image/jpeg", 0.7);
}
export const mock: ModuleMock = {
  features: { new: ["browser-open-full-access"] },
  thread: (sessionId) => sessionId === SHOW_SCENE_AGENT && typeof location !== "undefined" && new URLSearchParams(location.search).has("browserShowScene") ? showSceneThread() : null,
  bridge() {
    // `?browserIdentities`: identities.ts takes this dev-only bridge while the preview has no browser bridge (set here,
    // before the modules start).
    if (typeof location !== "undefined" && new URLSearchParams(location.search).has("browserIdentities")) {
      (window as { __cutexPreviewBrowserIdentities?: unknown }).__cutexPreviewBrowserIdentities = mockBrowserIdentities();
      // r308 发送记录: what 「发送、提交前问我」 did not hold.
      const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
      (window as { __cutexPreviewBrowserSendAudit?: unknown }).__cutexPreviewBrowserSendAudit = [
        { at: ago(4), sessionId: "kai", agentName: "生活助理", identityName: "工作 Outlook", origin: "https://outlook.office.com", path: "/owa/service.svc", method: "POST" },
        { at: ago(52), sessionId: "kai", agentName: "生活助理", identityName: "工作 Outlook", origin: "https://outlook.office.com", path: "/owa/startupdata.ashx", method: "POST" },
        { at: ago(190), sessionId: "eva", agentName: "Eva", identityName: "学校", origin: "https://canvas.example.edu", path: "/api/v1/courses/12/discussion_topics", method: "PUT" },
      ];
    }
    return {};
  },
  start() {
    if (typeof document === "undefined") return;
    previewChrome(new URLSearchParams(location.search));
    if (!new URLSearchParams(location.search).has("browserBackground")) return;
    let tick = 0;
    // The preview has no browser bridge: hand the frame to thumbnails.ts's dev-only listener.
    const paint = () => { const image = drawThumbnail(++tick); if (image) window.dispatchEvent(new CustomEvent("cutex-preview-browser-thumbnail", { detail: image })); };
    paint(); setInterval(paint, 1000);
  },
};

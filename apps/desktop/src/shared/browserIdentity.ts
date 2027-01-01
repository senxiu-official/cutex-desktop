// 浏览器身份 (browser identities: Edge-style profiles of the owner's browser), its history, search and saved passwords —
// the shared contract (design: artifact browser-profiles-design v3). One identity = one set of logins: a persistent
// partition per (identity, host). The default identity 「个人」 is today's owner partition. r308 (browser-identities-v1):
// every tab runs in one identity — an owner identity (the owner's list, including 「智能体共用（旧）」, the old shared agent
// pool), an agent's own persistent identity, or a one-time one — and an agent enters an owner identity only as its
// `access` allows. Main owns everything here; the renderer gets display views only (never a cookie, never a password unless
// the owner asked to show one after the store's system check).
//
// Code names: "browser identity" (owner-facing 浏览器身份). Not "profile" (an agent Profile) and not the tab's
// provenance `BrowserMountIdentity` in ./browser.
import { MARK_ICON_IDS } from "./markIcons";
import { browserEgressExitFields, isBrowserEgressExitId, type BrowserIdentityEgressBridge, type BrowserIdentityEgressRequest, type BrowserIdentityEgressState } from "./browserEgress";

export const BROWSER_IDENTITY_CHANNEL = "cutex-desktop:browser-identity";

/** The identity behind today's owner partition `persist:browser-<hostId>`; cannot be deleted. */
export const DEFAULT_BROWSER_IDENTITY_ID = "default";
/** Main-minted ids of the other identities, immutable; partitions `persist:browser-id-<id>-<hostId>`. New ids are 32 lowercase
 *  hex (cutex r297 `browser-identity-sync-v1` ids); 8 hex stays accepted. Sync carries only id / name / color / revision /
 *  deletions (a host without `browser-identity-look-v1` gets the nearest of its six colours); initial, look (icon / picture),
 *  current choice, tabs, cookies, permissions, search, history and passwords stay on this desktop. */
export const BROWSER_IDENTITY_ID = /^(?:default|[a-f0-9]{8}|[a-f0-9]{32})$/;
export const isBrowserIdentityId = (v: unknown): v is string => typeof v === "string" && BROWSER_IDENTITY_ID.test(v);
/** 「智能体共用（旧）」: the old shared agent pool `persist:browser-agent-<hostId>` (its partition is kept), listed as an owner
 *  identity that no agent may use until the owner opens it. Not an owner-class partition: no history, saved passwords or
 *  certificate exceptions; never synced; never the current identity. */
export const LEGACY_AGENT_IDENTITY_ID = "legacy-agent";
/** An agent's own persistent identity: "ag-" + the first 32 hex of SHA-256(hostId NUL cutexSessionId); partition
 *  `persist:browser-ag-<32 hex>-<hostId>`, on the agent's own host. */
export const AGENT_IDENTITY_KEY = /^ag-[a-f0-9]{32}$/;
/** A one-time identity: in-memory partition `browser-once-<32 hex>-<hostId>`, cleared when its last tab closes. */
export const ONCE_IDENTITY_KEY = /^once-[a-f0-9]{32}$/;
export const isAgentIdentityKey = (v: unknown): v is string => typeof v === "string" && AGENT_IDENTITY_KEY.test(v);
/** An entry of the owner's identity list: an owner identity or 「智能体共用（旧）」. */
export const isListedIdentityId = (v: unknown): v is string => isBrowserIdentityId(v) || v === LEGACY_AGENT_IDENTITY_ID;
/** Anything whose logins the owner may inspect or clear: a listed identity or an agent's own identity. */
const isLoginIdentityId = (v: unknown): v is string => isListedIdentityId(v) || isAgentIdentityKey(v);

/** Who may use an owner identity besides the owner (desktop-local, never synced). */
export interface BrowserIdentityAccess {
  /** 只有我 / 我和选定的助理 / 我和所有助理. */
  assistants: "none" | "chosen" | "all";
  /** Used when `assistants` is "chosen"; assistants are named by host and assistant id, never by session. */
  chosen: { hostId: string; assistantId: string }[];
  /** 「项目主管也可用」. */
  directors: boolean;
  /** 「发送/提交前问我」: an agent's recognised send / submit in this identity waits for the owner. */
  confirmSends: boolean;
}
export const BROWSER_IDENTITY_ACCESS_CHOSEN_MAX = 64;
export const DEFAULT_BROWSER_IDENTITY_ACCESS: Readonly<BrowserIdentityAccess> = Object.freeze({ assistants: "none", chosen: [], directors: false, confirmSends: true });
const isAssistantId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9._:-]{1,200}$/.test(v);
/** Strict parse (unknown keys, duplicates, bad ids refused); null when invalid. */
export function parseBrowserIdentityAccess(v: unknown): BrowserIdentityAccess | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (!Object.keys(o).every((k) => ["assistants", "chosen", "directors", "confirmSends"].includes(k))
    || !["none", "chosen", "all"].includes(o.assistants as string) || typeof o.directors !== "boolean" || typeof o.confirmSends !== "boolean"
    || !Array.isArray(o.chosen) || o.chosen.length > BROWSER_IDENTITY_ACCESS_CHOSEN_MAX) return null;
  const seen = new Set<string>(), chosen: BrowserIdentityAccess["chosen"] = [];
  for (const item of o.chosen as unknown[]) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const c = item as Record<string, unknown>;
    if (Object.keys(c).length !== 2 || !isHostIdValue(c.hostId) || !isAssistantId(c.assistantId)) return null;
    const key = `${c.hostId}\n${c.assistantId}`;
    if (seen.has(key)) return null;
    seen.add(key);
    chosen.push({ hostId: c.hostId, assistantId: c.assistantId });
  }
  return { assistants: o.assistants as BrowserIdentityAccess["assistants"], chosen, directors: o.directors, confirmSends: o.confirmSends };
}
const isHostIdValue = (v: unknown): v is string => typeof v === "string" && /^(?:local|(?:ssh|dev)-[a-zA-Z0-9][a-zA-Z0-9_-]{0,127})$/.test(v);

/** An agent's own persistent identity, as Settings lists it (one-time identities are never listed). */
export interface BrowserAgentIdentityView {
  key: string;
  hostId: string;
  sessionId: string;
  agentName: string;
  createdAt: number;
  lastUsedAt: number;
  /** Its open tabs (agent and owner-driven). */
  openTabs: number;
}

/** Tab-tint presets (light + dark pairs live in the renderer theme, readable on both). No red (danger / close confirm), no
 *  emerald (busy dot). The first six are cutex r297's sync colours; the rest arrived with owner 2026-12-02 「颜色候选太少」. */
export const BROWSER_IDENTITY_COLORS = [
  "teal", "violet", "orange", "indigo", "pink", "slate",
  "cyan", "sky", "blue", "fuchsia", "amber", "yellow", "lime", "stone",
] as const;
export type BrowserIdentityPreset = typeof BROWSER_IDENTITY_COLORS[number];
/** A preset, or the owner's own colour as lowercase `#rrggbb` (the renderer keeps it readable in both themes). */
export type BrowserIdentityColor = BrowserIdentityPreset | `#${string}`;
export const BROWSER_IDENTITY_CUSTOM_COLOR = /^#[0-9a-f]{6}$/;
export const isBrowserIdentityPreset = (v: unknown): v is BrowserIdentityPreset => typeof v === "string" && (BROWSER_IDENTITY_COLORS as readonly string[]).includes(v);
export const isBrowserIdentityColor = (v: unknown): v is BrowserIdentityColor => isBrowserIdentityPreset(v) || (typeof v === "string" && BROWSER_IDENTITY_CUSTOM_COLOR.test(v));
export const BROWSER_IDENTITY_NAME_MAX = 40;

/** cutex r297 `browser-identity-sync-v1` takes only these six; a host with BROWSER_IDENTITY_LOOK_FEATURE takes every colour. */
export const BROWSER_IDENTITY_SYNC_COLORS = ["teal", "violet", "orange", "indigo", "pink", "slate"] as const;
export type BrowserIdentitySyncColor = typeof BROWSER_IDENTITY_SYNC_COLORS[number];
export const BROWSER_IDENTITY_LOOK_FEATURE = "browser-identity-look-v1";
/** Light-theme sRGB of the presets (styles.css), for the nearest sync colour of a custom one. */
export const BROWSER_IDENTITY_PRESET_RGB: Readonly<Record<BrowserIdentityPreset, string>> = {
  teal: "#0d9488", violet: "#7c3aed", orange: "#c2410c", indigo: "#4f46e5", pink: "#db2777", slate: "#475569",
  cyan: "#0e7490", sky: "#0369a1", blue: "#2563eb", fuchsia: "#a21caf", amber: "#b45309", yellow: "#a16207", lime: "#4d7c0f", stone: "#78716c",
};
const NEAREST_PRESET: Readonly<Record<BrowserIdentityPreset, BrowserIdentitySyncColor>> = {
  teal: "teal", violet: "violet", orange: "orange", indigo: "indigo", pink: "pink", slate: "slate",
  cyan: "teal", sky: "indigo", blue: "indigo", fuchsia: "pink", amber: "orange", yellow: "orange", lime: "teal", stone: "slate",
};
/** OKLab of an `#rrggbb` (distance there follows what the eye sees). */
function oklab(hex: string): [number, number, number] {
  const lin = (i: number) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [lin(1), lin(3), lin(5)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
/** The colour an older host keeps: a preset's fixed match; a custom colour's nearest hue among the six (greys → slate). */
export function browserIdentitySyncColor(color: BrowserIdentityColor): BrowserIdentitySyncColor {
  if (isBrowserIdentityPreset(color)) return NEAREST_PRESET[color];
  const [, a, b] = oklab(color);
  if (Math.hypot(a, b) < 0.03) return "slate";
  let best: BrowserIdentitySyncColor = "slate", bestD = Infinity;
  for (const name of BROWSER_IDENTITY_SYNC_COLORS) {
    if (name === "slate") continue;
    const [, pa, pb] = oklab(BROWSER_IDENTITY_PRESET_RGB[name]);
    const d = Math.hypot(a - pa, b - pb);
    if (d < bestD) { bestD = d; best = name; }
  }
  return best;
}

/**
 * The icons of the first version (owner 2026-12-02) that the folders' set names otherwise (`home`, `building2`,
 * `gamepad2`) or lacks (`user`): still valid, so an identity that has one keeps it, and the default icon.
 */
export const BROWSER_IDENTITY_LEGACY_ICONS = ["user", "house", "building", "gamepad-2"] as const;
/**
 * The mark of an identity (owner 2026-12-02): its initial (default), an icon, or the owner's picture. Icons: the sidebar
 * folders' set (owner 2026-12-03, one icon set; shared/markIcons) plus the first version's own names. They travel as
 * `look` with `browser-identity-look-v1` (the daemon checks only the format); an older desktop shows the initial for one it
 * does not know.
 */
export const BROWSER_IDENTITY_ICONS = [...MARK_ICON_IDS, ...BROWSER_IDENTITY_LEGACY_ICONS] as const;
export type BrowserIdentityIcon = typeof BROWSER_IDENTITY_ICONS[number];
export const isBrowserIdentityIcon = (v: unknown): v is BrowserIdentityIcon => typeof v === "string" && (BROWSER_IDENTITY_ICONS as readonly string[]).includes(v);
/** Main's square picture of an identity: decoded, centre-cropped and re-encoded as a PNG of this edge. */
export const BROWSER_IDENTITY_IMAGE_PX = 64;
/** The largest stored picture (bytes); the view hands it over as a data URL. */
export const BROWSER_IDENTITY_IMAGE_MAX_BYTES = 48 * 1024;
/** The largest file the owner may pick (main reads at most this much before decoding). */
export const BROWSER_IDENTITY_IMAGE_FILE_MAX_BYTES = 50 * 1024 * 1024;
/** As the view shows it: the picture comes as a small `data:image/png` URL (the renderer never reads a file). */
export type BrowserIdentityLook = { kind: "initial" } | { kind: "icon"; icon: BrowserIdentityIcon } | { kind: "image"; src: string };
/** As a create / update sets it: a picture by the token of a `pickImage` answer (main holds the bytes until then). */
export type BrowserIdentityLookChange = { kind: "initial" } | { kind: "icon"; icon: BrowserIdentityIcon } | { kind: "image"; token: string };
export const BROWSER_IDENTITY_IMAGE_TOKEN = /^[a-f0-9]{32}$/;
export function parseBrowserIdentityLookChange(v: unknown): BrowserIdentityLookChange | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>, names = Object.keys(o);
  if (o.kind === "initial" && names.length === 1) return { kind: "initial" };
  if (o.kind === "icon" && names.length === 2 && isBrowserIdentityIcon(o.icon)) return { kind: "icon", icon: o.icon };
  if (o.kind === "image" && names.length === 2 && typeof o.token === "string" && BROWSER_IDENTITY_IMAGE_TOKEN.test(o.token)) return { kind: "image", token: o.token };
  return null;
}
/** A picked picture waiting for 保存 (`pickImage`): its token and a preview. */
export interface BrowserIdentityPickedImage { token: string; src: string }

export interface BrowserIdentityView {
  id: string;
  name: string;
  /** null: the default identity until the owner gives it a colour, drawn untinted (exactly today's look). */
  color: BrowserIdentityColor | null;
  /** One character shown in the switcher / settings (the owner may change it; default: the name's first character). */
  initial: string;
  /** Its mark: absent = the initial. */
  look?: BrowserIdentityLook;
  isDefault: boolean;
  createdAt: number;
  updatedAt: number;
  /** Bumps on every change (sync, revision-guarded edits). */
  revision: number;
  /** Hosts whose partition of this identity holds data (as far as main knows). */
  hosts: string[];
  /** Open owner tabs of this identity, all windows and hosts. */
  openTabs: number;
  /** Who besides the owner may use it (r308). */
  access: BrowserIdentityAccess;
  /** 「智能体共用（旧）」 (`LEGACY_AGENT_IDENTITY_ID`). */
  legacy?: true;
}

export interface BrowserIdentityState {
  identities: BrowserIdentityView[];
  /** The identity new owner tabs use (the switcher's choice). */
  current: string;
}

export interface BrowserIdentityStorage {
  hostId: string;
  /** Partition directory minus cache; null: not measurable. A removed host: the whole directory (cache included). */
  siteDataBytes: number | null;
  /** null: not measurable (always for a removed host: its session is never opened again). */
  cacheBytes: number | null;
  /** The host is no longer configured (removed before this computer tracked removals): a leftover partition that only
   *  `clearLeftover` removes. Absent = a configured host. */
  removedHost?: boolean;
}

// ---- 跨主机同步 (cutex r297 `browser-identity-sync-v1`; owner 2026-11-26) ----
// Only an identity's existence, name and colour travel between hosts; passwords, cookies, site data and history never do.

/** One host's sync, as Settings shows it. `unsupported` (its cutex lacks the feature) and `notOwner` (this connection
 *  is not the host owner's full Management access) have no switch; `waiting`: this desktop's 身份密钥 is not yet
 *  confirmed on that host; `alone`: no other host takes part. */
export type BrowserIdentitySyncHostState = "synced" | "syncing" | "limit" | "off" | "error" | "waiting" | "alone" | "unsupported" | "notOwner";
export interface BrowserIdentitySyncHost {
  hostId: string;
  state: BrowserIdentitySyncHostState;
  /** The latest time another host confirmed this host's directory (ISO); null: never. */
  lastSyncAt: string | null;
}
/** Another host deleted an identity this computer still holds logins / site data / saved passwords / history for. Its tabs
 *  cannot open; the data stays until the owner chooses 清除 (main checks the owner's gesture and the item together). */
export interface BrowserIdentityCleanup {
  identityId: string;
  name: string;
  color: BrowserIdentityColor | null;
  deletionRevision: number;
  hosts: string[];
}
export interface BrowserIdentitySyncState {
  hosts: BrowserIdentitySyncHost[];
  cleanups: BrowserIdentityCleanup[];
}

export type BrowserClearDataType = "siteData" | "cache" | "history";
/** Only history honours a range (Electron's session.clearData has none). */
export const BROWSER_HISTORY_RANGES = ["hour", "day", "week", "month", "all"] as const;
export type BrowserHistoryRange = typeof BROWSER_HISTORY_RANGES[number];

export interface BrowserClearDataRequest {
  identityId: string;
  /** One host, or every host this identity has data on. */
  hostId: string | "all";
  types: BrowserClearDataType[];
  /** Exact origins (https://example.com); absent = every site. */
  origins?: string[];
  /** History only; absent = all. */
  historyRange?: BrowserHistoryRange;
}

export type BrowserHistoryTransition = "typed" | "link" | "reload" | "backForward" | "other";
export interface BrowserHistoryEntry {
  id: string;
  identityId: string;
  hostId: string;
  url: string;
  title: string;
  /** Epoch milliseconds. */
  visitedAt: number;
  transition: BrowserHistoryTransition;
}
export interface BrowserHistoryQuery {
  identityId: string;
  hostId: string;
  /** Matches title or URL (case-insensitive substring). */
  text?: string;
  /** Cursor: entries strictly older than this visitedAt. */
  before?: number;
  /** 1..200, default 100. */
  limit?: number;
}
export interface BrowserHistoryPage {
  entries: BrowserHistoryEntry[];
  nextBefore: number | null;
}
export interface BrowserTopSite {
  url: string;
  title: string;
  visits: number;
}
export type BrowserHistoryDelete =
  | { identityId: string; hostId: string; ids: string[] }
  | { identityId: string; hostId: string; origin: string };

export const BROWSER_HISTORY_RETENTIONS = ["30d", "90d", "1y", "off"] as const;
export type BrowserHistoryRetention = typeof BROWSER_HISTORY_RETENTIONS[number];

export const BROWSER_SEARCH_ENGINES = ["google", "bing", "duckduckgo", "baidu"] as const;
export type BrowserSearchEngine = typeof BROWSER_SEARCH_ENGINES[number];
/** `%s` = the encoded query. */
export const BROWSER_SEARCH_URLS: Record<BrowserSearchEngine, string> = {
  google: "https://www.google.com/search?q=%s",
  bing: "https://www.bing.com/search?q=%s",
  duckduckgo: "https://duckduckgo.com/?q=%s",
  baidu: "https://www.baidu.com/s?wd=%s",
};
export const browserSearchUrl = (engine: BrowserSearchEngine, query: string): string => BROWSER_SEARCH_URLS[engine].replace("%s", encodeURIComponent(query));

/** Global (all identities) preferences of this desktop. */
export interface BrowserIdentityPrefs {
  searchEngine: BrowserSearchEngine;
  historyRetention: BrowserHistoryRetention;
  /** 「登录时询问是否保存密码」 */
  offerSavePasswords: boolean;
  /** 「点到登录框时提示已保存的登录」 */
  offerFillPasswords: boolean;
  /** 「验证后 5 分钟内不再问」: Windows Hello grace in main memory only (default off: Hello before every fill / show / copy). */
  passwordHelloGrace: boolean;
}
export const DEFAULT_BROWSER_IDENTITY_PREFS: BrowserIdentityPrefs = { searchEngine: "google", historyRetention: "90d", offerSavePasswords: true, offerFillPasswords: true, passwordHelloGrace: false };

/**
 * The secure store's state. Entries are encrypted with a key only Windows Hello unlocks: after a Hello reset, on a new
 * PC or without Hello they cannot be read (only deleted and saved again) — the UI says so plainly.
 */
export interface BrowserPasswordStoreStatus {
  available: boolean;
  indexRecovered?: boolean;
  reason?: "noHello" | "noKeyring" | "unsupported";
  keyLost: boolean;
  /** Entries that can no longer be decrypted. */
  unreadable: number;
  graceMinutes: 0 | 5;
}

/** A saved login as the renderer sees it: never the password. */
export interface BrowserSavedLoginView {
  id: string;
  identityId: string;
  origin: string;
  username: string;
  createdAt: number;
  updatedAt: number;
}

/** Main asks the owner whether to save (or update) what they just submitted. Password stays in main. */
export interface BrowserPasswordPromptView {
  promptId: string;
  hostId: string;
  tabKey: string;
  identityId: string;
  origin: string;
  username: string;
  kind: "save" | "update";
}
export type BrowserPasswordPromptChoice = "save" | "notNow" | "never";

/** Owner's native click into a login field: the logins main can fill (usernames only), drawn by the app at `field`. */
export interface BrowserFillOfferView {
  offerId: string;
  hostId: string;
  tabKey: string;
  identityId: string;
  origin: string;
  /** CSS pixels relative to the guest's viewport. */
  field: { x: number; y: number; width: number; height: number };
  logins: { id: string; username: string }[];
  /** The tab is granted to an agent: no fill (it could read the page); the UI offers 收回并填写. */
  grantedTo?: { agentName: string };
}

export type BrowserIdentityEvent =
  | { kind: "identities"; state: BrowserIdentityState }
  | { kind: "egress"; state: BrowserIdentityEgressState }
  /** r308: an agent's own identity was created, renamed or cleared (re-read agentIdentities). */
  | { kind: "agentIdentities" }
  | { kind: "history"; identityId: string; hostId: string }
  | { kind: "passwords"; identityId: string }
  | { kind: "passwordPrompt"; prompt: BrowserPasswordPromptView }
  | { kind: "passwordPromptClosed"; promptId: string }
  | { kind: "fillOffer"; offer: BrowserFillOfferView }
  | { kind: "fillOfferClosed"; offerId: string }
  | { kind: "sync"; state: BrowserIdentitySyncState };

export type BrowserIdentityRequest =
  | BrowserIdentityEgressRequest
  | { op: "state" }
  | { op: "create"; name: string; color: BrowserIdentityColor; initial?: string; look?: BrowserIdentityLookChange }
  | { op: "update"; id: string; expectedRevision: number; name?: string; color?: BrowserIdentityColor; initial?: string; look?: BrowserIdentityLookChange }
  /** The owner picks a picture in main's native file dialog; main decodes and squares it. null: cancelled. */
  | { op: "pickImage" }
  | { op: "setCurrent"; id: string }
  | { op: "signOut"; id: string }
  /** 退出登录 on one configured host only (its tabs of this identity close; the other hosts keep their logins). */
  | { op: "signOutHost"; id: string; hostId: string }
  /** 清除 a leftover partition of a host that is no longer configured. */
  | { op: "clearLeftover"; id: string; hostId: string }
  | { op: "remove"; id: string }
  | { op: "storage"; id: string }
  | { op: "signedInSites"; id: string; hostId: string }
  | { op: "clearData"; request: BrowserClearDataRequest }
  | { op: "prefs"; patch?: Partial<BrowserIdentityPrefs> }
  | { op: "history"; query: BrowserHistoryQuery }
  | { op: "topSites"; identityId: string; hostId: string; limit?: number }
  | { op: "historyDelete"; target: BrowserHistoryDelete }
  | { op: "passwords"; identityId: string }
  | { op: "passwordUpdate"; id: string; username: string }
  | { op: "passwordRemove"; id: string }
  /** Main shows the value in its own native dialog after Windows Hello; nothing returns to the renderer. */
  | { op: "passwordReveal"; id: string }
  | { op: "passwordStatus" }
  /** Main writes the clipboard itself and clears it after 30 s (the secret never reaches the renderer). */
  | { op: "passwordCopy"; id: string }
  | { op: "neverSave"; identityId: string; remove?: string }
  | { op: "promptAnswer"; promptId: string; choice: BrowserPasswordPromptChoice }
  /** The owner's click on one login of an offer (main re-checks owner input, origin, grant). */
  | { op: "fill"; offerId: string; loginId: string }
  | { op: "dismissOffer"; offerId: string }
  | { op: "syncState" }
  | { op: "setHostSync"; hostId: string; enabled: boolean }
  | { op: "confirmCleanup"; identityId: string; deletionRevision: number }
  | { op: "setAccess"; id: string; expectedRevision: number; access: BrowserIdentityAccess }
  | { op: "agentIdentities" }
  | { op: "clearAgentIdentity"; key: string };

/** An edit of name, colour, initial and look (absent: unchanged). */
export interface BrowserIdentityChange { name?: string; color?: BrowserIdentityColor; initial?: string; look?: BrowserIdentityLookChange }

/** window.cutex.browser.identities (optional: older preloads / test mocks lack it). */
export interface BrowserIdentityBridge {
  egress?: BrowserIdentityEgressBridge;
  state(): Promise<BrowserIdentityState>;
  create(name: string, color: BrowserIdentityColor, initial?: string, look?: BrowserIdentityLookChange): Promise<BrowserIdentityView>;
  update(id: string, expectedRevision: number, change: BrowserIdentityChange): Promise<BrowserIdentityView>;
  /** Main's native picker: a squared picture held for the next create / update (null: cancelled). Older preloads lack it. */
  pickImage?(): Promise<BrowserIdentityPickedImage | null>;
  setCurrent(id: string): Promise<BrowserIdentityState>;
  /** Closes its tabs and clears every host partition of it; the identity stays. */
  signOut(id: string): Promise<void>;
  /** The same on one configured host (main: `stale_connection` for a host that is not configured). */
  signOutHost(id: string, hostId: string): Promise<void>;
  /** Removes the partition of a host that is no longer configured (`storage` marks it `removedHost`). */
  clearLeftover(id: string, hostId: string): Promise<void>;
  /** signOut + its history and passwords + the entry (not the default identity). */
  remove(id: string): Promise<void>;
  storage(id: string): Promise<BrowserIdentityStorage[]>;
  /** Cookie domains only (never values), at most 50. */
  signedInSites(id: string, hostId: string): Promise<string[]>;
  clearData(request: BrowserClearDataRequest): Promise<void>;
  prefs(patch?: Partial<BrowserIdentityPrefs>): Promise<BrowserIdentityPrefs>;
  history(query: BrowserHistoryQuery): Promise<BrowserHistoryPage>;
  topSites(identityId: string, hostId: string, limit?: number): Promise<BrowserTopSite[]>;
  historyDelete(target: BrowserHistoryDelete): Promise<void>;
  passwords(identityId: string): Promise<BrowserSavedLoginView[]>;
  passwordUpdate(id: string, username: string): Promise<void>;
  passwordRemove(id: string): Promise<void>;
  /** Main's native dialog after Windows Hello; the password never reaches the renderer. */
  passwordReveal(id: string): Promise<void>;
  passwordStatus(): Promise<BrowserPasswordStoreStatus>;
  passwordCopy(id: string): Promise<void>;
  neverSave(identityId: string, remove?: string): Promise<string[]>;
  promptAnswer(promptId: string, choice: BrowserPasswordPromptChoice): Promise<void>;
  fill(offerId: string, loginId: string): Promise<void>;
  dismissOffer(offerId: string): Promise<void>;
  /** 跨主机同步: each host's state and the pending local cleanups (main without sync: unsupported_operation). */
  syncState(): Promise<BrowserIdentitySyncState>;
  setHostSync(hostId: string, enabled: boolean): Promise<BrowserIdentitySyncState>;
  /** 清除 of a remote deletion's local data; needs the owner's gesture in the app window. */
  confirmCleanup(identityId: string, deletionRevision: number): Promise<BrowserIdentitySyncState>;
  /** Who besides the owner may use an owner identity (or 「智能体共用（旧）」); revision-guarded like `update`. */
  setAccess(id: string, expectedRevision: number, access: BrowserIdentityAccess): Promise<BrowserIdentityView>;
  /** Agents' own persistent identities on every host. */
  agentIdentities(): Promise<BrowserAgentIdentityView[]>;
  /** Closes its tabs, clears its partition and forgets it. */
  clearAgentIdentity(key: string): Promise<void>;
  subscribe(listener: (event: BrowserIdentityEvent) => void): () => void;
}

// ---- validation (main parses every request; the renderer may use the same checks) ----

const ORIGIN = /^https?:\/\/[^\s/?#]{1,253}$/;
export const isBrowserOrigin = (v: unknown): v is string => typeof v === "string" && v.length <= 300 && ORIGIN.test(v);
const HOST_ID = /^(?:local|(?:ssh|dev)-[a-zA-Z0-9][a-zA-Z0-9_-]{0,127})$/;
const isHostId = (v: unknown): v is string => typeof v === "string" && HOST_ID.test(v);
const isToken = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9._:-]{1,120}$/.test(v);
const isName = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= BROWSER_IDENTITY_NAME_MAX && !/[\x00-\x1f\x7f]/.test(v);
const isInitial = (v: unknown): v is string => typeof v === "string" && [...v].length === 1 && !/[\s\x00-\x1f\x7f]/.test(v);
const isLimit = (v: unknown, max: number) => v === undefined || (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= max);
const keys = (o: Record<string, unknown>, allowed: string[], required: string[] = []) =>
  Object.keys(o).every((k) => allowed.includes(k)) && required.every((k) => k in o);

function parseClear(v: unknown): BrowserClearDataRequest | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (!keys(o, ["identityId", "hostId", "types", "origins", "historyRange"], ["identityId", "hostId", "types"])) return null;
  if (!isBrowserIdentityId(o.identityId) || !(o.hostId === "all" || isHostId(o.hostId))) return null;
  const types = o.types;
  if (!Array.isArray(types) || !types.length || types.length > 3 || !types.every((t) => t === "siteData" || t === "cache" || t === "history") || new Set(types).size !== types.length) return null;
  if (o.origins !== undefined && (!Array.isArray(o.origins) || !o.origins.length || o.origins.length > 200 || !o.origins.every(isBrowserOrigin))) return null;
  if (o.historyRange !== undefined && !(BROWSER_HISTORY_RANGES as readonly unknown[]).includes(o.historyRange)) return null;
  return { identityId: o.identityId, hostId: o.hostId as string, types: types as BrowserClearDataType[], ...(o.origins ? { origins: o.origins as string[] } : {}), ...(o.historyRange ? { historyRange: o.historyRange as BrowserHistoryRange } : {}) };
}

function parsePrefs(v: unknown): Partial<BrowserIdentityPrefs> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (!keys(o, ["searchEngine", "historyRetention", "offerSavePasswords", "offerFillPasswords", "passwordHelloGrace"])) return null;
  if (o.passwordHelloGrace !== undefined && typeof o.passwordHelloGrace !== "boolean") return null;
  if (o.searchEngine !== undefined && !(BROWSER_SEARCH_ENGINES as readonly unknown[]).includes(o.searchEngine)) return null;
  if (o.historyRetention !== undefined && !(BROWSER_HISTORY_RETENTIONS as readonly unknown[]).includes(o.historyRetention)) return null;
  if (o.offerSavePasswords !== undefined && typeof o.offerSavePasswords !== "boolean") return null;
  if (o.offerFillPasswords !== undefined && typeof o.offerFillPasswords !== "boolean") return null;
  return o as Partial<BrowserIdentityPrefs>;
}

/** Strict parse of one renderer request (unknown keys, bad ids and oversize values are refused). */
export function parseBrowserIdentityRequest(raw: unknown): BrowserIdentityRequest {
  const bad = () => new Error("invalid_browser_request");
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw bad();
  const o = raw as Record<string, unknown>;
  const badEgress = () => new Error("invalid_request");
  switch (o.op) {
    case "egressState": case "egressResetStorage":
      if (!keys(o, ["op"])) throw badEgress();
      return { op: o.op };
    case "egressSaveExit":
      if (!keys(o, ["op", "id", "name", "endpoint"], ["name", "endpoint"])
        || (o.id !== undefined && !isBrowserEgressExitId(o.id))) throw badEgress();
      return { op: o.op, id: o.id, ...browserEgressExitFields(o.name, o.endpoint) };
    case "egressRemoveExit": case "egressImportCredentials": case "egressClearCredentials":
      if (!keys(o, ["op", "id"], ["id"]) || !isBrowserEgressExitId(o.id)) throw badEgress();
      return { op: o.op, id: o.id };
    case "egressSetExit":
      if (!keys(o, ["op", "identityId", "exitId"], ["identityId", "exitId"]) || !isBrowserIdentityId(o.identityId)
        || (o.exitId !== null && !isBrowserEgressExitId(o.exitId))) throw badEgress();
      return { op: o.op, identityId: o.identityId, exitId: o.exitId };
    case "egressRetry":
      if (!keys(o, ["op", "identityId"], ["identityId"]) || !isBrowserIdentityId(o.identityId)) throw badEgress();
      return { op: o.op, identityId: o.identityId };
    case "syncState":
      if (!keys(o, ["op"])) throw bad();
      return { op: "syncState" };
    case "setHostSync":
      if (!keys(o, ["op", "hostId", "enabled"], ["hostId", "enabled"]) || !isHostId(o.hostId) || typeof o.enabled !== "boolean") throw bad();
      return { op: "setHostSync", hostId: o.hostId, enabled: o.enabled };
    case "setAccess": {
      const access = parseBrowserIdentityAccess(o.access);
      if (!keys(o, ["op", "id", "expectedRevision", "access"], ["id", "expectedRevision", "access"]) || !isListedIdentityId(o.id)
        || !Number.isSafeInteger(o.expectedRevision) || (o.expectedRevision as number) < 0 || !access) throw bad();
      return { op: "setAccess", id: o.id, expectedRevision: o.expectedRevision as number, access };
    }
    case "agentIdentities":
      if (!keys(o, ["op"])) throw bad();
      return { op: "agentIdentities" };
    case "clearAgentIdentity":
      if (!keys(o, ["op", "key"], ["key"]) || !isAgentIdentityKey(o.key)) throw bad();
      return { op: "clearAgentIdentity", key: o.key };
    case "confirmCleanup":
      if (!keys(o, ["op", "identityId", "deletionRevision"], ["identityId", "deletionRevision"]) || !isBrowserIdentityId(o.identityId)
        || o.identityId === DEFAULT_BROWSER_IDENTITY_ID || !Number.isSafeInteger(o.deletionRevision) || (o.deletionRevision as number) < 0) throw bad();
      return { op: "confirmCleanup", identityId: o.identityId, deletionRevision: o.deletionRevision as number };
    case "state": case "passwordStatus": case "pickImage":
      if (!keys(o, ["op"])) throw bad();
      return { op: o.op };
    case "create":
      if (!keys(o, ["op", "name", "color", "initial", "look"], ["name", "color"]) || !isName(o.name) || !isBrowserIdentityColor(o.color) || (o.initial !== undefined && !isInitial(o.initial))) throw bad();
      const look = o.look === undefined ? undefined : parseBrowserIdentityLookChange(o.look);
      if (o.look !== undefined && !look) throw bad();
      return { op: "create", name: o.name.trim(), color: o.color, ...(o.initial !== undefined ? { initial: o.initial as string } : {}), ...(look ? { look } : {}) };
    case "update": {
      if (!keys(o, ["op", "id", "expectedRevision", "name", "color", "initial", "look"], ["id", "expectedRevision"]) || !isListedIdentityId(o.id) || !Number.isSafeInteger(o.expectedRevision) || (o.expectedRevision as number) < 0) throw bad();
      if ((o.name !== undefined && !isName(o.name)) || (o.color !== undefined && !isBrowserIdentityColor(o.color)) || (o.initial !== undefined && !isInitial(o.initial))) throw bad();
      if (o.name === undefined && o.color === undefined && o.initial === undefined && o.look === undefined) throw bad();
      const look = o.look === undefined ? undefined : parseBrowserIdentityLookChange(o.look);
      if (o.look !== undefined && !look) throw bad();
      return { op: "update", id: o.id, expectedRevision: o.expectedRevision as number, ...(o.name !== undefined ? { name: (o.name as string).trim() } : {}), ...(o.color !== undefined ? { color: o.color as BrowserIdentityColor } : {}), ...(o.initial !== undefined ? { initial: o.initial as string } : {}), ...(look ? { look } : {}) };
    }
    case "setCurrent":
      if (!keys(o, ["op", "id"], ["id"]) || !isBrowserIdentityId(o.id)) throw bad();
      return { op: o.op, id: o.id };
    case "signOut": case "remove": case "storage":
      if (!keys(o, ["op", "id"], ["id"]) || !isListedIdentityId(o.id)) throw bad();
      return { op: o.op, id: o.id };
    case "signedInSites":
      if (!keys(o, ["op", "id", "hostId"], ["id", "hostId"]) || !isLoginIdentityId(o.id) || !isHostId(o.hostId)) throw bad();
      return { op: o.op, id: o.id, hostId: o.hostId };
    case "signOutHost": case "clearLeftover":
      if (!keys(o, ["op", "id", "hostId"], ["id", "hostId"]) || !isListedIdentityId(o.id) || !isHostId(o.hostId)) throw bad();
      return { op: o.op, id: o.id, hostId: o.hostId };
    case "clearData": {
      const request = keys(o, ["op", "request"], ["request"]) ? parseClear(o.request) : null;
      if (!request) throw bad();
      return { op: "clearData", request };
    }
    case "prefs": {
      if (!keys(o, ["op", "patch"])) throw bad();
      if (o.patch === undefined) return { op: "prefs" };
      const patch = parsePrefs(o.patch);
      if (!patch) throw bad();
      return { op: "prefs", patch };
    }
    case "history": {
      const q = o.query as Record<string, unknown> | undefined;
      if (!keys(o, ["op", "query"], ["query"]) || !q || typeof q !== "object" || Array.isArray(q) || !keys(q, ["identityId", "hostId", "text", "before", "limit"], ["identityId", "hostId"])) throw bad();
      if (!isBrowserIdentityId(q.identityId) || !isHostId(q.hostId) || (q.text !== undefined && (typeof q.text !== "string" || q.text.length > 300)) || (q.before !== undefined && (!Number.isSafeInteger(q.before) || (q.before as number) < 0)) || !isLimit(q.limit, 200)) throw bad();
      return { op: "history", query: q as unknown as BrowserHistoryQuery };
    }
    case "topSites":
      if (!keys(o, ["op", "identityId", "hostId", "limit"], ["identityId", "hostId"]) || !isBrowserIdentityId(o.identityId) || !isHostId(o.hostId) || !isLimit(o.limit, 24)) throw bad();
      return { op: "topSites", identityId: o.identityId, hostId: o.hostId, ...(o.limit !== undefined ? { limit: o.limit as number } : {}) };
    case "historyDelete": {
      const t = o.target as Record<string, unknown> | undefined;
      if (!keys(o, ["op", "target"], ["target"]) || !t || typeof t !== "object" || Array.isArray(t) || !isBrowserIdentityId(t.identityId) || !isHostId(t.hostId)) throw bad();
      if (keys(t, ["identityId", "hostId", "ids"], ["ids"]) && Array.isArray(t.ids) && t.ids.length > 0 && t.ids.length <= 500 && t.ids.every(isToken))
        return { op: "historyDelete", target: { identityId: t.identityId, hostId: t.hostId, ids: t.ids as string[] } };
      if (keys(t, ["identityId", "hostId", "origin"], ["origin"]) && isBrowserOrigin(t.origin))
        return { op: "historyDelete", target: { identityId: t.identityId, hostId: t.hostId, origin: t.origin } };
      throw bad();
    }
    case "passwords":
      if (!keys(o, ["op", "identityId"], ["identityId"]) || !isBrowserIdentityId(o.identityId)) throw bad();
      return { op: "passwords", identityId: o.identityId };
    case "passwordUpdate":
      if (!keys(o, ["op", "id", "username"], ["id", "username"]) || !isToken(o.id) || typeof o.username !== "string" || o.username.length > 300 || /[\x00-\x1f\x7f]/.test(o.username)) throw bad();
      return { op: "passwordUpdate", id: o.id, username: o.username };
    case "passwordRemove": case "passwordReveal": case "passwordCopy":
      if (!keys(o, ["op", "id"], ["id"]) || !isToken(o.id)) throw bad();
      return { op: o.op, id: o.id };
    case "neverSave":
      if (!keys(o, ["op", "identityId", "remove"], ["identityId"]) || !isBrowserIdentityId(o.identityId) || (o.remove !== undefined && !isBrowserOrigin(o.remove))) throw bad();
      return { op: "neverSave", identityId: o.identityId, ...(o.remove !== undefined ? { remove: o.remove as string } : {}) };
    case "promptAnswer":
      if (!keys(o, ["op", "promptId", "choice"], ["promptId", "choice"]) || !isToken(o.promptId) || !(o.choice === "save" || o.choice === "notNow" || o.choice === "never")) throw bad();
      return { op: "promptAnswer", promptId: o.promptId, choice: o.choice };
    case "fill":
      if (!keys(o, ["op", "offerId", "loginId"], ["offerId", "loginId"]) || !isToken(o.offerId) || !isToken(o.loginId)) throw bad();
      return { op: "fill", offerId: o.offerId, loginId: o.loginId };
    case "dismissOffer":
      if (!keys(o, ["op", "offerId"], ["offerId"]) || !isToken(o.offerId)) throw bad();
      return { op: "dismissOffer", offerId: o.offerId };
    default:
      throw bad();
  }
}

/** The partition of an owner identity on a host (default: today's owner partition, unchanged). */
export function browserIdentityPartition(identityId: string, hostId: string): string {
  if (!isBrowserIdentityId(identityId) || !HOST_ID.test(hostId)) throw new Error("Invalid browser identity or host");
  return identityId === DEFAULT_BROWSER_IDENTITY_ID ? `persist:browser-${hostId}` : `persist:browser-id-${identityId}-${hostId}`;
}

/** The partition of an agent-class identity on a host: 「智能体共用（旧）」 (the old pool, unchanged), an agent's own, or a
 *  one-time identity (in memory: no `persist:`). */
export function browserAgentPartition(key: string, hostId: string): string {
  if (!HOST_ID.test(hostId)) throw new Error("Invalid browser identity or host");
  if (key === LEGACY_AGENT_IDENTITY_ID) return `persist:browser-agent-${hostId}`;
  if (AGENT_IDENTITY_KEY.test(key)) return `persist:browser-${key}-${hostId}`;
  if (ONCE_IDENTITY_KEY.test(key)) return `browser-${key}-${hostId}`;
  throw new Error("Invalid browser identity or host");
}

/** The agent-class identity of a partition string (shape only; main checks that it is live). */
export function parseBrowserAgentPartition(partition: string): { key: string; hostId: string } | undefined {
  const m = /^(?:persist:browser-(agent|ag-[a-f0-9]{32})|browser-(once-[a-f0-9]{32}))-(.+)$/.exec(partition);
  if (!m) return;
  const key = m[1] === "agent" ? LEGACY_AGENT_IDENTITY_ID : (m[1] ?? m[2])!;
  const hostId = m[3]!;
  if (HOST_ID.test(hostId) && browserAgentPartition(key, hostId) === partition) return { key, hostId };
}

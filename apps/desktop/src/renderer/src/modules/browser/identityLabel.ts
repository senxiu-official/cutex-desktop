// 浏览器身份与智能体 (r308): which identity a tab is in, as words, and which partitions main may reserve for it.
// Plain helpers (no components), so the component files keep Fast Refresh.
import type { BrowserTabIdentityView, BrowserTabView } from "../../../../shared/browser";
import type { MessageKey } from "../../i18n";
import { browserAgentPartition as sharedAgentPartition, browserIdentityPartition, DEFAULT_BROWSER_IDENTITY_ID, isBrowserIdentityId, LEGACY_AGENT_IDENTITY_ID } from "../../../../shared/browserIdentity";

/**
 * The names main gives the two built-in identities when it creates them (main/browser/identity/identities.ts, always
 * zh-CN). Unrenamed, they are shown in the UI language (audit 2026-12-01: an English UI showed 「智能体共用（旧）」);
 * a name the owner chose is shown as is. Stored names and ids never change.
 */
const BUILTIN_NAMES: Readonly<Record<string, { name: string; initial: string; key: MessageKey }>> = {
  [DEFAULT_BROWSER_IDENTITY_ID]: { name: "个人", initial: "个", key: "browser.identity.defaultName" },
  [LEGACY_AGENT_IDENTITY_ID]: { name: "智能体共用（旧）", initial: "旧", key: "browser.identity.legacyName" },
};
type Translate = (key: MessageKey) => string;

/** An identity's name to show: a built-in identity's unrenamed default in the UI language, else its own name. */
export function identityDisplayName(v: { id?: string; name: string }, t: Translate): string {
  const builtin = v.id ? BUILTIN_NAMES[v.id] : undefined;
  return builtin && v.name === builtin.name ? t(builtin.key) : v.name;
}

/** An identity's badge letter to show: a built-in's default initial follows its shown name. */
export function identityDisplayInitial(v: { id?: string; name: string; initial?: string }, t: Translate): string {
  const builtin = v.id ? BUILTIN_NAMES[v.id] : undefined;
  if (builtin && v.name === builtin.name && (!v.initial || v.initial === builtin.initial)) return [...t(builtin.key)][0] ?? "·";
  return v.initial || [...v.name][0] || "·";
}

/**
 * The login warning for an agent tab's identity (audit 2026-12-01: an agent's own identity got the old shared-pool
 * warning): an agent's own / one-time identity names the agent; the old shared identity and an owner identity name the
 * identity and who can use it; an older main that names no identity keeps the old shared-pool words.
 */
export function loginWarningText(identity: BrowserTabIdentityView | undefined, t: (key: MessageKey, vars?: Record<string, string>) => string): string {
  if (!identity) return t("browser.login.warning");
  if (identity.kind === "own" && identity.name) return t("browser.login.warningOwn", { name: identity.name });
  if (identity.kind === "once" && identity.name) return t("browser.login.warningOnce", { name: identity.name });
  if (identity.kind === "owner") {
    const name = identityDisplayName(identity, t);
    return identity.id === LEGACY_AGENT_IDENTITY_ID ? t("browser.login.warningLegacy", { identity: name }) : t("browser.login.warningOwner", { identity: name });
  }
  return t("browser.login.warning");
}

/** The identity part of 「小爱 · 工作邮箱」: an owner identity's name, or 自己的 / 一次性; null when main didn't say. */
export function tabIdentityName(view: BrowserTabView | undefined, ownerName: string | undefined, words: { own: string; once: string; t?: Translate }): string | null {
  const id = view?.identity;
  if (id) return id.kind === "own" ? words.own : id.kind === "once" ? words.once : (id.name && words.t ? identityDisplayName(id, words.t) : id.name) || ownerName || null;
  return view && view.pool !== "agent" ? ownerName ?? null : null;
}

/** An agent-class identity's partition (shared browserAgentPartition): the old shared pool, an agent's own
 *  `ag-<32 hex>` (persistent) or a one-time `once-<32 hex>` (in memory); null for anything else. */
export function browserAgentPartition(key: string, hostId: string): string | null {
  try { return sharedAgentPartition(key, hostId); } catch { return null; }
}

/**
 * Whether main's mount reservation names the partition this tab may live in: an owner tab its owner identity's; an
 * agent-pool tab (r308: the old shared pool 智能体共用（旧）, an agent's own or a one-time identity) the one its
 * `agentIdentity` names — an older main names none, which is the old shared pool.
 */
export function mountPartitionAllowed(mount: { pool?: "owner" | "agent"; browserIdentityId?: string; agentIdentity?: string; partition: string }, hostId: string, agentOpened: boolean): boolean {
  if (mount.pool === "agent" || agentOpened) return mount.partition === browserAgentPartition(mount.agentIdentity ?? LEGACY_AGENT_IDENTITY_ID, hostId);
  const owner = isBrowserIdentityId(mount.browserIdentityId) ? mount.browserIdentityId : DEFAULT_BROWSER_IDENTITY_ID;
  return mount.partition === browserIdentityPartition(owner, hostId);
}

/**
 * 「小爱 · 工作邮箱」 / 「小爱 · 自己的」 / 「小爱 · 一次性」: who drives the tab and in which identity; null when no agent
 * drives it (an owner tab) or main didn't say which identity. The agent is the lease's; an own / one-time tab is its agent's.
 */
export function tabAgentLabel(view: BrowserTabView | undefined, ownerName: string | undefined, words: { own: string; once: string; t?: Translate }): { agent: string; identity: string } | null {
  const identity = tabIdentityName(view, ownerName, words);
  const agent = view?.lease?.agentName ?? (view?.identity && view.identity.kind !== "owner" ? view.identity.name : null);
  return agent && identity ? { agent, identity } : null;
}

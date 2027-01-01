// 消息唤醒 of a personal assistant (owner 2026-12-16; cutex r337 personal_assistants/message_wake.rs, feature
// pa-message-wake-v1): a message the assistant may receive (a Director's contact, an @-granted member) wakes it by
// default, once per sender per 2 minutes until it reads or replies. The owner sets it per sender on 联络 (./ContactsCard):
// the global switch first, then the sender's own setting (the grant), then its local project's, then the default.
// From a42e18b2 each row says where its value comes from (`wakeSource`, `configuredWake[Source]`) and `wake: null`
// clears an own setting (改回继承). An earlier r337 host (b383ae25) sends the value only: the source is inferred (the
// project's rule when one exists and matches; the default when it matches; otherwise the row's own) and nothing can be
// cleared. Kept out of the component file (Fast Refresh).
import { PA_MESSAGE_WAKE_FEATURE, WAKE_MINUTES_MAX, type PaCommGrant, type PaCommPage, type PaWake, type PaWakeSource, type PaWakeView } from "../../../../shared/paContacts";
import type { MessageKey } from "../../i18n";
import type { PaHost } from "./paHooks";

export { PA_MESSAGE_WAKE_FEATURE };

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** The cutex default (message_wake.rs DEFAULT_WAKE), for a page that does not say. */
export const DEFAULT_WAKE: PaWake = { mode: "coalesce", minutes: 2 };

/** The host offers per-sender wake and this page carries it (an older host: neither). */
export const hasWake = (host: Pick<PaHost, "featureSet"> | null | undefined, page: PaCommPage | null | undefined): boolean =>
  !!host?.featureSet?.has(PA_MESSAGE_WAKE_FEATURE) && typeof page?.wakeOnMessage === "boolean";

export const sameWake = (a: PaWake | null | undefined, b: PaWake | null | undefined): boolean =>
  !!a && !!b && a.mode === b.mode && (a.mode !== "coalesce" || a.minutes === (b as { minutes: number }).minutes);

// ---------- the picker ----------

export const WAKE_MINUTE_CHOICES = [1, 2, 5, 10, 30, 60, 240, WAKE_MINUTES_MAX] as const;

export const wakeKey = (w: PaWake): string => (w.mode === "coalesce" ? `coalesce:${w.minutes}` : w.mode);
export function wakeOf(key: string): PaWake {
  if (key === "always" || key === "never") return { mode: key };
  return { mode: "coalesce", minutes: Number(key.slice("coalesce:".length)) };
}
/** The choices, the saved value always among them. */
export function wakeChoices(saved: PaWake): PaWake[] {
  const minutes: number[] = [...WAKE_MINUTE_CHOICES];
  if (saved.mode === "coalesce" && !minutes.includes(saved.minutes)) minutes.push(saved.minutes);
  return [{ mode: "always" }, ...minutes.sort((a, b) => a - b).map((m) => ({ mode: "coalesce" as const, minutes: m })), { mode: "never" }];
}

export function wakeText(t: T, w: PaWake): string {
  if (w.mode === "always") return t("personal-assistants.contacts.wake.always");
  if (w.mode === "never") return t("personal-assistants.contacts.wake.never");
  if (w.minutes % 60 === 0) return t("personal-assistants.contacts.wake.coalesceHours", { n: w.minutes / 60 });
  return t("personal-assistants.contacts.wake.coalesce", { n: w.minutes });
}

// ---------- where a row's preference comes from ----------

/** `code`: a source this desktop does not know, shown as the host gave it. */
export type WakeSource = { kind: "default" } | { kind: "project"; projectId: string } | { kind: "own" } | { kind: "code"; code: string };

/** One row's wake: the saved value (what the picker shows and edits), where it comes from, and whether the host said so. */
export interface RowWake {
  wake: PaWake;
  source: WakeSource;
  /** The host reported the source (r337 a42e18b2): 改回继承 can be offered; false: inferred (b383ae25). */
  reported: boolean;
}

/** A project rule's saved value (a42e18b2: `configuredWake`; `wake` is the effective one, never while switched off). */
const ruleWake = (p: PaWakeView): PaWake => p.configuredWake ?? p.wake;
const projectRule = (page: PaCommPage, projectId: string | null) => {
  const p = projectId ? page.projectWake?.find((x) => x.projectId === projectId) : undefined;
  return p ? ruleWake(p) : null;
};

/** The local project a Director grant's messages fall under (cutex: only a Director on the assistant's own host). */
export function localProjectOf(grant: PaCommGrant, selfInstance: string | null): string | null {
  const f = grant.from;
  return f.kind === "director" && !!selfInstance && f.instanceId === selfInstance ? f.projectId : null;
}

/** The inferred source of `wake` for a sender under `projectId` (a host without `wakeSource`). */
export function wakeSource(page: PaCommPage, wake: PaWake, projectId: string | null): WakeSource {
  const rule = projectRule(page, projectId);
  if (rule) return sameWake(rule, wake) ? { kind: "project", projectId: projectId! } : { kind: "own" };
  return sameWake(wake, page.defaultWake ?? DEFAULT_WAKE) ? { kind: "default" } : { kind: "own" };
}

/** A reported source as the page words it. */
export function sourceOf(code: PaWakeSource, projectId: string | null): WakeSource {
  if (code === "default") return { kind: "default" };
  if (code === "grant") return { kind: "own" };
  if (code === "project" && projectId) return { kind: "project", projectId };
  return { kind: "code", code };
}

/**
 * One row (an inbound grant, an @-granted member): the host's own fields when it sends them; while switched off its
 * `wakeSource` is `off` and the saved source tells where the value comes from. Else (b383ae25) inferred. null: no wake.
 */
export function rowWake(page: PaCommPage, row: Partial<PaWakeView>, projectId: string | null): RowWake | null {
  if (row.configuredWake && row.configuredWakeSource !== undefined) {
    const shown = row.wakeSource !== undefined && row.wakeSource !== "off" ? row.wakeSource : row.configuredWakeSource;
    return { wake: row.configuredWake, source: sourceOf(shown, projectId), reported: true };
  }
  return row.wake ? { wake: row.wake, source: wakeSource(page, row.wake, projectId), reported: false } : null;
}

/** 改回继承 applies: the row has its own setting and the host can clear it. */
export const canInherit = (w: RowWake | null): boolean => !!w?.reported && w.source.kind === "own";

// ---------- the rows ----------

export interface ProjectWakeRow {
  projectId: string;
  name: string;
  wake: PaWake;
  /** The project has its own rule (else it follows the default). */
  own: boolean;
  /** The host can clear the rule (`wake: null`, a42e18b2). */
  clearable: boolean;
}

/** Each local project a Director of which may message the assistant, and each project with a rule; by name. */
export function projectWakeRows(page: PaCommPage, host: Pick<PaHost, "instanceId" | "projects"> | null | undefined): ProjectWakeRow[] {
  const names = new Map<string, string>();
  for (const g of page.items) {
    if (g.direction !== "inbound" || g.from.kind !== "director" || g.state === "expired" || g.state === "disabled" || g.state === "revoked") continue;
    const id = localProjectOf(g, host?.instanceId ?? null);
    if (id && !names.has(id)) names.set(id, g.from.projectLabel || "");
  }
  for (const p of page.projectWake ?? []) if (!names.has(p.projectId)) names.set(p.projectId, "");
  const fallback = page.defaultWake ?? DEFAULT_WAKE;
  return [...names].map(([projectId, label]) => {
    const rule = page.projectWake?.find((p) => p.projectId === projectId);
    const known = host?.projects.find((p) => p.project_id === projectId)?.presentation.display_name;
    return { projectId, name: known || label || projectId, wake: rule ? ruleWake(rule) : fallback, own: !!rule, clearable: !!rule && rule.configuredWakeSource !== undefined };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export interface MemberWakeRow extends RowWake {
  grantId: string;
  name: string;
  /** The member's host as known here (a connected host's label), else the host name cutex gave. */
  hostLabel: string;
  /** The connected host that knows the member (null: none). */
  hostId: string | null;
  sessionId: string;
}

/** The @-granted members, named by whichever connected host knows the session. */
export function memberWakeRows(page: PaCommPage, hosts: readonly Pick<PaHost, "hostId" | "label" | "names">[]): MemberWakeRow[] {
  return (page.mentionWake ?? []).map((m) => {
    const h = hosts.find((x) => x.names.has(m.senderSessionId));
    return {
      grantId: m.grantId,
      name: h?.names.get(m.senderSessionId) || m.senderSessionId.slice(0, 12),
      hostLabel: h?.label ?? m.senderHostId,
      hostId: h?.hostId ?? null,
      sessionId: m.senderSessionId,
      ...rowWake(page, m, null)!,
    };
  });
}

/** One line for elsewhere (the rules popover's 个人助理 row): the switch and the default; null on an older host. */
export function paWakeSummary(t: T, page: PaCommPage | null | undefined): string | null {
  if (!page || typeof page.wakeOnMessage !== "boolean") return null;
  return page.wakeOnMessage
    ? t("personal-assistants.contacts.wake.summaryOn", { wake: wakeText(t, page.defaultWake ?? DEFAULT_WAKE) })
    : t("personal-assistants.contacts.wake.summaryOff");
}

// The owner's start / drainTimedOut / finished notices of a maintenance operation (cutex gives each a stable eventId for
// host, operation and stage; shown once per eventId here, across reconnects and restarts). They go through the app's one notification entry
// (lib/notifyEvents): the host's notification levels and this device's switches decide what happens, so no window or
// popup of its own (owner 2026-12-10). A click opens the card.
import type { HostMaintenance, MaintenanceNotice } from "../../../../shared/hostMaintenance";
import { translate, type MessageKey } from "../../i18n";
import { emitNotify } from "../../lib/notifyEvents";
import { knownOr } from "../../lib/unknownCode";
import { openMaintenance } from "./open";

const SEEN_KEY = "cutex.maintenanceNotices";
const SEEN_MAX = 64;

function seen(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** True the first time this notice (its eventId, per host) is seen on this device. */
export function firstNotice(hostId: string, eventId: string): boolean {
  const key = `${hostId}\n${eventId}`;
  const list = seen();
  if (list.includes(key)) return false;
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...list, key].slice(-SEEN_MAX)));
  } catch {
    // storage full / unavailable: still notify once in this session
  }
  return true;
}

const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(key, vars);

/** Title and body of a notice in the UI language. */
export function noticeText(n: MaintenanceNotice, snapshot: HostMaintenance | null): { title: string; body: string } {
  const op = snapshot?.operation?.operationId === n.operationId ? snapshot.operation : null;
  const to = op?.toVersion ?? "";
  if (n.stage === "started") return { title: t("host-maintenance.notice.started.title"), body: to ? t("host-maintenance.notice.started.body", { to }) : t("host-maintenance.notice.started.bodyNoVersion") };
  if (n.stage === "drainTimedOut") {
    const names = n.blocking.length ? n.blocking.slice(0, 3).join(t("host-maintenance.listSep")) + (n.blocking.length > 3 ? t("host-maintenance.more", { n: n.blocking.length - 3 }) : "") : "";
    return { title: t("host-maintenance.notice.timedOut.title"), body: names ? t("host-maintenance.notice.timedOut.body", { names }) : t("host-maintenance.notice.timedOut.bodyNoNames") };
  }
  if (n.stage === "finished") {
    const phase = n.phase ?? op?.phase ?? "";
    return { title: t("host-maintenance.notice.finished.title"), body: knownOr(t, "host-maintenance.notice.finished", phase, "host-maintenance.notice.finished.other") };
  }
  return { title: t("host-maintenance.notice.other.title"), body: t("host-maintenance.code", { code: n.stage }) };
}

export function showNotice(hostId: string, n: MaintenanceNotice, snapshot: HostMaintenance | null): void {
  if (!firstNotice(hostId, n.eventId)) return;
  const { title, body } = noticeText(n, snapshot);
  emitNotify({
    key: `maintenance:${hostId}:${n.eventId}`,
    hostId,
    events: [`host.maintenance.${n.stage}`, "host.maintenance"],
    fallback: ["desktop"],
    agentId: null,
    agentName: null,
    title,
    body,
    looking: false,
    onClick: () => openMaintenance(hostId),
  });
}

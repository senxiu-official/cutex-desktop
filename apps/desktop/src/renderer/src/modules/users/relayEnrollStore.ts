// 中继开通 in the renderer (owner 2026-12-02, report af-6ee8e963): per host, the pending relay enrollments and the
// issued relay certificates, read through main (cutex-client relayEnrollments.ts; display fields only). The 设备
// card reads every 5 s while it is on screen; module activation watches every connected owner-local host with
// `relay-enrollment-admin-v1` every 30 s (and on `cutex/summary/relayEnrollmentsChanged` if it reaches the host
// feed), announces a new request in a desktop notification that opens the card, and puts the 设置 dot up while
// one waits. Older hosts (no capability) are probed only when the card shows, and the part hides when the host
// has no route or refuses this connection.
import { useCallback, useEffect } from "react";
import { create } from "zustand";
import { RELAY_ENROLLMENT_ADMIN_FEATURE, RELAY_ENROLLMENTS_EVENT, relayCheckCode } from "@cutex-desktop/cutex-client";
import type { RelayApproveResult, RelayApproveTexts, RelayCertificateView, RelayEnrollmentView, RelayRevokeResult, RelayRevokeTexts } from "../../../../shared/ipc";
import { ownerLocalActionsAllowed, type UsersRefusal } from "../../../../shared/users";
import { apiFor, bridge } from "../../bridge";
import { translate } from "../../i18n";
import { hostAccessNow } from "../../lib/hostAccess";
import { onHostReset } from "../../lib/hostSwitch";
import { scopedHostData } from "../../lib/hostScope";
import { rememberClick } from "../../lib/notifyEvents";
import { setSettingsAttention } from "../../lib/settingsAttention";
import { setSettingsHost } from "../../lib/settingsHost";
import { useApp } from "../../store";
import type { ModuleContext } from "../slots";

export { RELAY_ENROLLMENT_ADMIN_FEATURE, relayCheckCode };

export const RELAY_ENROLL_VISIBLE_POLL_MS = 5_000;
export const RELAY_ENROLL_BACKGROUND_POLL_MS = 30_000;
/** The 设备 card's part (Settings → 访问管理); the notification scrolls to it. */
export const RELAY_ENROLL_ANCHOR = "relay-enrollments";

export interface RelayEnrollEntry {
  /** Pending rows only (an issued one is done). */
  enrollments: RelayEnrollmentView[];
  certificates: RelayCertificateView[] | null;
  /** The host answered the list (true) / has no route or refuses this connection (false); null: not read. */
  supported: boolean | null;
  error: UsersRefusal | null;
  certError: UsersRefusal | null;
}
const EMPTY: RelayEnrollEntry = Object.freeze({ enrollments: [], certificates: null, supported: null, error: null, certError: null }) as RelayEnrollEntry;

const useEntries = create<{ byHost: Record<string, RelayEnrollEntry> }>(() => ({ byHost: {} }));
const patch = (hostId: string, next: Partial<RelayEnrollEntry>) =>
  useEntries.setState((s) => ({ byHost: { ...s.byHost, [hostId]: { ...(s.byHost[hostId] ?? EMPTY), ...next } } }));

/** A refusal that means "not here for this connection": no route (older cutex) or not owner-local / full. */
const HIDING = new Set(["not_found", "route_not_found", "unknown_route", "http_404", "method_not_allowed", "owner_local_only", "device_scope_denied", "owner_required", "forbidden"]);
export const hidesRelayEnroll = (code: string) => HIDING.has(code) || code.startsWith("http_404");

const refusalOf = (e: unknown): UsersRefusal => ({ code: (e as { code?: unknown })?.code && typeof (e as { code: unknown }).code === "string" ? (e as { code: string }).code : "unreachable", message: e instanceof Error ? e.message : String(e) });

/** Who to tell: ids already announced per host (a request is announced once). */
const announced = new Map<string, Set<string>>();
let notifying = false;
const noteKey = (hostId: string, enrollmentId: string) => `relay-enroll:${hostId}:${enrollmentId}`;

function hostLabel(hostId: string): string {
  return useApp.getState().hosts?.hosts.find((h) => h.id === hostId)?.label ?? hostId;
}

/** Open the 设备 card of that host at the 中继开通 part. */
export function openRelayEnrollments(hostId: string): void {
  setSettingsHost(hostId);
  useApp.getState().openSettings("access", { anchor: RELAY_ENROLL_ANCHOR });
}

function announce(hostId: string, rows: RelayEnrollmentView[]): void {
  const seen = announced.get(hostId) ?? new Set<string>();
  announced.set(hostId, seen);
  const ids = new Set(rows.map((r) => r.enrollmentId));
  const gone = [...seen].filter((id) => !ids.has(id));
  for (const id of gone) seen.delete(id);
  if (gone.length) void bridge.shell?.retractAlerts?.({ keys: gone.map((id) => noteKey(hostId, id)) }).catch(() => {});
  for (const row of rows) {
    if (seen.has(row.enrollmentId)) continue;
    seen.add(row.enrollmentId);
    if (!notifying || !bridge.shell?.notify) continue;
    const key = noteKey(hostId, row.enrollmentId);
    rememberClick(key, () => openRelayEnrollments(hostId));
    const device = row.deviceName || row.deviceLabel || row.deviceId;
    void bridge.shell.notify({ key, title: translate("users.relayEnroll.notifyTitle", { host: hostLabel(hostId) }), body: translate("users.relayEnroll.notifyBody", { device, code: relayCheckCode(row.csrSha256) }) }).catch(() => {});
  }
}

function syncDot(): void {
  const any = Object.values(useEntries.getState().byHost).some((e) => e.enrollments.length > 0);
  setSettingsAttention("users-relay-enroll", any ? "users.relayEnroll.navAttention" : null);
}

const inflight = new Map<string, Promise<void>>();
let generation = 0;

/** Read one host's pending list; `known`: the host advertises the capability (a refusal then shows, else hides). */
export function loadRelayEnrollments(hostId: string, known: boolean): Promise<void> {
  const running = inflight.get(hostId);
  if (running) return running;
  const gen = generation;
  const run = (async () => {
    try {
      const r = await apiFor(hostId).relayEnrollments();
      if (gen !== generation) return;
      if (r.ok) {
        const pending = r.value.filter((e) => e.status === "pending");
        patch(hostId, { enrollments: pending, supported: true, error: null });
        announce(hostId, pending);
      } else if (hidesRelayEnroll(r.error.code)) patch(hostId, { supported: false, enrollments: [], error: null });
      else patch(hostId, { error: r.error, ...(known ? { supported: true } : {}) });
    } catch (e) {
      if (gen !== generation) return;
      const error = refusalOf(e);
      // No route on an older cutex rejects (http_404): hide. A lost connection keeps what was shown.
      if (!known && hidesRelayEnroll(error.code)) patch(hostId, { supported: false, enrollments: [] });
      else patch(hostId, { error });
    } finally {
      inflight.delete(hostId);
      syncDot();
    }
  })();
  inflight.set(hostId, run);
  return run;
}

export async function loadRelayCertificates(hostId: string): Promise<void> {
  try {
    const r = await apiFor(hostId).relayCertificates();
    patch(hostId, r.ok ? { certificates: r.value, certError: null } : { certError: r.error });
  } catch (e) {
    patch(hostId, { certError: refusalOf(e) });
  }
}

export interface RelayEnrollState extends RelayEnrollEntry {
  reload(): Promise<void>;
  approve(row: RelayEnrollmentView, texts: RelayApproveTexts): Promise<RelayApproveResult>;
  revoke(certificateId: string, texts: RelayRevokeTexts): Promise<RelayRevokeResult>;
}

/** The 设备 card's part: `active` false (this connection may not) reads nothing; on screen it reads every 5 s. */
export function useRelayEnrollments(hostId: string, active: boolean, known: boolean): RelayEnrollState {
  const entry = useEntries((s) => s.byHost[hostId]) ?? EMPTY;
  const reload = useCallback(async () => {
    if (!active) return;
    await loadRelayEnrollments(hostId, known);
    await loadRelayCertificates(hostId);
  }, [hostId, active, known]);
  useEffect(() => {
    if (!active) return;
    void reload();
    let ticks = 0;
    const timer = setInterval(() => {
      void loadRelayEnrollments(hostId, known);
      // Certificates change only by an action here or the CLI: every 30 s is plenty.
      if (++ticks % 6 === 0) void loadRelayCertificates(hostId);
    }, RELAY_ENROLL_VISIBLE_POLL_MS);
    return () => clearInterval(timer);
  }, [hostId, active, known, reload]);
  const approve = useCallback(
    async (row: RelayEnrollmentView, texts: RelayApproveTexts): Promise<RelayApproveResult> => {
      const r = await apiFor(hostId).approveRelayEnrollment({ enrollmentId: row.enrollmentId, csrSha256: row.csrSha256, keySha256: row.keySha256 }, texts);
      void reload();
      return r;
    },
    [hostId, reload],
  );
  const revoke = useCallback(
    async (certificateId: string, texts: RelayRevokeTexts): Promise<RelayRevokeResult> => {
      const r = await apiFor(hostId).revokeRelayCertificate(certificateId, texts);
      void loadRelayCertificates(hostId);
      return r;
    },
    [hostId],
  );
  return { ...entry, reload, approve, revoke };
}

/** Hosts to watch in the background: connected, with the capability, and this connection is owner-local full. */
function watchedHosts(): string[] {
  const st = useApp.getState();
  return scopedHostData(st)
    .filter((d) => d.daemon.kind === "connected" && d.features.has(RELAY_ENROLLMENT_ADMIN_FEATURE) && ownerLocalActionsAllowed(hostAccessNow(d.hostId), d.features) === "yes")
    .map((d) => d.hostId);
}

function resetHost(hostId: string): void {
  inflight.delete(hostId);
  const seen = announced.get(hostId);
  if (seen?.size) void bridge.shell?.retractAlerts?.({ keys: [...seen].map((id) => noteKey(hostId, id)) }).catch(() => {});
  announced.delete(hostId);
  useEntries.setState((s) => {
    if (!s.byHost[hostId]) return s;
    const byHost = { ...s.byHost };
    delete byHost[hostId];
    return { byHost };
  });
  syncDot();
}

/** Module activation: the background watch, the notification and the 设置 dot, until the module stops. */
export function startRelayEnrollmentWatch(ctx: ModuleContext): void {
  notifying = true;
  const tick = () => {
    for (const id of watchedHosts()) void loadRelayEnrollments(id, true);
  };
  const first = setTimeout(tick, 2_000);
  const timer = setInterval(tick, RELAY_ENROLL_BACKGROUND_POLL_MS);
  const off =
    typeof bridge?.on === "function"
      ? bridge.on("hostEvent", ({ hostId, envelope }) => {
          const method = (envelope as { cutex?: { method?: unknown }; method?: unknown })?.cutex?.method ?? (envelope as { method?: unknown })?.method;
          if (method === RELAY_ENROLLMENTS_EVENT) void loadRelayEnrollments(hostId, true);
        })
      : null;
  const offReset = onHostReset(resetHost);
  ctx.signal.addEventListener("abort", () => {
    notifying = false;
    clearTimeout(first);
    clearInterval(timer);
    off?.();
    offReset();
    generation++;
    inflight.clear();
    for (const hostId of [...announced.keys()]) resetHost(hostId);
    useEntries.setState({ byHost: {} });
    setSettingsAttention("users-relay-enroll", null);
  });
}

/** Test helper. */
export function resetRelayEnrollmentsForTests(): void {
  generation++;
  inflight.clear();
  announced.clear();
  notifying = false;
  useEntries.setState({ byHost: {} });
}
/** Test helper: announce new requests as the activated module does. */
export function setRelayEnrollNotifyingForTests(on: boolean): void {
  notifying = on;
}

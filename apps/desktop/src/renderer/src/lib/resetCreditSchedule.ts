// Automatic use of reset credits (cutex `profile-reset-credit-schedule`; components/ResetCreditSchedule): the view of one
// host + Profile, read when the 额度 section opens (and after a save), and the pure helpers its rows use. A save is a
// compare-and-set on the revision shown; a 409 reads it again.
import { useCallback, useEffect, useState } from "react";
import type { MessageKey } from "../i18n";
import { hostApi } from "./hostLists";
import { RESET_SCHEDULE_STATES, type ResetSchedulePolicy, type ResetScheduleView } from "../../../shared/resetCreditSchedule";

export { RESET_CREDIT_SCHEDULE_FEATURE } from "../../../shared/resetCreditSchedule";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Re-reads while paired hosts are unknown, and the wait before each. */
export const PAIRED_REREADS = 3;
export const PAIRED_REREAD_MS = 4_000;

export type ScheduleSave = { ok: true } | { ok: false; stale: boolean; error: string; invalidSchedule?: boolean };

/** A refusal meaning the setting changed since it was read (cutex 409 revision_conflict). */
export const staleScheduleError = (e: unknown): boolean => /\b409\b|revision_conflict|stale_revision/.test(e instanceof Error ? e.message : String(e));

/** cutex refused the read or save for this connection (401 / 403: the schedule is Root only). */
export const forbiddenScheduleError = (e: unknown): boolean => /\b(401|403)\b|owner_required|forbidden|unauthorized/i.test(e instanceof Error ? e.message : String(e));
/** cutex 400 invalid_schedule: the moment is past, after the credit's expiry, or the credit is no longer offered. */
export const invalidScheduleError = (e: unknown): boolean => /invalid_schedule/.test(e instanceof Error ? e.message : String(e));

/** The schedule of `profile` on `hostId` (undefined while reading; null: the host has no such route). */
export function useResetSchedule(hostId: string, profile: string, enabled: boolean): {
  view: ResetScheduleView | null | undefined; error: string | null; reload(): Promise<void>; save(policy: ResetSchedulePolicy): Promise<ScheduleSave>;
  /** Paired hosts are still being checked (cutex asks them in the background; the hook reads again shortly). */
  checking: boolean;
} {
  const [view, setView] = useState<ResetScheduleView | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [rereads, setRereads] = useState(0);
  const reload = useCallback(async () => {
    try {
      setView(await hostApi(hostId).profileResetSchedule(profile));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [hostId, profile]);
  useEffect(() => {
    setView(undefined);
    setError(null);
    setRereads(0);
    if (enabled) void reload();
  }, [enabled, reload]);
  // The paired hosts' answers arrive in the background: read again a few times while some are unknown.
  const checking = !!view?.pairedHosts.some((h) => h.status === "unknown") && rereads < PAIRED_REREADS;
  useEffect(() => {
    if (!enabled || !checking) return;
    const timer = setTimeout(() => {
      setRereads((n) => n + 1);
      void reload();
    }, PAIRED_REREAD_MS);
    return () => clearTimeout(timer);
  }, [enabled, checking, rereads, reload]);
  const save = useCallback(async (policy: ResetSchedulePolicy): Promise<ScheduleSave> => {
    if (!view) return { ok: false, stale: true, error: "" };
    try {
      const next = await hostApi(hostId).saveProfileResetSchedule(profile, { expectedRevision: view.revision, policy });
      if (next) setView(next);
      else await reload();
      return { ok: true };
    } catch (e) {
      const stale = staleScheduleError(e);
      if (stale) await reload();
      return { ok: false, stale, error: e instanceof Error ? e.message : String(e), invalidSchedule: invalidScheduleError(e) };
    }
  }, [hostId, profile, view, reload]);
  return { view, error, reload, save, checking };
}

/** A moment in this computer's time zone (date and time; the year only when not this year). */
export function scheduleTime(at: number, locale: string, now = Date.now()): string {
  const d = new Date(at * 1000);
  const thisYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleString(locale, { ...(thisYear ? {} : { year: "numeric" }), month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

const pad = (n: number) => String(n).padStart(2, "0");
/** `<input type="datetime-local">` value of a Unix-second moment (local time), and back (null: empty / invalid). */
export const localInputOf = (at: number): string => {
  const d = new Date(at * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const atOfLocalInput = (value: string): number | null => {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
};

/** A history state in words (a state from a newer cutex: as sent). */
export function scheduleStateText(state: string, t: T): string {
  return (RESET_SCHEDULE_STATES as readonly string[]).includes(state) ? t(`resetSchedule.state.${state}` as MessageKey) : state;
}

/** Tone of a history state: a use (ok), nothing lost (muted), a loss or unknown (warn). */
export function scheduleStateTone(state: string): "ok" | "muted" | "warn" {
  if (state === "reset") return "ok";
  if (["expired", "expiredUnknown", "failed", "unknownOutcome", "accountChanged", "profileUnavailable"].includes(state)) return "warn";
  return "muted";
}

/** The default one-time moment for a credit: an hour before it expires, else an hour from now. */
export function defaultAt(expiresAt: number | null, now = Date.now() / 1000): number {
  const soon = Math.ceil((now + 3600) / 60) * 60;
  if (!expiresAt) return soon;
  const before = Math.floor((expiresAt - 3600) / 60) * 60;
  return before > now + 60 ? before : soon;
}

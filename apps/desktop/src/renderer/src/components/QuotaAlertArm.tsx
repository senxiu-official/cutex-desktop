// 本周期提醒 beside a quota window (owner 2026-12-15; cutex `profile-quota-alert-mode-v1`, lib/quotaAlerts): only when the host's
// mode is 手动开启（本周期） (thisCycle). On: the host sends agents this window's quota alert until the cycle ends (its resetAt,
// shown); off: none for this window. Profiles of the same quota pool share it. Without a reset time in the current
// reading it cannot be turned on (the hover and focus say why and what to do). Other modes and older hosts show nothing.
// While the mode or this Profile could not be read, the earlier state is not offered: its code and 重新读取 instead. At the
// end of the cycle the control redraws and reads the host again (no push is promised then).
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { btn } from "./Button";
import { ReasonButton } from "./ReasonButton";
import { gaugeWindowName, observedClock, type QuotaGauge } from "../lib/quota";
import { loadProfileQuotaAlerts, reloadQuotaAlerts, setQuotaAlertArmed, useQuotaAlertArmsShown, useQuotaAlertBusy, useQuotaAlertRefused, useQuotaAlertsFor, useQuotaAlertsStore } from "../lib/quotaAlerts";
import { showShelfToast } from "../lib/shelves";
import { useTargetHostId } from "../lib/targetHost";
import { withCode } from "../lib/unknownCode";
import { QUOTA_ALERT_CYCLE_CHANGED, QUOTA_ALERT_MODE_CHANGED, quotaAlertArmedNow } from "@cutex-desktop/cutex-client/quotaAlerts";

const MAX_TIMER_MS = 2_147_483_647;

/**
 * Redraw a second after `at` (Unix seconds) passes, then `then()`; nothing for a past or missing time. A time beyond one
 * timer's reach (about 24.8 days: a monthly window) waits in steps, checking the clock at each.
 */
function useAtTime(at: number | null, then: () => void): void {
  const [step, redraw] = useState(0);
  // The latest `then` (the host and Profile shown now: a shared card may switch its reading source, same deadline).
  const latest = useRef(then);
  useEffect(() => {
    latest.current = then;
  });
  useEffect(() => {
    if (at === null) return;
    const ms = at * 1000 + 1000 - Date.now();
    if (ms <= 0) return;
    const timer = setTimeout(() => {
      redraw((n) => n + 1);
      if (Date.now() >= at * 1000) latest.current();
    }, Math.min(ms, MAX_TIMER_MS));
    return () => clearTimeout(timer);
    // `step` waits again (a time beyond one timer)
  }, [at, step]);
}

/** One window's 本周期提醒; the caller shows it only when useQuotaAlertArmsShown. Nothing for a window the host does not list. */
export function QuotaAlertArm({ profile, gaugeId, windowName = "" }: { profile: string; gaugeId: string; windowName?: string }) {
  const { t } = useI18n();
  const hostId = useTargetHostId();
  const read = useQuotaAlertsStore((s) => s.profiles[`${hostId}\n${profile}`]);
  const modeRead = useQuotaAlertsStore((s) => s.modes[hostId]);
  const busy = useQuotaAlertBusy(hostId, profile, gaugeId);
  const window = read?.value?.windows.find((w) => w.id === gaugeId);
  const refused = useQuotaAlertRefused(hostId, profile, gaugeId, window?.resetAt);
  useAtTime(window?.resetAt ?? null, () => void loadProfileQuotaAlerts(hostId, profile));
  const label = windowName ? t("quotaAlerts.arm.labelFor", { profile, window: windowName }) : t("quotaAlerts.arm.labelForProfile", { profile });
  // A read that could not be taken: the earlier state is not current, so it is not offered (its code, and read again).
  const unread = modeRead?.status === "error" ? modeRead.code : read?.status === "error" ? read.code : null;
  if (unread !== null) {
    if (!window && read?.value) return null;
    return (
      <span className="inline-flex items-center gap-1.5 text-caption text-subtle" data-quota-alert-arm={gaugeId} data-quota-alert-state="error">
        {withCode(t, t("quotaAlerts.arm.unreadable"), unread)}
        <button type="button" className={btn({ size: "sm" })} aria-label={`${t("quotaAlerts.arm.retry")} · ${label}`} data-quota-alert-retry={gaugeId} onClick={() => void reloadQuotaAlerts(hostId, profile)}>
          {t("quotaAlerts.arm.retry")}
        </button>
      </span>
    );
  }
  if (!window) return null;
  const armed = quotaAlertArmedNow(window);
  const usable = window.resetAt !== null && window.resetAt > Date.now() / 1000;
  const toggle = async () => {
    const r = await setQuotaAlertArmed(hostId, profile, gaugeId, !armed);
    if (r.ok) return;
    // A conflict is read again only while shown; "read again" only when a current read of it arrived (lib/quotaAlerts
    // reread). Otherwise — the page gone, reopened or reconnected, or still reading — only what was refused and why.
    const again = r.reread ?? { kind: "notRead" };
    const words =
      r.code === QUOTA_ALERT_CYCLE_CHANGED ? (again.kind === "read" ? t("quotaAlerts.arm.cycleChanged") : again.kind === "unread" ? t("quotaAlerts.arm.cycleChangedUnread", { code: again.code }) : t("quotaAlerts.arm.cycleChangedNotRead"))
      : r.code === QUOTA_ALERT_MODE_CHANGED ? (again.kind === "read" ? t("quotaAlerts.arm.modeChanged") : again.kind === "unread" ? t("quotaAlerts.arm.modeChangedUnread", { code: again.code }) : t("quotaAlerts.arm.modeChangedNotRead"))
      : r.message;
    showShelfToast(t("quotaAlerts.arm.failed", { reason: withCode(t, words, r.code) }));
  };
  const time = window.resetAt !== null ? observedClock(window.resetAt) : "";
  // Cannot be turned on without a current reset time: the reason on hover and focus (ReasonButton, docs/ui/button.md).
  // The cycle the host just refused: not offered until a current read arrives (on or off alike).
  const reason = refused ? t("quotaAlerts.arm.refusedHint") : !armed && !usable ? t("quotaAlerts.arm.noResetHint") : null;
  return (
    <ReasonButton
      role="switch"
      aria-checked={armed}
      aria-label={label}
      reason={reason}
      title={armed ? t("quotaAlerts.arm.onHint", { time }) : t("quotaAlerts.arm.offHint")}
      disabled={busy}
      onClick={() => void toggle()}
      className={btn({ size: "sm" })}
      data-quota-alert-arm={gaugeId}
      data-quota-alert-state={refused ? "refused" : armed ? "on" : usable ? "off" : "unavailable"}
    >
      {armed ? t("quotaAlerts.arm.on", { time }) : t("quotaAlerts.arm.turnOn")}
    </ReasonButton>
  );
}

/** Under a Profile's gauges (用量 › 额度, a Profile's 额度): each window's name with its 本周期提醒; nothing outside thisCycle mode. */
export function QuotaAlertArmList({ profile, gauges, align = "end" }: { profile: string; gauges: readonly QuotaGauge[] | undefined; align?: "start" | "end" }) {
  const { t } = useI18n();
  // Named like the window's line in 用量 › 额度 ("5 小时", "Fable · 7 天").
  const nameOf = (g: QuotaGauge) => gaugeWindowName(g, { hours: (n) => t("quotaAlerts.window.hours", { n }), days: (n) => t("quotaAlerts.window.days", { n }), balance: () => "" });
  const windows = (gauges ?? []).filter((g) => g.kind === "window" && !g.error);
  // A new quota reading (a manual refresh, a new cycle) reads the windows again: it may bring a reset time without a push.
  const reading = windows.map((g) => `${g.id}:${g.resetAt ?? ""}:${g.observedAt ?? ""}:${g.remainingPercent ?? ""}:${g.stale ? 1 : 0}`).join("|");
  useQuotaAlertsFor(profile, reading);
  const shown = useQuotaAlertArmsShown();
  if (!shown || windows.length === 0) return null;
  return (
    <span className={`mt-1.5 flex flex-wrap gap-x-3 gap-y-1 ${align === "end" ? "justify-end" : "justify-start"}`} data-quota-alert-list={profile}>
      {windows.map((g) => (
        <span key={g.id} className="inline-flex items-center gap-1.5 text-xs text-muted">
          {nameOf(g)}
          <QuotaAlertArm profile={profile} gaugeId={g.id} windowName={nameOf(g)} />
        </span>
      ))}
    </span>
  );
}

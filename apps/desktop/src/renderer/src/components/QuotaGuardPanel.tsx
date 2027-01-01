// 规则 › 额度守卫 on the agent page (cutex quota-guard, lib/quotaGuard): the switch, the threshold, 暂停期间保持缓存 and
// 暂停时停止{{subagents}}; the state (未开启 / 已开启，未触发 / 已暂停 / 你已接管) with the window, the resume time and the
// keepalives; 立即恢复 while the guard holds the agent. Each change is written at once (no 保存), like the start
// switches; while a write is on its way the control shows what was asked for and waits.
import { useId, useRef, useState, type ReactNode } from "react";
import { QUOTA_GUARD_DEFAULT_PERCENT, QUOTA_GUARD_RANGE, quotaGuardHolds, type QuotaGuardChange, type QuotaGuardView } from "../../../shared/quotaGuard";
import { useI18n } from "../i18n";
import { useAgentNames } from "../lib/delegationsView";
import { changeQuotaGuard, guardClock, keepaliveOffText, quotaGuardUnsupportedKey, unsupportedText, useQuotaGuardUnsupported } from "../lib/quotaGuard";
import { isDom } from "../lib/ownerWindow";
import { useClock } from "../lib/time";
import { Button, InfoTip, NumberField, Toggle } from "./settings/Form";

function Row({ id, label, info, children }: { id: string; label: string; info: string; children: ReactNode }) {
  return (
    <div className="flex min-h-6 items-center gap-2 text-sm" data-quota-guard-row={id}>
      {children}
      <label htmlFor={`${id}-control`} className="cursor-pointer text-foreground">{label}</label>
      <InfoTip id={`${id}-info`}>{info}</InfoTip>
    </div>
  );
}

/** The state lines under the switches. */
function Status({ view }: { view: QuotaGuardView }) {
  const { t, locale } = useI18n();
  const now = useClock(true);
  const trip = view.trip;
  const window = view.window?.current ? view.window : null;
  const used = (n: number) => String(Math.round(n * 10) / 10);
  const nameOf = useAgentNames();
  const lines: { key: string; text: string; tone?: "warn" }[] = [];
  // A placing trip is about to hold the agent: shown like a paused one.
  const holds = quotaGuardHolds(trip);
  // Not applicable (no 5-hour window): says so and why, instead of 未开启 / 已开启，未触发 that would never trip.
  const notApplicable = !view.supported && !trip;
  if (notApplicable) {
    lines.push({ key: "unsupported", tone: "warn", text: t("quotaGuard.status.unsupported") });
    lines.push({ key: "unsupportedReason", text: unsupportedText(view.unsupportedReason, t) });
  } else if (trip?.releasePending) {
    lines.push({ key: "release", tone: "warn", text: t(trip.releasePending === "clear" ? "quotaGuard.status.releaseClear" : "quotaGuard.status.releaseResume") });
  } else if (!view.enabled && !trip) lines.push({ key: "off", text: t("quotaGuard.status.off") });
  else if (trip && holds) {
    lines.push({ key: "paused", tone: "warn", text: t("quotaGuard.status.paused", { used: used(trip.usedPercent), threshold: trip.threshold }) });
    lines.push({ key: "resume", text: trip.resumeAt ? t("quotaGuard.status.resumeAt", { time: guardClock(trip.resumeAt, now, locale) }) : t("quotaGuard.status.resumeUnknown") });
    if (trip.keepaliveOff) lines.push({ key: "keepalive", text: t("quotaGuard.status.keepaliveOff", { reason: keepaliveOffText(trip.keepaliveOff, t) }) });
    else if (view.keepalive) lines.push({ key: "keepalive", text: t("quotaGuard.status.keepalives", { n: trip.keepalives }) });
  } else if (trip?.state === "overridden") {
    lines.push({ key: "overridden", tone: "warn", text: t("quotaGuard.status.overridden") });
    const until = trip.resumeAt ?? trip.resetAt;
    if (until) lines.push({ key: "until", text: t("quotaGuard.status.overriddenUntil", { time: guardClock(until, now, locale) }) });
  } else lines.push({ key: "watching", text: t("quotaGuard.status.watching") });
  if (window && !holds && !notApplicable) {
    lines.push({ key: "window", text: window.resetAt ? t("quotaGuard.status.window", { used: used(window.usedPercent), time: guardClock(window.resetAt, now, locale) })
      : t("quotaGuard.status.windowNoReset", { used: used(window.usedPercent) }) });
  }
  if (view.enabled && view.setBy) {
    const name = view.setBySession ? nameOf(view.setBySession) : null;
    lines.push({ key: "setBy", text: view.setBy === "owner" ? t("quotaGuard.setBy.owner")
      : name && name !== view.setBySession ? t("quotaGuard.setBy.director", { name }) : t("quotaGuard.setBy.directorUnknown") });
  }
  const state = notApplicable ? "unsupported" : trip?.releasePending ? "release" : !view.enabled && !trip ? "off" : holds ? "paused" : trip?.state ?? "watching";
  return (
    <div className="space-y-0.5 px-0.5 pt-1 text-caption/[inherit]" data-quota-guard-status={state}>
      {lines.map((line) => <p key={line.key} className={line.tone === "warn" ? "text-warn-text" : "text-subtle"} data-quota-guard-line={line.key}>{line.text}</p>)}
    </div>
  );
}

export function QuotaGuardPanel({ hostId, sessionId, view }: { hostId: string; sessionId: string; view: QuotaGuardView }) {
  const { t, locale } = useI18n();
  const base = useId();
  const now = useClock(false);
  // What a write on its way asked for (shown until cutex answers).
  const [pending, setPending] = useState<Partial<Pick<QuotaGuardView, "enabled" | "usedPercent" | "keepalive" | "stopSubagents">> | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = { ...view, ...pending };
  const off = !shown.enabled;
  // cutex says the account cannot use the guard (an API-key account), or refused the last enable: the switch stays off
  // and says why. A guard that is already on can still be turned off.
  const refused = useQuotaGuardUnsupported((s) => !!s.keys[quotaGuardUnsupportedKey(hostId, sessionId)]);
  const unsupported = (refused || !view.supported) && !view.enabled;
  // Why the sub-controls wait: turn the guard on first, or (not applicable) why it cannot be turned on.
  const reason = !off ? null : unsupported ? unsupportedText(view.supported ? null : view.unsupportedReason, t) : t("quotaGuard.disabledReason");
  const write = async (asked: NonNullable<typeof pending>, change: QuotaGuardChange) => {
    setPending(asked);
    setBusy(true);
    try {
      await changeQuotaGuard(hostId, sessionId, change);
    } finally {
      setPending(null);
      setBusy(false);
    }
  };
  const set = (patch: { usedPercent?: number; keepalive?: boolean; stopSubagents?: boolean }) => void write(patch, { action: "set", patch });
  // While the guard is not the owner's, the owner submitting the threshold unchanged (Enter, or typing it and leaving
  // the field) is sent too: any owner save makes the guard the owner's (cutex adopts it). NumberField itself commits
  // only a changed value, so the unchanged one is caught here.
  const typed = useRef(false);
  const confirmSame = (input: HTMLInputElement) => {
    const n = Number(input.value);
    if (view.setBy !== "owner" && view.enabled && !busy && Number.isInteger(n) && n === view.usedPercent) set({ usedPercent: n });
  };
  const paused = quotaGuardHolds(view.trip) && !view.trip?.releasePending;
  const resetAt = view.trip?.resetAt ?? null;
  const id = (name: string) => `${base}-${name}`;
  return (
    <div className="space-y-1.5 px-0.5 py-1" data-quota-guard="" data-enabled={view.enabled ? "" : undefined} data-sending={busy ? "" : undefined}>
      <Row id={id("enable")} label={t("quotaGuard.enable")} info={t("quotaGuard.enableInfo")}>
        <Toggle id={`${id("enable")}-control`} size="sm" checked={shown.enabled} disabled={busy || unsupported} reason={unsupported ? unsupportedText(view.supported ? null : view.unsupportedReason, t) : null} data-testid="quota-guard-enable"
          onChange={(on) => void write({ enabled: on }, on ? { action: "set", patch: {} } : { action: "clear" })} />
      </Row>
      <div className="flex min-h-6 items-center gap-2 text-sm" data-quota-guard-row="threshold">
        <label htmlFor={`${id("threshold")}-control`} className={off ? "text-subtle" : "text-foreground"}>{t("quotaGuard.threshold")}</label>
        <InfoTip id={`${id("threshold")}-info`}>{t("quotaGuard.thresholdInfo")}</InfoTip>
        <span className="ml-auto flex items-center gap-1" data-tip={reason ?? undefined} data-disabled-reason={reason ?? undefined} data-testid="quota-guard-threshold"
          onInputCapture={() => { typed.current = true; }}
          onKeyDownCapture={(e) => {
            // Esc puts the saved value back (NumberField drops the draft): nothing was submitted, so leaving the field
            // afterwards must not count as the owner confirming the value.
            if (e.key === "Escape") { typed.current = false; return; }
            if (e.key !== "Enter" || e.nativeEvent.isComposing || !isDom(e.target, "HTMLInputElement")) return;
            typed.current = false;
            confirmSame(e.target);
          }}
          onBlurCapture={(e) => {
            if (!typed.current || !isDom(e.target, "HTMLInputElement")) return;
            typed.current = false;
            confirmSame(e.target);
          }}>
          <NumberField value={shown.usedPercent ?? QUOTA_GUARD_DEFAULT_PERCENT} range={QUOTA_GUARD_RANGE} unit="%" disabled={off || busy} label={t("quotaGuard.threshold")}
            onCommit={(n) => { if (n !== null && n !== view.usedPercent) set({ usedPercent: n }); }} />
        </span>
      </div>
      <Row id={id("keepalive")} label={t("quotaGuard.keepalive")} info={t("quotaGuard.keepaliveInfo")}>
        <Toggle id={`${id("keepalive")}-control`} size="sm" checked={shown.keepalive} disabled={busy} reason={reason} data-testid="quota-guard-keepalive"
          onChange={(on) => set({ keepalive: on })} />
      </Row>
      <Row id={id("subagents")} label={t("quotaGuard.stopSubagents")} info={t("quotaGuard.stopSubagentsInfo")}>
        <Toggle id={`${id("subagents")}-control`} size="sm" checked={shown.stopSubagents} disabled={busy} reason={reason} data-testid="quota-guard-subagents"
          onChange={(on) => set({ stopSubagents: on })} />
      </Row>
      <Status view={view} />
      {paused && (
        <div className="px-0.5 pt-1">
          <Button size="sm" disabled={busy} data-testid="quota-guard-resume" onClick={() => void write({}, { action: "resume" })}
            title={resetAt ? t("quotaGuard.resumeNowHint", { time: guardClock(resetAt, now, locale) }) : t("quotaGuard.resumeNowHintNoTime")}>
            {t("quotaGuard.resumeNow")}
          </Button>
        </div>
      )}
    </div>
  );
}

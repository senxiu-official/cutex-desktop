// 额度用完 · 预计 14:32 尝试继续 · 取消 (cutex claude-quota-auto-continue / native-quota-auto-continue,
// lib/quotaContinue): the agent's last turn hit its usage limit; cutex sends one continuation when the limit resets.
// A strip in the composer tray, like 委托已暂停 · 继续. A Codex limit with no reset to wait for (credits, a plan without
// Codex windows, an unknown reset) is not guessed at: the strip says why nothing will continue, until dismissed.
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { quotaHintKind, type QuotaContinueView } from "../../../shared/quotaContinue";
import { useI18n } from "../i18n";
import { cancelQuotaContinue, continueClock, dismissQuotaSkip, useQuotaSkip } from "../lib/quotaContinue";
import { useClock } from "../lib/time";
import { useApp } from "../store";
import { InfoTip } from "./settings/Form";

const SKIP_KEYS = { resetUnknown: "quotaContinue.skipped.resetUnknown", creditsDepleted: "quotaContinue.skipped.creditsDepleted", notIncluded: "quotaContinue.skipped.notIncluded" } as const;
const HINT_KEYS = { exact: "quotaContinue.hint", estimated: "quotaContinue.hintEstimated", noReset: "quotaContinue.hintNoReset", none: "quotaContinue.hintNone" } as const;

function SkippedStrip({ hostId, view, focusInput }: { hostId: string; view: QuotaContinueView; focusInput?: () => void }) {
  const { t } = useI18n();
  // The same reading as the composer's slot (lib/quotaContinue useQuotaSkip): both go away together after six hours.
  const reason = useQuotaSkip(hostId, view);
  if (!reason) return null;
  const dismiss = () => {
    dismissQuotaSkip(hostId, view);
    focusInput?.();
  };
  return (
    <div className="flex h-6 items-center gap-2 px-2 text-caption/[inherit] text-warn-text" data-testid="quota-continue-skipped" data-reason={reason}>
      <Icon name="quotaLow" size="xs" className="shrink-0" />
      <span className="min-w-0 truncate">{t(SKIP_KEYS[reason])}</span>
      {/* Why nothing continues: an ⓘ that a keyboard (Tab, Enter) and a touch can open, not a hover-only title. */}
      <span className="flex-1 shrink-0 text-foreground/70" data-testid="quota-continue-skipped-info"><InfoTip id={`quota-skip-${view.cutexSessionId}`}>{t("quotaContinue.skippedHint")}</InfoTip></span>
      <button onClick={dismiss} className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-foreground hover:text-accent" data-testid="quota-continue-dismiss">
        {t("quotaContinue.dismiss")}
      </button>
    </div>
  );
}

/** `focusInput`: back to the composer's input after 知道了 (the button goes away with the strip). */
export function QuotaContinueSection({ hostId, sessionId, view, focusInput }: { hostId: string; sessionId: string; view: QuotaContinueView; focusInput?: () => void }) {
  const { t, locale } = useI18n();
  const now = useClock();
  const [busy, setBusy] = useState(false);
  const pending = view.pending;
  if (!pending) return <SkippedStrip hostId={hostId} view={view} focusInput={focusInput} />;
  const at = pending.at ? continueClock(pending.at, now, locale) : "";
  const resetAt = pending.resetAt ? continueClock(pending.resetAt, now, locale) : null;
  const cancel = async () => {
    setBusy(true);
    try {
      await cancelQuotaContinue(hostId, sessionId);
    } catch (e) {
      useApp.getState().notify(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex h-6 items-center gap-2 px-2 text-caption/[inherit] text-warn-text" data-testid="quota-continue">
      <Icon name="quotaLow" size="xs" className="shrink-0" />
      <span className="min-w-0 flex-1 truncate" title={t(HINT_KEYS[quotaHintKind(pending)], { reset: resetAt ?? "", at })}>
        {/* W1: a time only from a pending schedule; an estimate (the reset time is unknown) says it checks then. */}
        {!at ? t("quotaContinue.stripNone") : pending.estimated ? t("quotaContinue.stripEstimated", { at }) : t("quotaContinue.strip", { at })}
      </span>
      <button disabled={busy} onClick={() => void cancel()} title={t("quotaContinue.cancelHint")} className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-foreground hover:text-accent disabled:opacity-50" data-testid="quota-continue-cancel">
        {t("quotaContinue.cancel")}
      </button>
    </div>
  );
}

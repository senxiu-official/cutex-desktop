// The status of a send this desktop holds before the host's first record for it (O0), in Next Up and on the timeline:
// registry state (sending / unconfirmed / failed) and its buttons — Resend and the local, durable 「不再显示」 — from the
// Next Up registry only (lib/inputLedger/nextUpRegistry localSendView). Never a row without a button (Director
// 2026-11-14); failures say so in plain words, the raw code goes to the diagnostic log.
import { useState } from "react";
import { useI18n, type MessageKey } from "../i18n";
import type { LedgerOwnerOutbox } from "../lib/inputLedger/owner";
import { localInputLimit } from "../lib/transientError";
import { limitText } from "../lib/inputLimit";
import { isOwnerIngressWait } from "../../../shared/ipcInput";
import { INGRESS_LABEL, INGRESS_NOT_SENT_LABEL, LOCAL_HIDE_FAILED, NEXT_UP_EFFECTS, NEXT_UP_STATES, localSendView, stateLabelKey, type NextUpEffectId, type Text } from "../lib/inputLedger/nextUpRegistry";
import { useNextUpText } from "../lib/inputLedger/nextUpText";
import { NEXT_UP_TOASTS as TOAST } from "../lib/inputLedger/nextUpMessages";
import { REFUSAL_TEXT, failureReason } from "../lib/inputLedger/actionResult";
import { bridge } from "../bridge";
import { useApp } from "../store";

const TONE = { neutral: "text-subtle", warn: "text-warn-text", danger: "text-danger-text" } as const;

export function LocalSendStatus({ entry, sessionId, hostId, readOnly = false }: { entry: LedgerOwnerOutbox; sessionId: string; hostId: string; readOnly?: boolean }) {
  const { t } = useI18n();
  const tx = useNextUpText();
  const [busy, setBusy] = useState(false);
  const received = entry.phase === "sending" && entry.ingressSequence !== undefined;
  const view = localSendView(entry.phase === "sending" ? "sending" : "unconfirmed", entry.error);
  const def = NEXT_UP_STATES[view.state];
  const notSent = view.state === "failed" && isOwnerIngressWait(entry.error);
  const limit = view.state === "failed" && localInputLimit(entry.error);
  const label = limit ? limitText(limit) : received ? t(INGRESS_LABEL) : notSent ? t(INGRESS_NOT_SENT_LABEL) : t(stateLabelKey(view.state) as MessageKey);
  const tip = received ? t("outbox.heldHint") : notSent ? t("inputLedger.retryNothingSent") : tx(def.meaning);
  const tell = (text: Text | string) => useApp.getState().notify(typeof text === "string" ? text : tx(text), "error", { hostId, sessionId });
  const effects: Partial<Record<NextUpEffectId, () => Promise<void> | void>> = {
    retry: async () => {
      try {
        const result = await useApp.getState().retryLedgerOutbox(sessionId, entry.inputId, hostId);
        if (result && !result.ok && REFUSAL_TEXT[result.reason]) tell(REFUSAL_TEXT[result.reason]!);
      } catch (error) {
        bridge.shell?.logError({ kind: "reported", message: `local resend failed (${entry.inputId}): ${error instanceof Error ? error.message : String(error)}` });
        const reason = failureReason(error);
        tell(reason ? tx(TOAST.resendFailedReason).replace("{reason}", reason) : tx(TOAST.resendFailed));
      }
    },
    hideLocal: () => { if (!useApp.getState().discardLedgerOutbox(sessionId, entry.inputId, hostId)) tell(LOCAL_HIDE_FAILED); },
  };
  const run = async (effect: NextUpEffectId) => {
    if (busy) return;
    setBusy(true);
    try { await effects[effect]?.(); } finally { setBusy(false); }
  };
  return <>
    <span className={`truncate text-caption ${TONE[def.tone]}`} data-tip={tip} data-next-up-state={view.state} data-testid="local-send-label">{label}</span>
    {view.buttons.map(effect => {
      const e = NEXT_UP_EFFECTS[effect];
      const tip = "tip" in e ? tx(e.tip) : undefined;
      return <button key={effect} type="button" disabled={readOnly || busy} className="h-5 shrink-0 rounded px-1 text-caption hover:bg-surface-2 disabled:opacity-50" data-effect={effect} data-tip={tip} aria-label={tip ? `${tx(e.label)} — ${tip}` : undefined} onClick={() => void run(effect)}>{tx(e.label)}</button>;
    })}
  </>;
}

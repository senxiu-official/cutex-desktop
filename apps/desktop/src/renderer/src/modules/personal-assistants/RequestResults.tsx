// r303 request results on the desktop (cutex feat/r303-pa-request-results; owner defaults 2026-11-29, Alice's brief):
// - the row's status: a stop replaces the state while it waits for its receipt (正在叫停, 正在叫停（暂无主管）) and
//   once acknowledged on a cancelled request (已停止, 已停止（部分已发生）); a report or decline that came first keeps
//   its state. `completed` reads 已回报 — it says the Director reported, not that it worked;
// - the row's second line: the outcome (成功 / 失败 / 部分完成), who the assistant waits on, its next check;
// - the card's fields: acceptance criteria and evidence to return, the Director's result, the assistant's own check
//   (its (i) says it is the assistant's check), the stop's source and the stop receipt.
// The assistant's follow-up notes are its own record: shown, never edited here. Each part only on hosts with its
// capability (paHooks usePaRequestCaps).
import { Fragment, type ReactNode } from "react";
import { useI18n, type MessageKey } from "../../i18n";
import { Tag, type TagTone } from "../../components/Tag";
import { InfoTip } from "../../components/settings/Form";
import type { PaRequest } from "../../../../shared/personalAssistants";
import { KNOWN_REQUEST_STATES, rowStatus } from "../../lib/personalAssistants";
import { formatAbsolute } from "../../lib/time";
import { usePaRequestCaps, type PaHost, type PaRequestCaps } from "./paHooks";
import { AgentName } from "./PaMentions";

const at = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? formatAbsolute(Math.floor(ms / 1000)) : iso;
};
/** A row's time: today HH:MM, else M/D HH:MM (the card shows the full time). */
const short = (iso: string) => {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return d.toDateString() === new Date().toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
};
const OUTCOME_TONE: Record<string, TagTone> = { succeeded: "ok", failed: "danger", partial: "attention" };
const KNOWN_OUTCOMES = new Set(["succeeded", "failed", "partial"]);

/** The status beside a row's outcome (the stop while it matters, else the state; `completed` = 已回报 on r303 hosts). */
/** A request's state word (its tag; the request lists' filter matches it too). */
export function requestStateWord(t: ReturnType<typeof useI18n>["t"], state: string): string {
  return KNOWN_REQUEST_STATES.includes(state as never) ? t(`personal-assistants.state.${state}` as MessageKey) : state;
}

/** The words of a row's status tag (RequestStatusTag), given its host's capabilities. */
export function requestStatusWord(t: ReturnType<typeof useI18n>["t"], r: PaRequest, caps: PaRequestCaps): string {
  const s = rowStatus(r, caps.stops);
  if (s.kind === "stopping") return t(s.noDirector ? "personal-assistants.results.stoppingNoDirector" : "personal-assistants.results.stopping");
  if (s.kind === "stopped") return t(s.partly ? "personal-assistants.results.stoppedPartly" : "personal-assistants.results.stopped");
  if (r.state === "completed" && caps.outcomes) return t("personal-assistants.results.reported");
  return requestStateWord(t, r.state);
}

export function RequestStatusTag({ hostId, request: r }: { hostId: string; request: PaRequest }) {
  const { t } = useI18n();
  const caps = usePaRequestCaps(hostId, r.assistantId);
  const s = rowStatus(r, caps.stops);
  const word = requestStatusWord(t, r, caps);
  if (s.kind === "stopping") return <Tag tone="attention" data-pa-state={r.state} data-pa-stop="stopping">{word}</Tag>;
  if (s.kind === "stopped") return <Tag tone={s.partly ? "attention" : "neutral"} data-pa-state={r.state} data-pa-stop={s.partly ? "stoppedPartly" : "stopped"}>{word}</Tag>;
  if (r.state === "completed" && caps.outcomes) return <Tag tone="neutral" data-pa-state="completed" data-pa-reported="">{word}</Tag>;
  const tone: TagTone = r.state === "awaitingOwner" ? "attention" : r.state === "completed" ? "ok" : r.state === "declined" ? "danger" : r.state === "cancelled" ? "neutral" : "accent";
  return <Tag tone={tone} data-pa-state={r.state}>{word}</Tag>;
}

/** The outcome as a small tag (成功 / 失败 / 部分完成). */
function OutcomeTag({ outcome }: { outcome: string }) {
  const { t } = useI18n();
  return <Tag tone={OUTCOME_TONE[outcome] ?? "neutral"} data-pa-outcome={outcome}>{outcomeWord(t, outcome)}</Tag>;
}
const outcomeWord = (t: ReturnType<typeof useI18n>["t"], outcome: string): string => t(`personal-assistants.results.outcome.${outcome}` as MessageKey);

/** The words of a row's result · waiting on · next check (ResultBits; `outcomeOnly`: the one-line rows). */
export function requestResultWords(t: ReturnType<typeof useI18n>["t"], r: PaRequest, caps: PaRequestCaps, outcomeOnly = false): { part: "outcome" | "waiting" | "next"; text: string }[] {
  const out: { part: "outcome" | "waiting" | "next"; text: string }[] = [];
  if (caps.outcomes && r.reportOutcome && KNOWN_OUTCOMES.has(r.reportOutcome)) out.push({ part: "outcome", text: outcomeWord(t, r.reportOutcome) });
  if (outcomeOnly) return out;
  if (caps.followup && r.waitingOn) out.push({ part: "waiting", text: t("personal-assistants.results.waitingOn", { who: r.waitingOn }) });
  if (caps.followup && r.nextCheckAt) out.push({ part: "next", text: t("personal-assistants.results.nextCheck", { at: short(r.nextCheckAt) }) });
  return out;
}

/** The row's result · waiting on · next check, whichever there is. */
function useResultBits(hostId: string, r: PaRequest, outcomeOnly: boolean): ReactNode[] {
  const { t } = useI18n();
  const caps = usePaRequestCaps(hostId, r.assistantId);
  return requestResultWords(t, r, caps, outcomeOnly).map(({ part, text }) =>
    part === "outcome" ? <OutcomeTag key="o" outcome={r.reportOutcome!} />
    : part === "waiting" ? <span key="w" className="truncate" data-pa-waiting-on="">{text}</span>
    : <span key="n" className="shrink-0" data-pa-next-check="">{text}</span>);
}

/**
 * The bits separated by « · ». `line`: their own line under the outcome (two-line rows: À LA UNE, 请求, the request
 * list); otherwise inline and only the outcome (one-line rows: the wide split, the agenda). Nothing when none.
 */
export function ResultBits({ hostId, request, line = false }: { hostId: string; request: PaRequest; line?: boolean }) {
  const bits = useResultBits(hostId, request, !line);
  if (!bits.length) return null;
  return (
    <span className={`${line ? "mt-0.5 flex" : "inline-flex shrink-0"} min-w-0 items-center gap-1 overflow-hidden text-caption/[inherit] text-subtle`} data-pa-result-bits="">
      {bits.map((b, i) => <Fragment key={i}>{i > 0 && <span aria-hidden>·</span>}{b}</Fragment>)}
    </span>
  );
}

/** The card's rows for the r303 results (given the card's own row renderer). */
export function ResultFields({ hostId, host, request: r, field }: { hostId: string; host: PaHost | undefined; request: PaRequest; field(label: ReactNode, value: ReactNode, attr?: string): ReactNode }) {
  const { t } = useI18n();
  const caps = usePaRequestCaps(hostId, r.assistantId);
  const rows: ReactNode[] = [];
  if (caps.evidence && r.acceptanceCriteria) rows.push(<Fragment key="ac">{field(t("personal-assistants.results.acceptance"), r.acceptanceCriteria, "acceptance")}</Fragment>);
  if (caps.evidence && r.evidenceToReturn) rows.push(<Fragment key="ev">{field(t("personal-assistants.results.evidence"), r.evidenceToReturn, "evidence")}</Fragment>);
  if (caps.outcomes && r.state === "completed") {
    rows.push(
      <Fragment key="rs">
        {field(
          t("personal-assistants.results.result"),
          <span className="inline-flex flex-wrap items-center gap-1.5">
            {r.reportOutcome && KNOWN_OUTCOMES.has(r.reportOutcome) ? <OutcomeTag outcome={r.reportOutcome} /> : <span className="text-subtle" data-pa-outcome="">{t("personal-assistants.results.noOutcome")}</span>}
            {r.reportedAt && <span className="text-caption/[inherit] text-subtle">{t("personal-assistants.results.reportedAt", { at: at(r.reportedAt) })}</span>}
          </span>,
          "result",
        )}
      </Fragment>,
    );
  }
  const v = caps.verification ? r.verification : undefined;
  if (v) {
    const method = v.check.method === "returnedEvidence" || v.check.method === "filesArtifacts" ? t(`personal-assistants.results.verify.${v.check.method}` as MessageKey) : v.check.method;
    const outcome = ["passed", "failed", "partial"].includes(v.check.outcome) ? t(`personal-assistants.results.verify.${v.check.outcome}` as MessageKey) : v.check.outcome;
    rows.push(
      <Fragment key="vf">
        {field(
          <span className="inline-flex items-center gap-1">{t("personal-assistants.results.verified")}<InfoTip>{t("personal-assistants.results.verifyTip")}</InfoTip></span>,
          <span className="block" data-pa-verification={v.check.outcome}>
            <span className={v.check.outcome === "passed" ? "" : "text-warn"}>{t("personal-assistants.results.verifyLine", { method, outcome })}</span>
            {v.checkedAt && <span className="text-caption/[inherit] text-subtle"> · {at(v.checkedAt)}</span>}
            {v.check.detail && <span className="mt-0.5 block text-meta/[inherit] text-muted">{v.check.detail}</span>}
            {v.check.sources.length > 0 && <span className="mt-0.5 block text-caption/[inherit] text-subtle" data-pa-verification-sources="">{t("personal-assistants.results.verifySources", { list: v.check.sources.join(t("personal-assistants.pscope.sep")) })}</span>}
          </span>,
          "verification",
        )}
      </Fragment>,
    );
  }
  if (caps.followup && r.waitingOn) rows.push(<Fragment key="wo">{field(t("personal-assistants.results.waitingOnLabel"), r.waitingOn, "waitingOn")}</Fragment>);
  if (caps.followup && r.nextCheckAt) rows.push(<Fragment key="nc">{field(t("personal-assistants.results.nextCheckLabel"), <>{at(r.nextCheckAt)} <span className="text-caption/[inherit] text-subtle">{t("personal-assistants.results.nextCheckNote")}</span></>, "nextCheck")}</Fragment>);
  const stop = caps.stops ? r.stopRequested : undefined;
  if (stop) {
    const origin = stop.source.origin === "owner" || stop.source.origin === "assistant" || stop.source.origin === "ownerInstruction" ? t(`personal-assistants.results.stopBy.${stop.source.origin}` as MessageKey) : stop.source.origin;
    rows.push(
      <Fragment key="st">
        {field(
          t("personal-assistants.results.stop"),
          <span className="block" data-pa-stop-source={stop.source.origin}>
            {origin} · {at(stop.requestedAt)}
            <span className="block text-caption/[inherit] text-subtle">
              {stop.recipient?.sessionId ? <>{t("personal-assistants.results.stopTo")} <AgentName host={host} sessionId={stop.recipient.sessionId} /></> : t("personal-assistants.results.stopNoDirector")}
            </span>
          </span>,
          "stop",
        )}
      </Fragment>,
    );
  }
  const receipt = caps.stops ? r.stopReceipt : undefined;
  if (receipt) {
    rows.push(
      <Fragment key="sr">
        {field(
          t("personal-assistants.results.receipt"),
          <span className="block" data-pa-stop-receipt={receipt.outcome}>
            <span className={receipt.outcome === "stopped" ? "" : "text-warn"}>{t(receipt.outcome === "stopped" ? "personal-assistants.results.receiptStopped" : "personal-assistants.results.receiptPartly")}</span>
            {receipt.acknowledgedAt && <span className="text-caption/[inherit] text-subtle"> · {at(receipt.acknowledgedAt)}</span>}
            {receipt.detail && <span className="mt-0.5 block text-meta/[inherit] text-muted">{receipt.detail}</span>}
          </span>,
          "receipt",
        )}
      </Fragment>,
    );
  }
  return <>{rows}</>;
}

// A command a runtime safety check stopped under full access (claude-safety-grants, cutex
// docs/SAFETY-GRANTS.md), in its agent's timeline: an owner notice (origin system, systemKind
// safetyBlock) that counts in 需要你 until the owner decides. While blocked it is a card with the
// agent, the exact command (monospace, wrapped), Claude Code's own reason, the grant rule and
// 批准一次 / 不批准; once decided a quiet row that says what happened (批准一次 → used / expired, or
// 未批准). The agent never waited for it: its turn went on (or ended) when the check declined.
// A newer cutex (safety-grant-delivery) names the grant's approval notice: the granted line says
// 「已批准一次，等待当前工具返回后送达 · 最晚 HH:MM 前有效」, then 「已送达 · 有效至 HH:MM」 (lib/safetyGrantNotice).
import { ICONS, Icon } from "@cutex-desktop/ui-icons";
import type { OwnerNotification, SafetyBlock } from "@cutex-desktop/protocol";
import { useI18n, type MessageKey } from "../i18n";
import { safetyBlockState } from "../lib/ownerNotify";
import { isStaleSafetyBlock, knownBlockState, staleBlockGrantable } from "../../../shared/ownerNotify";
import { knownOr } from "../lib/unknownCode";
import { useSafetyDecision } from "./ownerNoteActs";
import { formatAbsolute, formatAt, formatWhen, useClock } from "../lib/time";
import { grantNoticeOf } from "../lib/safetyGrantNotice";
import { agentState, useApp } from "../store";
import { convSidebarOf, useConvScope } from "../lib/conversationScope";
import { rowsOf } from "../lib/viewHost";
import { ClampBox } from "./ClampBox";
import { SystemAvatar } from "./SystemAvatar";
import { Tag } from "./Tag";
import { EntityMention } from "./EntityIcon";
import { tNodes } from "../lib/textNodes";

/** `hostId`: the agent's host; the decision goes there (components/OwnerNotifyCard). */
export function SafetyBlockCard({ record: r, block, hostId }: { record: OwnerNotification; block: SafetyBlock; hostId: string }) {
  const { t, locale } = useI18n();
  const now = useClock();
  const conv = useConvScope();
  const agentName = useApp((s) => rowsOf(s.sidebar, convSidebarOf(conv, s)).find((x) => x.cutexSessionId === r.agentId)?.displayName ?? r.agentName ?? r.agentId);
  // 批准一次 / 不批准 and the warning when the agent was not told (components/ownerNoteActs, shared with the composer panel).
  const { busy, decide, noticeWarning } = useSafetyDecision(r, hostId);
  // The grant notice's ledger record (read = in context with evidence), when cutex names one.
  const ledgerNotice = useApp((s) => (block.noticeInputId ? agentState(s.inputs, hostId, r.agentId)?.records.get(block.noticeInputId) ?? null : null));
  const state = safetyBlockState(block, now);
  // safety-block-stale: cutex found the block no longer needs the owner (the agent moved on, a newer block, …): a
  // quiet row 「已过时 · 原因」; 批准一次 stays only for the reasons cutex still grants (turnMovedOn, aged).
  const stale = isStaleSafetyBlock({ safetyBlock: block });
  const staleGrant = stale && staleBlockGrantable(block);
  const open = state === "blocked" && !stale;
  const created = Date.parse(r.createdAt) / 1000;
  const minutes = Math.max(1, Math.round(block.grantSeconds / 60));
  const expires = block.expiresAt ? Date.parse(block.expiresAt) / 1000 : NaN;

  // A state this app does not know (shown with its code): no decision is offered, and no check mark.
  const StateIcon = state === "dismissed" || stale ? ICONS.denied : open || !knownBlockState(state) ? ICONS.insecure : ICONS.secure;
  // safety-grant-delivery: a newer cutex names the grant's notice; its delivery replaces the plain 「{time} 前有效」.
  const notice = grantNoticeOf({ ...block, state }, ledgerNotice);
  const at = (iso: string | null) => (iso && Number.isFinite(Date.parse(iso)) ? formatAt(Date.parse(iso) / 1000, now) : "");
  const noticeTime = notice ? at(notice.until) : "";
  const stateLine = stale
    ? `${t("safetyBlock.stale.label")} · ${knownOr(t, "safetyBlock.stale", block.staleReason ?? "", "safetyBlock.stale.other")}`
    : notice?.kind === "waiting"
      ? noticeTime ? `${t("safetyBlock.notice.waiting")} · ${t("safetyBlock.notice.cap", { time: noticeTime })}` : t("safetyBlock.notice.waiting")
      : notice?.kind === "read"
        ? t("safetyBlock.notice.read", { time: noticeTime })
        : state === "granted"
          ? t("safetyBlock.state.granted", { time: Number.isFinite(expires) ? formatAbsolute(expires) : "" })
          : knownOr(t, "safetyBlock.state", state, "safetyBlock.state.other");
  const stateHint = notice?.kind === "waiting" ? t("safetyBlock.notice.waitingHint", { minutes, time: noticeTime }) : notice?.kind === "read" ? t("safetyBlock.notice.readHint", { time: noticeTime }) : undefined;

  return (
    <div
      tabIndex={-1}
      data-owner-note={r.notificationId}
      data-owner-note-host={hostId}
      data-origin="system"
      data-safety-block={block.blockId}
      data-safety-state={stale ? "stale" : state}
      data-safety-stale={stale ? (block.staleReason ?? "") : undefined}
      data-note-look={open ? "card" : "row"}
      className={open ? "my-3 rounded-xl border border-warn/40 bg-warn/5 px-3.5 py-2.5" : "my-2 border-l-2 border-border py-0.5 pl-3"}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
        <SystemAvatar kind="cutex" size={open ? 16 : 14} />
        <span className={open ? "font-medium text-foreground" : "text-muted"}>{t("system.cutex")}</span>
        <span className="min-w-0 truncate text-muted">{tNodes(t, "ownerNotify.aboutAgent", { name: <EntityMention entity={{ kind: "agent", id: r.agentId, name: agentName }}>{agentName}</EntityMention> })}</span>
        {open ? (
          <Tag tone="attention">{t("safetyBlock.badge")}</Tag>
        ) : (
          <span className="text-subtle">· {t("safetyBlock.badge")}</span>
        )}
        <span className="text-subtle" title={Number.isFinite(created) ? formatAbsolute(created) : undefined}>
          · {Number.isFinite(created) ? formatWhen(created, now, locale) : ""}
        </span>
        <span className={`ml-auto flex shrink-0 items-center gap-1 ${state === "granted" || state === "used" ? "text-ok-text" : "text-subtle"}`} title={stateHint} data-grant-notice={notice?.kind}>
          <StateIcon size={13} aria-hidden />
          {stateLine}
        </span>
      </div>
      {noticeWarning && (
        <div role="alert" data-safety-warning="" className="mt-0.5 text-meta/[inherit] text-warn">
          {noticeWarning}
        </div>
      )}
      {open && <div className="mt-1.5 text-ui/[inherit]">{t("safetyBlock.lead", { tool: block.toolName })}</div>}
      <ClampBox lines={open ? 10 : 3} resetKey={block.blockId} className={open ? "mt-1.5" : "mt-0.5"}>
        <pre data-safety-command="" className={`font-mono whitespace-pre-wrap break-all rounded-lg bg-surface-2/70 px-2.5 py-1.5 ${open ? "text-ui/[inherit] text-foreground" : "text-meta/[inherit] text-muted"}`}>
          {block.command}
        </pre>
      </ClampBox>
      {stale && (
        <div data-safety-stale-actions="" className="mt-0.5 flex flex-wrap items-center gap-x-2 text-meta/[inherit]">
          {staleGrant && (
            <button data-note-reply="" onClick={() => void decide("grant")} disabled={!!busy} title={t("safetyBlock.stale.grantHint", { minutes })} className="rounded px-1 -mx-1 text-accent hover:underline disabled:opacity-50">
              {busy === "grant" ? t("safetyBlock.granting") : t("safetyBlock.stale.grant")}
            </button>
          )}
          <button onClick={() => void decide("dismiss")} disabled={!!busy} title={t("safetyBlock.stale.closeHint")} className="rounded px-1 -mx-1 text-muted hover:text-foreground hover:underline disabled:opacity-50">
            {t("safetyBlock.stale.close")}
          </button>
        </div>
      )}
      {open && (
        <>
          {block.reason && (
            <div className="mt-1.5 text-ui/[inherit] text-muted">
              <span className="text-subtle">{t("safetyBlock.reason")}</span> <span className="break-words">{block.reason}</span>
            </div>
          )}
          <div className="mt-1 text-meta/[inherit] text-subtle">{t("safetyBlock.rule", { minutes })}</div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <button
              data-note-reply=""
              onClick={() => void decide("grant")}
              disabled={!!busy}
              className="flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-xs text-on-accent hover:bg-accent/90 disabled:opacity-50"
            >
              <Icon name="checked" />
              {busy === "grant" ? t("safetyBlock.granting") : t("safetyBlock.grant")}
            </button>
            <button
              onClick={() => void decide("dismiss")}
              disabled={!!busy}
              className="flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs hover:bg-surface-2 disabled:opacity-50"
            >
              <Icon name="close" />
              {t("safetyBlock.dismiss")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

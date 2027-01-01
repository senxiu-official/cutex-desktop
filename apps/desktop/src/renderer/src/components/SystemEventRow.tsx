// cutex's own events as a short tip (owner 2026-12-09: 「Message Type: ALARM Payload: [定时任务] 原定时间：…（UTC）。检查
// remote 的 ifm…」): the kind, one line of what it is about and the time it was due in local time — 「⏰ 定时任务 · 检查
// remote 的 IFM · 原定 05:23」 — opening to the full text and, on demand, the original as cutex sent it. Parsing:
// @cutex-desktop/cutex-client/systemEvents (shared with Waveline). In a personal assistant's chat it is a centred grey tip;
// in an agent's timeline a one-line row like the other incoming rows.
import { useState } from "react";
import type { SystemEventTip } from "@cutex-desktop/cutex-client/systemEvents";
import { Icon } from "@cutex-desktop/ui-icons";
import { EVENT_ICONS } from "../lib/eventIcons";
import { useI18n } from "../i18n";
import { usePaChat } from "../lib/paChatContext";
import { chatExactAt, chatLabelAt, useChatTimeOptions } from "../lib/chatTimes";
import { SYSTEM_TIP_KIND, systemTipSummary } from "../lib/systemNoticeTexts";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";
import { MESSAGE_BUBBLE_WIDTH } from "../lib/bubbleStyle";
import { ScriptText } from "./ScriptText";

/**
 * The shell every localized cutex system row shares (owner 2026-12-09; agent-language contract 2026-12-14): an icon, a
 * one-line summary in the owner's interface language, opening to the details and, behind 显示原文, the text exactly as the
 * agent received it (`raw`; null or the same as the details: no such button). Author words inside stay as written.
 */
export function SystemTipShell({ kind, label, icon, summary, exactTitle, details, detailsText, raw, onContextMenu }: {
  kind: string; label: string; icon: keyof typeof EVENT_ICONS; summary: string; exactTitle?: string;
  details: React.ReactNode; /** The details as plain text (no 原文 button when `raw` says the same). */ detailsText: string;
  raw: string | null; onContextMenu?: React.MouseEventHandler;
}) {
  const { t } = useI18n();
  const chat = usePaChat();
  const userToggle = useUserLayoutToggle();
  const [open, setOpen] = useState(false);
  const [original, setOriginal] = useState(false);
  const Glyph = EVENT_ICONS[icon];
  const hasRaw = raw !== null && raw.trim() !== "" && raw.trim() !== detailsText.trim();
  return (
    <div className={`my-1 min-w-0 max-w-full ${chat ? "flex flex-col items-center" : ""}`} onContextMenu={onContextMenu} data-system-tip={kind}>
      <button type="button" onClick={() => userToggle(() => setOpen(!open))} aria-expanded={open} title={exactTitle}
        className={chat
          ? "flex min-w-0 max-w-[88%] items-center gap-1.5 rounded-full bg-surface-2/60 px-2.5 py-0.5 text-caption text-subtle hover:text-muted"
          : "flex w-full min-w-0 max-w-full items-center gap-1.5 overflow-hidden rounded-md text-left text-xs text-subtle hover:text-muted"}>
        {/* Named only when the summary does not already start with it (a reader would hear it twice). */}
        <span {...(summary.startsWith(label) ? { "aria-hidden": true } : { role: "img", "aria-label": label })} className="flex w-3.5 shrink-0 justify-center"><Glyph size={14} aria-hidden data-event-icon={icon} /></span>
        <span className="min-w-0 truncate" data-testid="system-tip-summary">{summary}</span>
        <Icon name={open ? "expand" : "collapsed"} size="xs" className={chat ? "shrink-0" : "ml-auto shrink-0"} />
      </button>
      {open && (
        <div className={`selectable mt-1 ${chat ? "" : "ml-6"} ${MESSAGE_BUBBLE_WIDTH} rounded-2xl border border-dashed border-border px-4 py-2 text-xs text-muted`} data-testid="system-tip-body">
          <div className="whitespace-pre-wrap">{original && raw !== null ? <ScriptText text={raw} /> : details}</div>
          {hasRaw && (
            <button type="button" onClick={() => setOriginal(!original)} aria-expanded={original} className="mt-1.5 text-caption text-subtle underline-offset-2 hover:text-foreground hover:underline" data-testid="system-tip-original">
              {t(original ? "systemTip.hideRaw" : "systemTip.showRaw")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function SystemEventRow({ tip, raw, onContextMenu }: { tip: SystemEventTip; raw: string; onContextMenu?: React.MouseEventHandler }) {
  const { t } = useI18n();
  const options = useChatTimeOptions();
  const kind = SYSTEM_TIP_KIND[tip.kind];
  const due = tip.scheduledAt ? Date.parse(tip.scheduledAt) / 1000 : null;
  const body = tip.body || raw;
  return <SystemTipShell kind={tip.kind} label={t(kind.label)} icon={kind.icon} summary={systemTipSummary(t, tip, (at) => chatLabelAt(at, options))} exactTitle={due !== null ? chatExactAt(due, options) : undefined}
    details={<ScriptText text={body} />} detailsText={body} raw={raw} onContextMenu={onContextMenu} />;
}

/** cutex held a message back for maintenance (agent-language contract batch 2): one quiet line under its row. */
export function MaintenanceDelayNote({ minutes }: { minutes: number }) {
  const { t } = useI18n();
  return <div className="-mt-0.5 mb-1 min-w-0 pl-6 text-caption text-subtle" data-maintenance-delayed={minutes}>{t("systemTip.maintenanceDelayed", { n: minutes })}</div>;
}

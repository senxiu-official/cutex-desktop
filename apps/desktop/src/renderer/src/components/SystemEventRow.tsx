// cutex's own events as a short tip (owner 2026-12-09: 「Message Type: ALARM Payload: [定时任务] 原定时间：…（UTC）。检查
// remote 的 ifm…」): the kind, one line of what it is about and the time it was due in local time — 「⏰ 定时任务 · 检查
// remote 的 IFM · 原定 05:23」 — opening to the full text and, on demand, the original as cutex sent it. Parsing:
// @cutex-desktop/cutex-client/systemEvents (shared with Waveline). In a personal assistant's chat it is a centred grey tip;
// in an agent's timeline a one-line row like the other incoming rows.
import { useState } from "react";
import type { SystemEventTip } from "@cutex-desktop/cutex-client/systemEvents";
import { Icon } from "@cutex-desktop/ui-icons";
import { EVENT_ICONS } from "../lib/eventIcons";
import { useI18n, type MessageKey } from "../i18n";
import { usePaChat } from "../lib/paChatContext";
import { chatExactAt, chatLabelAt, useChatTimeOptions } from "../lib/chatTimes";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";
import { MESSAGE_BUBBLE_WIDTH } from "../lib/bubbleStyle";
import { ScriptText } from "./ScriptText";

const KIND: Record<SystemEventTip["kind"], { label: MessageKey; icon: "alarm" | "systemNotice" | "task" }> = {
  schedule: { label: "systemTip.schedule", icon: "alarm" },
  alarm: { label: "systemTip.alarm", icon: "alarm" },
  notice: { label: "systemTip.notice", icon: "systemNotice" },
  job: { label: "systemTip.job", icon: "task" },
};

/** cutex's job status words (agent_bus/job_completion.rs); another one shows as cutex wrote it. */
const JOB_STATUS: Readonly<Record<string, MessageKey>> = {
  completed: "systemTip.jobStatus.completed",
  exited: "systemTip.jobStatus.exited",
  failed: "systemTip.jobStatus.failed",
  cancelled: "systemTip.jobStatus.cancelled",
  interrupted: "systemTip.jobStatus.interrupted",
  "launch outcome unknown": "systemTip.jobStatus.launchUnknown",
};

export function SystemEventRow({ tip, raw, onContextMenu }: { tip: SystemEventTip; raw: string; onContextMenu?: React.MouseEventHandler }) {
  const { t } = useI18n();
  const chat = usePaChat();
  const userToggle = useUserLayoutToggle();
  const options = useChatTimeOptions();
  const [open, setOpen] = useState(false);
  const [original, setOriginal] = useState(false);
  const kind = KIND[tip.kind];
  const Glyph = EVENT_ICONS[kind.icon];
  const due = tip.scheduledAt ? Date.parse(tip.scheduledAt) / 1000 : null;
  const status = tip.status ? (Object.prototype.hasOwnProperty.call(JOB_STATUS, tip.status) ? t(JOB_STATUS[tip.status]!) : tip.status) : null;
  const parts = [t(kind.label), tip.title || status || null, tip.title && status ? status : null, due !== null ? t("systemTip.due", { time: chatLabelAt(due, options) }) : null].filter(Boolean) as string[];
  const body = tip.body || raw;
  return (
    <div className={`my-1 min-w-0 max-w-full ${chat ? "flex flex-col items-center" : ""}`} onContextMenu={onContextMenu} data-system-tip={tip.kind}>
      <button type="button" onClick={() => userToggle(() => setOpen(!open))} aria-expanded={open}
        title={due !== null ? chatExactAt(due, options) : undefined}
        className={chat
          ? "flex min-w-0 max-w-[88%] items-center gap-1.5 rounded-full bg-surface-2/60 px-2.5 py-0.5 text-caption text-subtle hover:text-muted"
          : "flex w-full min-w-0 max-w-full items-center gap-1.5 overflow-hidden rounded-md text-left text-xs text-subtle hover:text-muted"}>
        <span role="img" aria-label={t(kind.label)} className="flex w-3.5 shrink-0 justify-center"><Glyph size={14} aria-hidden data-event-icon={kind.icon} /></span>
        <span className="min-w-0 truncate" data-testid="system-tip-summary">{parts.join(" · ")}</span>
        <Icon name={open ? "expand" : "collapsed"} size="xs" className={chat ? "shrink-0" : "ml-auto shrink-0"} />
      </button>
      {open && (
        <div className={`selectable mt-1 ${chat ? "" : "ml-6"} ${MESSAGE_BUBBLE_WIDTH} rounded-2xl border border-dashed border-border px-4 py-2 text-xs text-muted`} data-testid="system-tip-body">
          <div className="whitespace-pre-wrap"><ScriptText text={original ? raw : body} /></div>
          {raw !== body && (
            <button type="button" onClick={() => setOriginal(!original)} className="mt-1.5 text-caption text-subtle underline-offset-2 hover:text-foreground hover:underline" data-testid="system-tip-original">
              {t(original ? "systemTip.hideRaw" : "systemTip.showRaw")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

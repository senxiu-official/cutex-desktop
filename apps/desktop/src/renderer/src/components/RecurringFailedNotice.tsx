// A 定期任务 run that could not be submitted (cutex owner notice `systemKind: assistantRecurringFailed` with
// `recurringHealth`; owner 2026-12-03): one line in the current language — 「小爱的定期任务「项目状态」这次没能提交」 — the
// reason from the cause code (unknown codes: the general line), 「本次未提交，下次按计划运行」, the run / revision / cause code
// under 详情, and 打开定期任务 (the assistant's 定期任务 tab). The task's name: a Director-coordination template's task
// (项目状态 …) or the first line of the assistant's own schedule's message (read once per assistant); unknown: a short
// id. Nothing here decides anything about the run.
import { useEffect, useState } from "react";
import { recurringCauseWords } from "../lib/unknownCode";
import { Icon as UiIcon } from "@cutex-desktop/ui-icons";
import type { OwnerNotification, RecurringHealth } from "@cutex-desktop/protocol";
import { useI18n, type MessageKey } from "../i18n";
import { EVENT_ICONS } from "../lib/eventIcons";
import { hostApi } from "../lib/hostLists";
import { openPaSurface } from "../lib/paOpen";
import { usePa } from "../lib/personalAssistantStore";
import { formatAbsolute } from "../lib/time";
import { PA_RECURRING_FEATURE, RECURRING_FAILED_KIND, recurringCause, recurringScheduleId, shortScheduleId, type PaOwnSchedule, type PaTemplate } from "../../../shared/personalAssistants";

/** The notice reads as a structured recurring failure (else: its text). */
export function recurringFailureOf(r: OwnerNotification): RecurringHealth | null {
  return r.systemKind === RECURRING_FAILED_KIND && r.recurringHealth?.event === "failed" ? r.recurringHealth : null;
}

interface ScheduleLists { templates: PaTemplate[]; own: PaOwnSchedule[] }
// The assistant's schedules, read once per host + assistant while the app runs (a name, not live state).
const scheduleReads = new Map<string, Promise<ScheduleLists>>();
function readSchedules(hostId: string, assistantId: string, sessionId: string | null): Promise<ScheduleLists> {
  const key = JSON.stringify([hostId, assistantId]);
  let p = scheduleReads.get(key);
  if (!p) {
    const api = hostApi(hostId);
    const none = <T,>(): T[] => [];
    p = Promise.all([
      api.paTemplates(assistantId, { limit: 100 }).then((page) => page.items, none<PaTemplate>),
      sessionId && api.paOwnSchedules ? api.paOwnSchedules(sessionId, { limit: 100 }).then((page) => page.items, none<PaOwnSchedule>) : Promise.resolve(none<PaOwnSchedule>()),
    ]).then(([templates, own]) => {
      if (!templates.length && !own.length) scheduleReads.delete(key);
      return { templates, own };
    });
    scheduleReads.set(key, p);
  }
  return p;
}
/** The first line of an own schedule's message, short. */
function firstLine(message: string): string {
  const line = message.split("\n").map((x) => x.trim()).find(Boolean) ?? "";
  return line.length > 24 ? `${line.slice(0, 24)}…` : line;
}
/** Tests: forget what was read. */
export function resetRecurringTemplateNames(): void {
  scheduleReads.clear();
}

export function RecurringFailedBody({ record, health, hostId, assistantName, features, card }: {
  record: OwnerNotification; health: RecurringHealth; hostId: string; assistantName: string; features: ReadonlySet<string>; card: boolean;
}) {
  const { t, locale } = useI18n();
  const scheduleId = recurringScheduleId(health.sourceKey);
  const session = health.session ?? record.agentId;
  const assistant = usePa((s) => s.byHost[hostId]?.assistants.find((a) => a.sessionId === session) ?? null);
  const recurring = features.has(PA_RECURRING_FEATURE);
  const [taskName, setTaskName] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!assistant || !scheduleId || !recurring) return;
    let live = true;
    void readSchedules(hostId, assistant.id, assistant.sessionId ?? null).then(({ templates, own }) => {
      if (!live) return;
      const task = templates.find((x) => x.id === scheduleId)?.template?.task;
      if (typeof task === "string" && task) {
        const key = `personal-assistants.templates.task.${task}` as MessageKey;
        const name = t(key);
        setTaskName(name === key ? task : name);
        return;
      }
      const mine = own.find((x) => x.id === scheduleId);
      if (mine && firstLine(mine.message)) setTaskName(firstLine(mine.message));
    });
    return () => { live = false; };
  }, [hostId, assistant, scheduleId, recurring, t]);
  const task = taskName ?? (scheduleId ? shortScheduleId(scheduleId) : health.sourceKey);
  const Icon = EVENT_ICONS.alarm;
  const at = health.at ? Date.parse(health.at) / 1000 : NaN;
  const fact = (label: string, value: string, mono = false) => (
    <div className="flex min-w-0 gap-2"><dt className="shrink-0 text-subtle">{label}</dt><dd className={`min-w-0 break-all ${mono ? "font-mono" : ""}`}>{value}</dd></div>
  );
  return (
    <div className={card ? "mt-1.5" : "mt-0.5"} data-recurring-failed={scheduleId ?? health.sourceKey} lang={locale}>
      <p className={`flex items-start gap-1.5 ${card ? "text-title/[inherit] text-foreground" : "text-ui/[inherit] text-foreground"}`}>
        <Icon size={card ? 16 : 14} aria-hidden className="mt-[0.2em] shrink-0 text-warn" />
        <span className="min-w-0">{t("personal-assistants.recurringFailed.title", { assistant: assistantName, task })}</span>
      </p>
      <p className="mt-0.5 text-ui/[inherit] text-muted" data-recurring-cause={recurringCause(health.cause)}>{recurringCauseWords(t, health.cause)}</p>
      <p className="mt-0.5 text-meta/[inherit] text-subtle">{t("personal-assistants.recurringFailed.next")}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
        {assistant && scheduleId && recurring && (
          <button type="button" className="press flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 hover:bg-surface-2" data-note-open-template={scheduleId}
            onClick={() => openPaSurface("main", { host: hostId, id: assistant.id, tab: "templates", template: scheduleId })}>
            <UiIcon name="alarm" size="xs" />
            {t("personal-assistants.notice.openTemplate")}
          </button>
        )}
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="press flex items-center gap-0.5 rounded-md px-1 py-0.5 text-subtle hover:text-foreground" data-recurring-details-toggle="">
          <UiIcon name={open ? "expand" : "collapsed"} size="xs" />
          {t("personal-assistants.recurringFailed.details")}
        </button>
      </div>
      {open && (
        <dl className="mt-1 space-y-0.5 rounded-lg bg-surface-2/60 px-2.5 py-1.5 text-meta/[inherit]" data-recurring-details="">
          {health.runId && fact(t("personal-assistants.recurringFailed.run"), health.runId, true)}
          {health.sourceRevision !== null && fact(t("personal-assistants.recurringFailed.revision"), String(health.sourceRevision))}
          {health.cause && fact(t("personal-assistants.recurringFailed.code"), health.cause, true)}
          {Number.isFinite(at) && fact(t("personal-assistants.recurringFailed.at"), formatAbsolute(at))}
        </dl>
      )}
    </div>
  );
}

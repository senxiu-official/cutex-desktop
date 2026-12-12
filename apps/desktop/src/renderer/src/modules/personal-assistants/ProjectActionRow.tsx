// timeline.tool for the assistant's project creation (r307, ./projectActionTool): one line — 新项目 · its state, and
// once built the Director, whether its runtime started and whether the first task is in its inbox. A blocked
// execution says so with cutex's code (owner 2026-11-30: refusals shown plainly).
// A createProject call with a first task is the request the assistant sent its new Director (owner 2026-12-05
// 「发出请求时看不见」): it stands outside the folded tool group, and under the line a card says to whom, what (two lines)
// and the request's live state (the assistant's requests in lib/personalAssistantStore), tagged #request like the
// Director's answers below it (./RequestUpdateRow).
import { FolderPlus } from "lucide-react";
import { withCode } from "../../lib/unknownCode";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n, type MessageKey } from "../../i18n";
import type { RawItem } from "../../lib/timeline";
import { refusalKey } from "../../lib/paProjectCreation";
import { useConvHost } from "../../lib/conversationScope";
import { ProjectRef, Who } from "../../components/Parties";
import { Tag, type TagTone } from "../../components/Tag";
import { TimelineRowFallback } from "../TimelineRowFallback";
import { firstTaskOfTool, projectActionOfTool, type FirstTask } from "./projectActionTool";
import type { ProjectActionStatus } from "../../lib/paProjectCreation";
import { usePa } from "../../lib/personalAssistantStore";
import type { PaRequest } from "../../../../shared/personalAssistants";
import { taskTag } from "../../lib/tasks";
import { REQUEST_STATE_TAG } from "./requestNoticeModel";

const STATE: Record<string, [MessageKey, TagTone]> = {
  approvalRequired: ["personal-assistants.projectAction.approvalRequired", "attention"],
  approved: ["personal-assistants.projectAction.approved", "accent"],
  denied: ["personal-assistants.projectAction.denied", "neutral"],
  expired: ["personal-assistants.projectAction.expired", "neutral"],
  completed: ["personal-assistants.projectAction.completed", "ok"],
  notFound: ["personal-assistants.projectAction.notFound", "neutral"],
};
const FIRST_TASK: Record<string, MessageKey> = {
  notRequested: "personal-assistants.projectAction.task.notRequested",
  pending: "personal-assistants.projectAction.task.pending",
  queued: "personal-assistants.projectAction.task.queued",
};

export function ProjectActionRow({ item, sessionId }: { item: RawItem; sessionId: string }) {
  const status = projectActionOfTool(item);
  const task = firstTaskOfTool(item);
  if (!status) return <TimelineRowFallback />;
  if (!task) return <ProjectActionLine status={status} />;
  return <FirstTaskRequest status={status} task={task} sessionId={sessionId} />;
}

function FirstTaskRequest({ status, task, sessionId }: { status: ProjectActionStatus; task: FirstTask; sessionId: string }) {
  const host = useConvHost();
  const projectId = status.projectRef?.projectId ?? null;
  // The request itself once cutex queued it: by its id, else the project's request with the same text.
  const live = usePa((s) => {
    const h = s.byHost[host];
    const a = h?.assistants.find((x) => x.sessionId === sessionId);
    const list = a ? h!.requests[a.id] : undefined;
    return list?.find((r) => (task.requestId ? r.id === task.requestId : !!projectId && r.projectId === projectId && r.outcome.trim() === task.text)) ?? null;
  });
  // The call's own result is what it was then (often 等你批准); a queued first task means the project was built since.
  const now = live && status.blocked === null ? { ...status, state: "completed", directorSessionId: live.director.sessionId ?? status.directorSessionId } : status;
  return (
    <div className="my-2 min-w-0 max-w-full" data-pa-first-task-card="">
      <ProjectActionLine status={now} />
      <FirstTaskCard status={now} task={task} live={live} />
    </div>
  );
}

/** Before cutex queued it: what happens to the first task next. */
function pendingKey(status: ProjectActionStatus): MessageKey {
  // No record of the action: whether its first task went out is not known (check the original call), unlike a refused,
  // expired or blocked action, whose task was never sent.
  if (status.blocked === null && status.state === "notFound") return "personal-assistants.firstTask.unconfirmed";
  if (status.blocked !== null || ["denied", "expired"].includes(status.state)) return "personal-assistants.firstTask.notSent";
  if (status.firstTask === "queued") return "personal-assistants.firstTask.sent";
  if (status.state === "approvalRequired") return "personal-assistants.firstTask.afterApproval";
  return "personal-assistants.firstTask.afterCreate";
}

function FirstTaskCard({ status, task, live }: { status: ProjectActionStatus; task: FirstTask; live: PaRequest | null }) {
  const { t } = useI18n();
  const host = useConvHost();
  const requestId = live?.id ?? task.requestId;
  const state = live ? REQUEST_STATE_TAG[live.state] : undefined;
  const director = live?.director.sessionId ?? status.directorSessionId;
  return (
    <div className="mt-1 ml-[19px] min-w-0 max-w-full border-l-2 border-border pl-3 text-xs" data-pa-first-task={requestId ?? ""}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-muted">
        <Icon name="delegation" size="xs" className="shrink-0 text-subtle" />
        <span className="shrink-0">{t("personal-assistants.firstTask.title")}</span>
        <span className="shrink-0 text-subtle">→</span>
        {director ? <Who id={director} name={null} hostId={host} quiet /> : <span>{t("personal-assistants.firstTask.director")}</span>}
        {requestId && <span className="shrink-0 font-medium text-accent tabular-nums" title={requestId}>{taskTag(requestId).label}</span>}
        {state ? (
          <Tag tone={state[1]} data-first-task-state={live!.state}>{t(state[0])}</Tag>
        ) : (
          <span className="text-subtle" data-first-task-pending="">{t(pendingKey(status))}</span>
        )}
      </div>
      <p className="selectable mt-0.5 line-clamp-2 whitespace-pre-wrap text-sm text-foreground" title={task.text}>{task.text}</p>
    </div>
  );
}

function ProjectActionLine({ status }: { status: ProjectActionStatus }) {
  const { t } = useI18n();
  const host = useConvHost();
  const state = STATE[status.state];
  const blockedKey = status.blocked !== null ? refusalKey(status.blocked) : null;
  return (
    <div className="my-1.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted" data-pa-project-action={status.state}>
      <FolderPlus size={13} className="shrink-0 text-subtle" />
      <span className="shrink-0">{t("personal-assistants.projectAction.title")}</span>
      {status.projectRef && <ProjectRef hostId={host} projectId={status.projectRef.projectId} quiet />}
      <Tag tone={status.blocked !== null ? "danger" : (state?.[1] ?? "neutral")} data-pa-project-action-state="">
        {status.blocked !== null ? t("personal-assistants.projectAction.blocked") : state ? t(state[0]) : status.state}
      </Tag>
      {status.blocked !== null && (
        <span className="min-w-0 text-danger" data-pa-project-action-code={status.blocked} title={status.blocked}>
          {blockedKey ? t(blockedKey) : <span className="font-mono">{status.blocked}</span>}
        </span>
      )}
      {status.autoConfirmed && <Tag>{t("personal-assistants.projectAction.auto")}</Tag>}
      {status.outcomeUnknown && <Tag tone="attention">{t("personal-assistants.projectAction.unknown")}</Tag>}
      {status.directorSessionId && (
        <>
          <span className="text-subtle">·</span>
          <Who id={status.directorSessionId} name={null} hostId={host} quiet />
        </>
      )}
      {status.runtime && (
        <span className={status.runtime.status === "blocked" ? "text-danger" : ""} data-pa-project-action-runtime={status.runtime.status} title={status.runtime.code ?? undefined}>
          · {status.runtime.status === "ready" ? t("personal-assistants.projectAction.runtime.ready") : status.runtime.status === "blocked" ? t("personal-assistants.projectAction.runtime.blocked") : withCode(t, t("personal-assistants.projectAction.runtime.other"), status.runtime.status)}
          {status.runtime.status === "blocked" && status.runtime.code && <span className="ml-1 font-mono">{status.runtime.code}</span>}
        </span>
      )}
      {status.firstTask && <span data-pa-project-action-task={status.firstTask}>· {FIRST_TASK[status.firstTask] ? t(FIRST_TASK[status.firstTask]!) : withCode(t, t("personal-assistants.projectAction.task.other"), status.firstTask)}</span>}
    </div>
  );
}

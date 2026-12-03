// timeline.tool for the assistant's project creation (r307, ./projectActionTool): one line — 新项目 · its state, and
// once built the Director, whether its runtime started and whether the first task is in its inbox. A blocked
// execution says so with cutex's code (owner 2026-11-30: refusals shown plainly).
import { FolderPlus } from "lucide-react";
import { useI18n, type MessageKey } from "../../i18n";
import type { RawItem } from "../../lib/timeline";
import { refusalKey } from "../../lib/paProjectCreation";
import { useConvHost } from "../../lib/conversationScope";
import { ProjectRef, Who } from "../../components/Parties";
import { Tag, type TagTone } from "../../components/Tag";
import { TimelineRowFallback } from "../TimelineRowFallback";
import { projectActionOfTool } from "./projectActionTool";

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

export function ProjectActionRow({ item }: { item: RawItem; sessionId: string }) {
  const { t } = useI18n();
  const host = useConvHost();
  const status = projectActionOfTool(item);
  if (!status) return <TimelineRowFallback />;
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
          · {t(status.runtime.status === "ready" ? "personal-assistants.projectAction.runtime.ready" : "personal-assistants.projectAction.runtime.blocked")}
          {status.runtime.status === "blocked" && status.runtime.code && <span className="ml-1 font-mono">{status.runtime.code}</span>}
        </span>
      )}
      {status.firstTask && FIRST_TASK[status.firstTask] && <span data-pa-project-action-task={status.firstTask}>· {t(FIRST_TASK[status.firstTask]!)}</span>}
    </div>
  );
}

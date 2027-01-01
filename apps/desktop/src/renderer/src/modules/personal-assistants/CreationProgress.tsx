// r307 À LA UNE 「新项目进展」 (Alice v2 12-01): what happened to the projects the owner approved — 已批准，正在建 until
// cutex publishes it (this desktop's approvals, lib/paCreationApproved), then its receipt from the owner's
// project-actions list: 已建好 with the Director online or not and whether the first task is in its inbox. A receipt
// that says the creation stopped before publishing (`state: "blocked"`, 39092455) shows its reason.
import { useCallback, useEffect, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { withCode } from "../../lib/unknownCode";
import { useI18n, type MessageKey } from "../../i18n";
import type { PaAssistant } from "../../../../shared/personalAssistants";
import { PA_PROJECT_ACTION_SCHEMA, PA_PROJECT_CREATION_FEATURE } from "../../../../shared/personalAssistants";
import { mergePaProjectActions, type PaProjectAction } from "../../../../shared/personalAssistantsPhase1";
import { hostApi } from "../../lib/hostLists";
import { readActionStatus, refusalKey } from "../../lib/paProjectCreation";
import { useApprovedCreations } from "../../lib/paCreationApproved";
import { ProjectRef, Who } from "../../components/Parties";
import { CountBadge, Tag, type TagTone } from "../../components/Tag";
import { usePaTick, useVisiblePoll, type PaHost } from "./paHooks";
import { Section } from "./ShelfToday";

const SHOWN = 5;
const RECENT_MS = 7 * 24 * 3600 * 1000;
/** Pages read at most (newest first; the last 7 days fit in far fewer). */
const PAGES = 3;

interface Row {
  key: string;
  projectId: string;
  name: string | null;
  state: "building" | "built" | "blocked" | "failed" | "unresolved" | string;
  reason: string | null;
  directorSessionId: string | null;
  runtime: { status: string; code: string | null } | null;
  firstTask: string | null;
}

const TONE: Record<string, [MessageKey, TagTone]> = {
  building: ["personal-assistants.projectAction.approved", "accent"],
  built: ["personal-assistants.projectAction.completed", "ok"],
  blocked: ["personal-assistants.projectAction.blocked", "danger"],
  failed: ["personal-assistants.projectAction.failed", "danger"],
  // cutex could not tell whether the project was made: never 「创建失败」 (a retry could make it twice).
  unresolved: ["personal-assistants.projectAction.unknown", "attention"],
};
const TASK: Record<string, MessageKey> = {
  notRequested: "personal-assistants.projectAction.task.notRequested",
  pending: "personal-assistants.projectAction.task.pending",
  queued: "personal-assistants.projectAction.task.queued",
};

/** A createProject receipt as a row (its result is cutex's action receipt, or that receipt's `result` alone). */
function rowOf(item: PaProjectAction): Row {
  const raw = item.result && typeof item.result === "object" ? (item.result as Record<string, unknown>) : {};
  const status = raw.schema === PA_PROJECT_ACTION_SCHEMA ? readActionStatus(raw) : readActionStatus({ schema: PA_PROJECT_ACTION_SCHEMA, actionId: item.actionId, state: item.state, result: raw });
  const state = item.state === "completed" ? "built" : item.state === "blocked" ? "blocked" : item.state === "failed" ? "failed" : item.state === "unresolved" ? "unresolved" : item.state === "pending" ? "building" : item.state;
  return {
    key: item.actionId, projectId: item.projectRef.projectId, name: null, state, reason: item.reason ?? status?.blocked ?? null,
    directorSessionId: status?.directorSessionId ?? null, runtime: status?.runtime ?? null, firstTask: status?.firstTask ?? null,
  };
}

export function CreationProgress({ hostId, host, assistant }: { hostId: string; host: PaHost | undefined; assistant: PaAssistant }) {
  const { t } = useI18n();
  const on = !!host?.featureSet?.has(PA_PROJECT_CREATION_FEATURE);
  const tick = usePaTick(hostId, assistant.id, "projectActions");
  const [items, setItems] = useState<PaProjectAction[]>([]);
  const approved = useApprovedCreations().filter((a) => a.hostId === hostId && a.assistantId === assistant.id);
  const load = useCallback(() => {
    if (!on) return;
    // Pages move while read (39092455): one action can be blocked on one and completed on the next; merged by action.
    void (async () => {
      const all: PaProjectAction[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < PAGES; i++) {
        const page = await hostApi(hostId).paProjectActions(assistant.id, cursor);
        all.push(...page.items);
        cursor = page.nextCursor;
        const oldest = page.items[page.items.length - 1];
        if (!cursor || (oldest && Date.now() - Date.parse(oldest.committedAt) > RECENT_MS)) break;
      }
      setItems(mergePaProjectActions(all));
    })().catch(() => {});
  }, [on, hostId, assistant.id]);
  useEffect(load, [load, tick]);
  const now = Date.now();
  const receipts = items.filter((i) => i.operation === "createProject" && now - Date.parse(i.committedAt) < RECENT_MS);
  const waiting = approved.filter((a) => !receipts.some((r) => r.actionId === a.actionId && r.state !== "pending"));
  // No change event covers the step from approved to published on every host: read again while one is building.
  useVisiblePoll(load, 5000, on && waiting.length > 0);
  if (!on) return null;
  const rows: Row[] = [
    ...waiting.map((a): Row => ({ key: a.actionId, projectId: a.projectId, name: a.name, state: "building", reason: null, directorSessionId: null, runtime: null, firstTask: null })),
    ...receipts.filter((r) => !waiting.some((a) => a.actionId === r.actionId)).map(rowOf),
  ].slice(0, SHOWN);
  if (!rows.length) return null;
  return (
    <Section title={t("personal-assistants.todayView.newProjectsProgress")} count={<CountBadge count={rows.length} tone="accent" />} attr="new-projects-progress">
      <ul className="flex flex-col gap-1 px-3 pb-1.5">
        {rows.map((r) => {
          const tone = TONE[r.state];
          const reasonKey = r.reason ? refusalKey(r.reason) : null;
          return (
            <li key={r.key} className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted" data-pa-create-progress={r.state}>
              <Icon name="projectCreate" className="shrink-0 text-subtle" />
              {r.name ? <span className="font-medium text-foreground">{r.name}</span> : <ProjectRef hostId={hostId} projectId={r.projectId} quiet />}
              <Tag tone={tone?.[1] ?? "neutral"}>{tone ? t(tone[0]) : r.state}</Tag>
              {r.reason && <span className="text-danger" title={r.reason}>{reasonKey ? t(reasonKey) : <span className="font-mono">{r.reason}</span>}</span>}
              {r.directorSessionId && <><span className="text-subtle">·</span><Who id={r.directorSessionId} name={null} hostId={hostId} quiet /></>}
              {r.runtime && (
                <span className={r.runtime.status === "blocked" ? "text-danger" : ""} title={r.runtime.code ?? undefined}>
                  · {r.runtime.status === "ready" ? t("personal-assistants.projectAction.runtime.ready") : r.runtime.status === "blocked" ? t("personal-assistants.projectAction.runtime.blocked") : withCode(t, t("personal-assistants.projectAction.runtime.other"), r.runtime.status)}
                  {r.runtime.status === "blocked" && r.runtime.code && <span className="ml-1 font-mono">{r.runtime.code}</span>}
                </span>
              )}
              {r.firstTask && <span>· {TASK[r.firstTask] ? t(TASK[r.firstTask]!) : withCode(t, t("personal-assistants.projectAction.task.other"), r.firstTask)}</span>}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

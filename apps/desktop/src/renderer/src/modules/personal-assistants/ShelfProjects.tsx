// the 项目 tab — the projects in the assistant's scope, by host. Each row
// (the project view's member-row look): project badge and name, its Director (or 主管空缺), who is online / running there
// now, and what this assistant has waiting / moving there. A row opens the project view; 找主管 and 看请求 sit on the row.
// On r301 hosts the list is the scope's effective projects (first page), elsewhere the stored project set. Scope is
// changed in 权限 (the summary line says how it is made: rules and exceptions). Each row also carries the former page's
// 项目状态 (owner 2026-11-29, folded in from 议程): its Director seat and term, archived, or why it could not be read.
import { useEffect, useMemo, useState } from "react";
import { FolderKanban, ListFilter, MessageSquare } from "lucide-react";
import { useI18n, type MessageKey } from "../../i18n";
import { CountBadge, Tag } from "../../components/Tag";
import { IconBtn } from "../../components/Button";
import { ProjectBadge } from "../../components/ProjectBadge";
import { InfoTip } from "../../components/settings/Form";
import type { PaAgendaProject, PaAssistant, PaProjectRef, PaRequest } from "../../../../shared/personalAssistants";
import { hostApi } from "../../lib/hostLists";
import { localTimeZone } from "../../lib/dateText";
import { hhmm } from "./shelfData";
import { assistantRefs, requestGroup } from "../../lib/personalAssistants";
import { openHostAgent } from "../../lib/hostLists";
import { buildSidebar, type SidebarGroup } from "../../lib/sidebar";
import { sidebarOf, useApp } from "../../store";
import { openProjectViewPane } from "../../lib/sidebarProjectView";
import { phase1 } from "./phase1Api";
import { PA_DEFAULT_ROLE, PA_PROJECT_SCOPE_FEATURE, type PaRole } from "./phase1Contract";
import { projectScopeOf } from "./scopeRules";
import { refKey } from "../../lib/personalAssistants";
import { usePaTick, projectName, type PaHost } from "./paHooks";
import { AgentName } from "./PaMentions";
import { AssistantTag } from "./ShelfToday";
import { tNodes } from "../../lib/textNodes";
import { useSetShelf } from "./shelfModel";
import { ShelfCreatedAgents } from "./ShelfCreatedAgents";

export function ShelfProjects({ hostId, host, hosts, assistant, requests, wide = false }: { hostId: string; host: PaHost | undefined; hosts: readonly PaHost[]; assistant: PaAssistant; requests: readonly PaRequest[]; /** Cards in a grid (a wide Shelf) instead of rows. */ wide?: boolean }) {
  const { t } = useI18n();
  const [scope, setScope] = useState<{ refs: PaProjectRef[]; rules: number; include: number; exclude: number; why: Map<string, string> } | null>(null);
  const [roles, setRoles] = useState<Map<string, PaRole> | null>(null);
  const tick = usePaTick(hostId, assistant.id, "projectScope", "assistant", "scopeRules");
  useEffect(() => {
    let live = true;
    // Why each project is covered (the scope's rule or exception) and its role (范围规则): one place to read both.
    void Promise.all([
      phase1.projectScope(hostId, host?.featureSet, assistant.id).catch(() => null),
      host?.featureSet?.has(PA_PROJECT_SCOPE_FEATURE) ? phase1.projectFolders(hostId).catch(() => null) : Promise.resolve(null),
      phase1.scopeRules(hostId, host?.featureSet, assistant.id).catch(() => null),
    ]).then(([s, folders, rules]) => {
      if (!live) return;
      setRoles(rules ? new Map(rules.effective.map((e) => [refKey(e.ref), e.role])) : null);
      if (!s) return setScope(null);
      const members = (id: string) => folders?.folders.find((f) => f.id === id)?.members ?? [];
      const why = new Map<string, string>();
      for (const p of projectScopeOf(s.rules, s.include, s.exclude, s.effective, members)) {
        const rule = p.why.kind === "rule" ? s.rules.find((r) => r.id === (p.why as { ruleId: string }).ruleId) : null;
        why.set(refKey(p.ref), p.why.kind === "include" ? t("personal-assistants.shelf.projects.whyException")
          : !rule ? ""
          : rule.scope.kind === "all" ? t("personal-assistants.shelf.projects.whyAll")
          : rule.scope.kind === "host" ? t("personal-assistants.shelf.projects.whyHost", { host: hosts.find((h) => h.instanceId === (rule.scope as { instanceId: string }).instanceId)?.label ?? "" })
          : t("personal-assistants.shelf.projects.whyFolder", { name: folders?.folders.find((f) => f.id === (rule.scope as { groupId: string }).groupId)?.name ?? "" }));
      }
      setScope({ refs: s.effective, rules: s.rules.length, include: s.include.length, exclude: s.exclude.length, why });
    });
    return () => { live = false; };
  }, [hostId, assistant.id, host?.featureSet, tick]); // eslint-disable-line react-hooks/exhaustive-deps -- `t` / labels only word it
  // The agenda's 项目状态 (r296), read with the scope: one status per project, shown on its row.
  const [statuses, setStatuses] = useState<{ map: Map<string, PaAgendaProject>; at: number } | null>(null);
  useEffect(() => {
    if (!host?.online || !assistant.sessionId) return;
    let live = true;
    const zone = host.features.readiness ? localTimeZone() : undefined;
    hostApi(hostId).paAgenda(assistant.id, { limit: 50, ...(zone ? { displayTimezone: zone } : {}) }).then(
      (a) => live && setStatuses(a.projects ? { map: new Map(a.projects.map((p) => [refKey(p.projectRef), p])), at: Date.now() } : null),
      () => live && setStatuses(null),
    );
    return () => { live = false; };
  }, [hostId, assistant.id, assistant.sessionId, host?.online, tick]); // eslint-disable-line react-hooks/exhaustive-deps -- host fields read once
  const setShelf = useSetShelf();
  const refs = scope?.refs ?? assistantRefs(assistant);
  const byHost = new Map<string, { where: PaHost | undefined; refs: PaProjectRef[] }>();
  for (const ref of refs) {
    const where = hosts.find((h) => h.instanceId === ref.instanceId) ?? (ref.instanceId === assistant.config.homeInstanceId ? host : undefined);
    const key = where?.hostId ?? ref.instanceId;
    const g = byHost.get(key) ?? { where, refs: [] };
    g.refs.push(ref);
    byHost.set(key, g);
  }
  const summary = scope ? t("personal-assistants.shelf.projects.byRules", { n: refs.length, rules: scope.rules, exceptions: scope.include + scope.exclude }) : t("personal-assistants.shelf.projects.count", { n: refs.length });
  return (
    <div className="h-full overflow-y-auto pb-2" data-pa-scroll="" data-pa-shelf-projects="">
      <div className="flex min-w-0 items-center gap-1.5 px-3 pt-2.5 pb-1.5">
        <span className="min-w-0 truncate text-meta/[inherit] text-muted">{summary}</span>
        <InfoTip>{t("personal-assistants.pscope.info")}</InfoTip>
        {statuses && <span className="shrink-0 text-caption/[inherit] text-subtle" data-pa-status-read="">· {t("personal-assistants.alaune.statusRead", { at: hhmm(statuses.at) })}</span>}
        <span className="flex-1" />
        <button type="button" className="press shrink-0 rounded-sm text-caption/[inherit] text-accent hover:underline" onClick={() => setShelf({ tab: "grants" })} data-pa-shelf-scope="">
          {t("personal-assistants.shelf.projects.change")}
        </button>
      </div>
      {refs.length === 0 ? (
        <div className="flex min-h-[120px] flex-col items-center justify-center gap-1.5 px-6 py-4 text-center">
          <FolderKanban size={18} className="text-subtle" aria-hidden />
          <div className="text-ui/[inherit] text-muted">{t("personal-assistants.shelf.projects.none")}</div>
          <button type="button" className="press mt-0.5 rounded-md border border-border px-2 py-0.5 text-meta/[inherit] text-muted hover:bg-hover" onClick={() => setShelf({ tab: "grants" })}>
            {t("personal-assistants.shelf.projects.change")}
          </button>
        </div>
      ) : (
        [...byHost].map(([key, g]) => <HostGroup key={key} hostKey={key} where={g.where} refs={g.refs} requests={requests} showHost={byHost.size > 1 || g.where?.hostId !== hostId} roles={roles} why={scope?.why ?? null} wide={wide} statuses={statuses?.map ?? null} />)
      )}
      {/* The standalone agents it created (owner 2026-11-30): beside its projects, the other place its work lives. */}
      <ShelfCreatedAgents hostId={hostId} assistant={assistant} wide={wide} />
    </div>
  );
}

/** One host's projects (全部 lists the union of the assistants' this way, `why` naming who covers each). */
export function HostGroup({ hostKey, where, refs, requests, showHost, roles, why, wide, statuses = null, covered = null }: { hostKey: string; where: PaHost | undefined; refs: PaProjectRef[]; requests: readonly PaRequest[]; showHost: boolean; roles: Map<string, PaRole> | null; why: Map<string, string> | null; wide: boolean; statuses?: Map<string, PaAgendaProject> | null; /** 全部: the assistants covering each project. */ covered?: Map<string, { hostId: string; assistant: PaAssistant }[]> | null }) {
  const { t } = useI18n();
  const snapshot = useApp((s) => (where ? sidebarOf(s, where.hostId) : null));
  const groups = useMemo(() => (snapshot && where ? buildSidebar(snapshot, { hostId: where.hostId }).groups : []), [snapshot, where]);
  return (
    <div data-pa-shelf-host={hostKey}>
      {showHost && (
        <div className="flex items-center gap-1.5 px-3 pt-2 pb-1 text-caption/[inherit] font-medium text-subtle">
          {where?.look && <span className="size-1.5 shrink-0 rounded-full" style={{ background: where.look.color }} aria-hidden />}
          <span className="truncate">{where?.label ?? t("personal-assistants.todayView.otherHost")}</span>
          {where && !where.online && <span className="text-warn">· {t("personal-assistants.shelf.projects.offline")}</span>}
        </div>
      )}
      <ul className={wide ? "grid grid-cols-[repeat(auto-fill,minmax(19rem,1fr))] gap-2 px-3 pb-2" : ""} data-pa-shelf-project-grid={wide ? "" : undefined}>
        {refs.map((ref) => <ProjectRow wide={wide} key={`${ref.instanceId}\n${ref.projectId}`} where={where} projectRef={ref} group={groups.find((g) => g.kind === "project" && g.id === ref.projectId)} requests={requests} role={roles ? roles.get(refKey(ref)) ?? PA_DEFAULT_ROLE : null} why={why?.get(refKey(ref)) ?? null} status={statuses?.get(refKey(ref)) ?? null} covered={covered?.get(refKey(ref)) ?? null} />)}
      </ul>
    </div>
  );
}

function ProjectRow({ where, projectRef, group, requests, role, why, wide, status = null, covered = null }: { where: PaHost | undefined; projectRef: PaProjectRef; group: SidebarGroup | undefined; requests: readonly PaRequest[]; role: PaRole | null; why: string | null; wide: boolean; status?: PaAgendaProject | null; covered?: { hostId: string; assistant: PaAssistant }[] | null }) {
  const { t } = useI18n();
  const setShelf = useSetShelf();
  const record = where?.projects.find((p) => p.project_id === projectRef.projectId);
  const director = record?.director_cutex_session_id ?? null;
  const mine = requests.filter((r) => r.projectId === projectRef.projectId && (!r.projectRef || r.projectRef.instanceId === projectRef.instanceId));
  const waiting = mine.filter((r) => requestGroup(r.state) === "decide").length;
  const moving = mine.filter((r) => requestGroup(r.state) === "open").length;
  const online = group ? group.online.filter((r) => r.status !== "unknown").length : 0;
  const running = group ? group.online.filter((r) => r.status === "running").length : 0;
  const open = () => where && openProjectViewPane(where.hostId, projectRef.projectId);
  return (
    <li className={`group/row flex min-w-0 items-center gap-2.5 px-3 py-2 hover:bg-hover ${wide ? "rounded-xl border border-border bg-surface" : "border-t border-border"}`} data-pa-shelf-project={projectRef.projectId}>
      <button type="button" className="press flex min-w-0 flex-1 items-center gap-2.5 text-left" onClick={open} disabled={!where} data-tip={t("personal-assistants.shelf.projects.openView")}>
        <ProjectBadge badge={group?.kind === "project" ? group.badge : projectName(where, projectRef.projectId).slice(0, 2)} color={group?.kind === "project" ? group.color : "#888"} size="md" />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="min-w-0 truncate text-ui/[inherit] font-medium">{projectName(where, projectRef.projectId)}</span>
            {waiting > 0 && <CountBadge count={waiting} tone="attention" title={t("personal-assistants.deskDecide", { n: waiting })} />}
            {moving > 0 && <CountBadge count={moving} tone="accent" title={t("personal-assistants.deskOpen", { n: moving })} />}
          </span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-caption/[inherit] text-subtle">
            {status?.issue ? (
              <span className="truncate text-warn" data-pa-project-issue="">{t("personal-assistants.today.projectIssue", { issue: status.issue })}</span>
            ) : status ? (
              <span className={`truncate ${status.director?.sessionId ? "" : "text-warn"}`} data-pa-project-status="">
                {status.lifecycle === "archived" ? `${t("personal-assistants.today.projectArchived")} · ` : ""}
                {status.director?.sessionId ? <>{tNodes(t, "personal-assistants.shelf.projects.director", { name: <AgentName host={where} sessionId={status.director.sessionId} /> })} · {t("personal-assistants.alaune.term", { n: status.director.epoch })}</> : t("personal-assistants.shelf.projects.noDirector")}
              </span>
            ) : (
              <span className={`truncate ${director ? "" : "text-warn"}`}>{director ? tNodes(t, "personal-assistants.shelf.projects.director", { name: <AgentName host={where} sessionId={director} /> }) : t("personal-assistants.shelf.projects.noDirector")}</span>
            )}
            {group && (online > 0 || running > 0) && (
              <>
                <span aria-hidden>·</span>
                <span className="shrink-0">{t("personal-assistants.shelf.projects.online", { n: online })}</span>
                {running > 0 && <span className="shrink-0 text-accent">· {t("sidebar.runningShort", { count: running })}</span>}
              </>
            )}
          </span>
          {covered && covered.length > 0 && (
            <span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5" data-pa-project-covered="">
              {covered.map((c) => <AssistantTag key={`${c.hostId}:${c.assistant.id}`} hostId={c.hostId} assistant={c.assistant} />)}
            </span>
          )}
          {(role || why) && (
            <span className="mt-1 flex min-w-0 items-center gap-1.5 text-caption/[inherit] text-subtle" data-pa-project-role={role ?? ""}>
              {role && <Tag tone={role === "confirmForYou" ? "attention" : role === "observe" ? "neutral" : "accent"}>{t(`personal-assistants.role.${role}` as MessageKey)}</Tag>}
              {why && <span className="truncate">{why}</span>}
            </span>
          )}
        </span>
      </button>
      <span className="flex shrink-0 items-center gap-0.5 opacity-0 group-hover/row:opacity-100 focus-within:opacity-100">
        <IconBtn size="sm" label={t("personal-assistants.shelf.projects.requests")} onClick={() => setShelf({ tab: "requests", requests: "decide", project: projectRef.projectId })}><ListFilter size={13} /></IconBtn>
        <IconBtn size="sm" label={t("personal-assistants.shelf.projects.findDirector")} disabled={!director || !where} onClick={() => where && director && void openHostAgent(where.hostId, director)}><MessageSquare size={13} /></IconBtn>
      </span>
    </li>
  );
}

// Projects page (DESIGN §4.18): 全部项目, the 新建 form, or one project. A project has pages (project page v2, owner
// 2026-12-03; modules/projects/pages): 概览 · 成员 · 委托 · 成果 · 服务 · 记忆 · 设置 and any other module's tab. The page
// files own their content; this shell owns the project, the page switch, the pickers and dialogs. Membership and
// Director changes live only here, on 成员 (the list + MemberPicker).
import { PROJECT_COLOR_HEX_FEATURE } from "../../lib/projectColors";
import { useProfileScope } from "../../lib/profileScope";
import { PROJECT_PROFILE_ULTRAFAST_FEATURE } from "@cutex-desktop/cutex-client/profileScope";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useArchivedAgents } from "../../lib/useArchivedAgents";
import { displayWidth, isBadgeLabelError, projectBadgeWidth } from "../../lib/badgeWidth";
import { BadgeTextInput } from "../../components/BadgeTextInput";
import type { ProjectSummary } from "@cutex-desktop/protocol";
import { useI18n, type MessageKey } from "../../i18n";
import { openMenuFrom, type MenuEntry } from "../../lib/contextMenu";
import { useSidebarModel } from "../../lib/sidebarView";
import { ExternalAgentsSection, ProjectLinksSection } from "../../components/settings/SecuritySettings";
import { paHostKeys, usePaAgentsVersion } from "../../lib/paNames";
import { archiveKey, basicsKey, runOnce, useActionLabel } from "../../lib/actionProgress";
import { errorDetail } from "../../lib/codeAndMessage";
import { uiFailureCode } from "../../lib/uiFailure";
import { sidebarOf, useApp } from "../../store";
import type { PageParams } from "../slots";
import type { ProjectTabEntry } from "../../lib/projectTabs";
import { useProjectTabs } from "../../lib/projectTabsView";
import { useProjectAddonPages } from "../../lib/projectAddonsView";
import { openProject, openProjectFollow } from "./projectNav";
import { isFollowing, useFollowedParams } from "../../lib/projectFollow";
import { AgentList, type MemberControls } from "../../components/AgentList";
import { ProjectMemorySection } from "../../components/projectMemory/ProjectMemorySection";
import { PageBody, PageFill, PageSections } from "../../components/Page";
import { Banner, Button, ErrorNote, FormFields, InfoTip, Loading, ScopeBaseline, SettingRow, SettingsGroup, Section, Select, TextInput, Toggle } from "../../components/settings/Form";
import { ShellSection } from "../../components/settings/SettingsShell";
import { MEMBER_SETTINGS_FEATURE } from "../../../../shared/memberSettings";
import { ProjectColorButton } from "../../components/ProjectColorPicker";
import { ProjectIconPicker } from "../../components/ProjectIconPicker";
import { projectIcon } from "../../lib/projectIcons";
import { autoBadge, CREATE_ROOT_FEATURE, createProject, createWithFreeId, independentAgents, isProjectIdTakenError, OPTIONAL_DIRECTOR_FEATURE, ProjectDirectoryError, suggestedProjectDir } from "../../lib/projectCreate";
import { useHostHomeOf } from "../../lib/hostHome";
import { ReasonButton } from "../../components/ReasonButton";
import { ProjectRootPrompt } from "../../components/ProjectRootPrompt";
import { btn } from "../../components/Button";
import { firstReason } from "../../lib/disabledReason";
import { ProjectNameHint, projectNameState } from "../../components/ProjectNameHint";
import { withCode } from "../../lib/unknownCode";
import { newProjectActionId } from "../../../../shared/projectMutationAction";
import { setProjectIconOn, useProjectIconDraft, useProjectIcons } from "../../lib/projectIconSync";
import { pickDirectory, useFolderPickBlocked } from "../../lib/remoteMode";
import { workspaceRootErrorCode, workspaceRootErrorKey } from "../../lib/projectRoot";
import { services } from "../app";
import { isTerminalRotation, OWNER_ROTATION_EXISTING_FEATURE, OWNER_ROTATION_FEATURE } from "../../../../shared/directorRotation";
import { DirectorRotationDialog } from "./DirectorRotationDialog";
import { refreshMemberScopes } from "../../lib/memberScopes";
import { MemberPicker, type PickerMode } from "./MemberPicker";
import { ProjectRootEditor } from "./ProjectRootEditor";
import { IdCopy } from "../../components/IdCopy";
import { HostPicker } from "../../components/HostPicker";
import { TargetHostContext, useTargetApi, useTargetFeatures, useTargetHostId, useTargetIsFocus, useTargetIsRemote, useTargetSidebar } from "../../lib/targetHost";
import { rememberCreateHost, useCreateHost, type CreateHost } from "../../lib/useCreateHost";
import { hostKey } from "../../lib/hostKeys";
import { useHostData, useHostScope } from "../../lib/useHostScope";
import { loadProjectRotation, startRotation, useProjectRotation } from "./rotationStore";
import { useHandoffMinutes } from "./rotationPrefs";
import { DirectorPickerRefusal } from "./rotationView";
import { useUiPrefs } from "../../lib/prefs";
import { editProjectRemark } from "../../lib/projectMenus";
import { requestProjectArchive } from "../../lib/projectArchive";
import { openProjectDelete, useProjectDeleteAvailable } from "../../lib/projectDelete";
import { isOwnerFeatures } from "../../../../shared/users";
import type { AgentRow } from "../../lib/sidebar";
import { operatorIds, operatorSupported, setProjectOperator } from "../../lib/projectOperators";
import { captureHostAction } from "../../lib/hostSwitch";
import { EntityMention } from "../../components/EntityIcon";
import { tNodes } from "../../lib/textNodes";
import { AllProjects } from "./AllProjects";
import { noteProjectOpened } from "./recentProjects";
import { useProjectFacts, type HostProjectRef } from "./useProjectFacts";
import { ProjectAssistantsCard } from "../../components/ProjectAssistants";
import { Icon } from "@cutex-desktop/ui-icons";
import { OverviewHeading } from "../../components/OverviewSection";
import { MemberWorktrees } from "./MemberWorktrees";
import { MANAGED_WORKTREES_OWNERSHIP_FEATURE } from "../../lib/worktreeOwnership";
import { DirectorPanel } from "./DirectorPanel";
import { apiFor } from "../../bridge";
import { NewDirectorFields, NewDirectorTask } from "./NewDirectorFields";
import { NewMemberRows } from "./NewMemberRows";
import { memberProblems, MemberStepError, rowMade, runMemberSteps, type MemberDraft, type MemberProblem, type MembersMade } from "./newMembers";
import { DIRECTOR_NEW, DIRECTOR_NONE, directorModel, directorName, initialDirector, pickedAccount, runDirectorSteps, useDirectorAccounts, type NewDirectorDraft } from "./newDirector";
import { errorCode } from "../../lib/transientError";
import { firstTaskOutcomeUnknown, NO_PROGRESS, NewAgentStepError, type NewAgentProgress, type NewAgentStep } from "../../lib/newAgentSteps";
import { HUMAN_AGENT_CLAUDE_FEATURE } from "../../lib/newAgentClaude";
import { ModuleTabBody } from "./pages/ModuleTabBody";
import { AddonPageBody } from "./pages/ProjectAddons";
import { useProjectSlotProps } from "./pages/addonSummary";
import { hasProjectComms } from "../../lib/projectPages";
import { landing, PAGE_COMPONENTS, projectPageTabs, tabId } from "./pages/registry";
import { NARROW_PAGE_WIDTH, type ProjectPageProps } from "./pages/types";
import { useSizeFlags, type Box } from "../../lib/sizeFlags";
import { ProjectMcpCard } from "./ProjectMcp";

/** Pseudo project id for the "new project" form. */
const NEW = "__new__";

function errorText(e: unknown): string {
  return errorDetail(e);
}


/** The 新建 form; multi-host (P1 step 2c): a host picker on top (★ Q10 default), the project and its Director come from / go to that host. */
function NewProject({ fromStart, host }: { fromStart: boolean; host?: string }) {
  const target = useCreateHost(host);
  return (
    <TargetHostContext.Provider value={target.hostId}>
      <FormFields><NewProjectForm key={target.hostId} target={target} fromStart={fromStart} /></FormFields>
    </TargetHostContext.Provider>
  );
}

function NewProjectForm({ target, fromStart }: { target: CreateHost; fromStart: boolean }) {
  const { t } = useI18n();
  const api = useTargetApi();
  const remote = useTargetIsRemote();
  const sidebar = useTargetSidebar();
  const refreshHostSidebar = useApp((s) => s.refreshHostSidebar);
  const features = useTargetFeatures();
  const optional = features.has(OPTIONAL_DIRECTOR_FEATURE);
  // cutex creates a directory that doesn't exist yet (only with create_project, i.e. `optional`).
  const createRoot = optional && features.has(CREATE_ROOT_FEATURE);
  const hostId = target.hostId;
  const hostLabel = target.look?.label ?? hostId;
  const online = target.look?.indicator.status === "online";
  const [name, setName] = useState("");
  const [badge, setBadge] = useState("");
  const [badgeComposing, setBadgeComposing] = useState(false);
  const [color, setColor] = useState<string>("cyan");
  /** 项目图标 (same picker as 项目设置), written to the device-local pref once the project exists. */
  const [icon, setIcon] = useProjectIconDraft(hostId);
  /** The typed / picked folder; null = untouched: the suggestion (cutex-projects/<name> under the host home) applies. */
  const [typedDir, setDir] = useState<string | null>(null);
  /** 不存在就创建 (create_workspace_root), ticked by default. */
  const [createMissing, setCreateMissing] = useState(true);
  const [directorChoice, setDirector] = useState<string | null>(null);
  const director = directorChoice === null || (!optional && directorChoice === DIRECTOR_NEW) ? initialDirector(optional) : directorChoice;
  /** The new Director made here (owner 2026-12-09): account, model and name; created after the project (newDirector). */
  const [draft, setDraft] = useState<NewDirectorDraft>({ account: null, model: "", name: "", task: "" });
  // Steps run serially. Only the first unfinished create can need its original request again.
  type Create = Parameters<typeof api.createAgent>[0];
  const lastCreate = useRef<{ row: string; request: Create } | null>(null);
  const [checkMembers, setCheckMembers] = useState<string | null>(null);
  const firstTask = useRef<{ text: string; id: string } | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const mounted = useRef(false);
  const picker = useRef(0);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; picker.current++; };
  }, []);
  /** Steps already done, kept between attempts: a retry never makes the project or the agent twice. */
  const [made, setMade] = useState<{ project: string | null; steps: NewAgentProgress }>({ project: null, steps: NO_PROGRESS });
  const [failedStep, setFailedStep] = useState<NewAgentStep | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Older cutex: the project exists but its directory could not be set. */
  const [partial, setPartial] = useState<string | null>(null);
  const pickBlocked = useFolderPickBlocked();
  // A real suggested folder instead of an example path (owner 2026-12-09) — only where cutex can create it.
  const home = useHostHomeOf(hostId, createRoot);
  const suggestion = createRoot ? suggestedProjectDir(home, name) : null;
  const dir = typedDir ?? suggestion ?? "";
  // Only agents outside every project can direct one (cutex: director_already_has_active_project).
  const agents = independentAgents(sidebar).map((a) => ({ ...a, entity: { kind: "agent" as const, id: a.value, name: a.label } }));
  const badgeText = badge.trim() || autoBadge(name, projectBadgeWidth(features));
  const newDirector = optional && director === DIRECTOR_NEW;
  /** 成员 (0.3.0 plan batch B): optional rows made after the Director, before its first task (newMembers). */
  const [members, setMembers] = useState<MemberDraft[]>([]);
  const [membersMade, setMembersMade] = useState<MembersMade>({});
  // Members only where the host takes a project without a Director first (the same hosts that offer 新建主管).
  const memberRows = optional ? members : [];
  const accounts = useDirectorAccounts(hostId, features.has(HUMAN_AGENT_CLAUDE_FEATURE), features, newDirector || memberRows.some((m) => m.kind === "new"));
  // An earlier attempt got this far (review P3-1): what exists is locked, a retry does only the remaining steps.
  const projectMade = !!made.project;
  const directorMade = !!made.steps.agent;
  const account = pickedAccount(accounts, draft.account);
  const chosenModel = directorModel(account, draft.model);
  const suggestedName = t("projects.newDirector.defaultName", { project: name.trim() || t("projects.name") });
  const memberSuggested = (n: number) => t("projects.newMember.defaultName", { project: name.trim() || t("projects.name"), row: n });
  // The Director's name counts too, new or existing (review P3-2), and an existing agent joins with its own.
  const agentLabel = (agent: string) => agents.find((a) => a.value === agent)?.label ?? sidebar?.active.find((s) => s.cutexSessionId === agent)?.displayName ?? null;
  const directorTaken = newDirector ? directorName(draft.name, suggestedName) : director !== DIRECTOR_NONE && director !== DIRECTOR_NEW ? agentLabel(director) : null;
  const memberProblem: MemberProblem | undefined = memberProblems(memberRows, accounts, membersMade, memberSuggested, directorTaken ? [directorTaken] : [], agentLabel)[0];
  const membersDone = memberRows.filter((m) => rowMade(membersMade[m.key])).length;
  // Agents in no project not yet picked (as the Director or a member row).
  const memberAgents = agents.filter((a) => a.value !== director && !memberRows.some((m) => m.kind === "existing" && m.agent === a.value));
  // What this host already has under the name (active / archived), while typing (owner 2026-12-09).
  const named = projectNameState(sidebar?.projects, name);
  const nameTaken = !projectMade && named.match.kind === "active";
  // Why 创建 cannot act, with the fix (components/ReasonButton).
  const createReason = firstReason(
    !online && t("hostPicker.unavailable", { host: hostLabel }),
    !name.trim() && t("projects.reason.name"),
    nameTaken && t("projects.reason.nameTaken"),
    (badgeComposing || displayWidth(badge.trim()) > projectBadgeWidth(features)) && t(features.has("project-badge-wide") ? "projects.badgeHintWide" : "projects.badgeHint"),
    !dir.trim() && t("projects.reason.dir"),
    !optional && !director && t("projects.reason.director"),
    newDirector && !account && t(accounts ? "projects.newDirector.reasonAccount" : "projects.newDirector.loading"),
    newDirector && chosenModel.needsModel && t("projects.newDirector.reasonModel", { name: account?.name ?? "" }),
    memberProblem && (memberProblem.kind === "account" ? t(accounts ? "projects.newMember.reasonAccount" : "projects.newDirector.loading", { row: memberProblem.n })
      : memberProblem.kind === "model" ? t("projects.newMember.reasonModel", { row: memberProblem.n, name: memberProblem.account ?? "" })
      : memberProblem.kind === "agent" ? t("projects.newMember.reasonAgent", { row: memberProblem.n })
      : t("projects.newMember.reasonSameName", { row: memberProblem.n })),
  );
  const locked = busy || unconfirmed;
  const nameInput = useRef<HTMLDivElement>(null);
  const create = async () => {
    if (busy || badgeComposing || displayWidth(badge.trim()) > projectBadgeWidth(features)) return;
    setError(null);
    picker.current++;
    setCheckMembers(null);
    setPartial(null);
    setBusy(true);
    setFailedStep(null);
    // useTargetApi may follow the focus: every step of this attempt stays on the form's host.
    const hostApi = apiFor(hostId);
    let checkMessage: string | null = null;
    try {
      const existing = director && director !== DIRECTOR_NEW ? director : null;
      // A project made by an earlier attempt (its Director step failed) is not made again.
      let id = made.project;
      if (!id) {
        // A free id on this host: an archived project of the same name keeps its own (the new one gets `-2` …).
        ({ projectId: id } = await createWithFreeId(
          { listProjects: async () => (await hostApi.sidebar()).projects ?? null, create: (spec) => createProject(hostApi, spec, optional) },
          { id: named.id, presentation: { display_name: name.trim(), badge_label: badgeText, color }, workspaceRoot: dir.trim() || null, director: existing, createDirectory: createRoot && createMissing },
        ));
        if (icon) void setProjectIconOn(hostId, id, icon, () => useApp.getState().notify(t("projects.icon.saveFailed"), "error"));
        rememberCreateHost(hostId);
        setMade({ project: id, steps: NO_PROGRESS });
      }
      const projectId = id;
      const resumed = made.project === id;
      const io = {
        createAgent: async (input: Create, row = "director") => {
          const last = lastCreate.current;
          const request = last?.row === row ? last.request : { ...input, requestId: crypto.randomUUID() };
          try {
            const result = await hostApi.createAgent(request);
            // The client returns HTTP 202 as success. The bridge projects it to a reply without an id.
            if (!result?.cutexSessionId?.trim()) throw new Error(t("projects.createPending"));
            lastCreate.current = null;
            setUnconfirmed(false);
            return result;
          } catch (error) {
            const code = errorCode(error);
            // cutex stores refusals against the id. Only a pending request or lost reply can be replayed.
            const resync = code === "request_outcome_unknown";
            const replay = !resync && (code === "request_in_progress" || firstTaskOutcomeUnknown(error));
            lastCreate.current = replay ? { row, request } : null;
            setUnconfirmed(replay);
            if (resync) {
              // The host permanently marked this request unknown. A name match cannot prove identity.
              setCheckMembers(projectId);
              checkMessage = t("projects.createCheckMembers", { name: request.name, account: request.profile ?? "", error: errorText(error) });
              try { await refreshHostSidebar(hostId); } catch { /* The member page can still be opened to check. */ }
            }
            throw error;
          }
        },
        sidebar: () => hostApi.sidebar(),
        refreshStore: () => refreshHostSidebar(hostId),
        projectMutation: (project: string, expected: { authorityEpoch: number; projectRevision: number }, mutation: Parameters<typeof hostApi.projectMutation>[2]) => hostApi.projectMutation(project, expected, mutation),
        online: (agent: string) => useApp.getState().sessionAction(agent, "cutex/runtime/online", { openVisibleTerminal: false }, hostId),
        submit: async (agent: string, text: string) => {
          if (firstTask.current?.text !== text) firstTask.current = { text, id: crypto.randomUUID() };
          await hostApi.submit(agent, text, "auto", false, { clientUserMessageId: firstTask.current.id, extra: [] });
          setUnconfirmed(false);
        },
      };
      const task = newDirector ? draft.task.trim() : "";
      let agent: string | null = null;
      let steps = resumed ? made.steps : NO_PROGRESS;
      const newDir = newDirector && account ? { projectId, name: directorName(draft.name, suggestedName), profile: account.name, model: chosenModel.send } : null;
      const keepSteps = (p: NewAgentProgress) => { steps = p; setMade({ project: projectId, steps: p }); };
      // Created stopped, made Director, started (newDirector runDirectorSteps); its first task waits for the members.
      if (newDir) agent = await runDirectorSteps(io, newDir, steps, keepSteps);
      // 成员: each row made or added in page order; a retry skips what exists (newMembers runMemberSteps).
      if (memberRows.length) {
        await runMemberSteps(io, { projectId, rows: memberRows, accounts, suggested: memberSuggested }, resumed ? membersMade : {}, setMembersMade);
      }
      // The first task last, so the Director can hand work to the members at once (same message id on a retry).
      if (newDir && task) agent = await runDirectorSteps(io, { ...newDir, task }, steps, keepSteps);
      await refreshHostSidebar(hostId);
      if (!mounted.current) return;
      // With a first task: the Director's conversation (it is at work); without: the project, opened in place.
      if (agent && task) await useApp.getState().openAgent(agent, hostId);
      else openProject(projectId, undefined, hostId);
    } catch (e) {
      const report = (message: string) => {
        if (mounted.current) setError(message);
        else useApp.getState().notify(hostLabel + " · " + name.trim() + " · " + message, "error");
      };
      if (checkMessage) { report(checkMessage); return; }
      if (e instanceof MemberStepError) {
        // The project (and Director) exist; say which member failed (a retry resumes there).
        setFailedStep(e.step === "add" ? "create" : e.step);
        report(t(lastCreate.current ? "projects.newMember.unconfirmed" : e.step === "add" ? "projects.newMember.failedAdd" : e.step === "start" ? "projects.newMember.failedStart" : "projects.newMember.failedCreate", { row: e.n, error: errorText(e.cause) }));
        return;
      }
      if (e instanceof NewAgentStepError) {
        // The project exists; say which Director step failed (a retry resumes there).
        setFailedStep(e.step);
        const unsure = e.step === "message" && firstTaskOutcomeUnknown(e.cause);
        if (e.step === "message") setUnconfirmed(unsure);
        const key = unsure ? "projects.newDirector.taskUnconfirmed"
          : lastCreate.current ? "projects.newDirector.unconfirmed"
          : e.step === "create" ? "projects.newDirector.failedCreate"
          : e.step === "director" ? "projects.newDirector.failedAssign"
          : e.step === "message" ? "projects.newDirector.failedTask" : "projects.newDirector.failedStart";
        report(t(key, { error: errorText(e.cause) }));
        return;
      }
      if (e instanceof ProjectDirectoryError) {
        if (icon) void setProjectIconOn(hostId, e.projectId, icon, () => useApp.getState().notify(t("projects.icon.saveFailed"), "error"));
        await refreshHostSidebar(hostId);
        setPartial(e.projectId);
      }
      // A refused directory (create_project's workspace_root, or the follow-up set_workspace_root).
      const rootError = workspaceRootErrorKey(e);
      report(rootError ? withCode(t, t(rootError), workspaceRootErrorCode(e)) : isBadgeLabelError(e) ? t(features.has("project-badge-wide") ? "projects.badgeHintWide" : "projects.badgeHint") : isProjectIdTakenError(e) ? withCode(t, t("projects.idTaken"), "project_id_already_used") : errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const directorOptions = optional
    ? [{ value: DIRECTOR_NONE, label: t("projects.directorNone") }, { value: DIRECTOR_NEW, label: t("projects.directorNewHere") }, ...agents.filter((a) => !memberRows.some((m) => m.kind === "existing" && m.agent === a.value))]
    : [{ value: DIRECTOR_NONE, label: "—" }, ...agents];
  return (
    <PageBody>
      {projectMade && !busy && <p className="pb-2 text-meta text-muted" data-new-project-made="">{t(directorMade ? "projects.newDirector.madeBoth" : "projects.newDirector.madeProject")}{membersDone > 0 && <span className="block" data-new-members-made="">{t("projects.newMember.madeCount", { n: membersDone })}</span>}</p>}
      {error && (
        <ErrorNote>
          {partial ? t("projects.directoryFailed", { error }) : error}
          {checkMembers && (
            <button onClick={() => openProject(checkMembers, "members", hostId)} className="press ml-2 rounded-sm underline">
              {t("projects.createViewMembers")}
            </button>
          )}
          {partial && (
            <button onClick={() => openProject(partial, "settings", hostId)} className="press ml-2 rounded-sm underline">
              {t("projects.openSettings")}
            </button>
          )}
        </ErrorNote>
      )}
      <Section pin title={t("projects.basics")} hint={<>{t(optional ? "projects.newHintOptional" : "projects.newHint")}<span className="mt-1 block" data-form-host="">{t("hostPicker.opensOther", { host: hostLabel })}</span></>} actions={<ReasonButton className={`${btn({ variant: "primary" })}`} disabled={busy} reason={createReason} data-project-create=""
        onBlocked={() => nameInput.current?.querySelector("input")?.focus()} onClick={() => void create()}>{t(failedStep || (error && projectMade) ? "projects.newDirector.retry" : "projects.create")}</ReasonButton>}>
        <fieldset className="contents" disabled={locked} inert={locked}>
          {target.mode !== "none" && (
            <SettingRow
              agents="none"
              source="local"
              label={t("hostPicker.label")}
              hint={!online ? <span className="text-warn">{t("hostPicker.unavailable", { host: hostLabel })}</span> : undefined}
            >
              <fieldset disabled={projectMade} className="contents"><HostPicker value={hostId} onChange={target.setHostId} mode={target.mode} title={t("hostPicker.createTitle")} /></fieldset>
            </SettingRow>
          )}
          <SettingRow agents="none" source={["host", "local"]} label={t("projects.name")} info={t("projects.icon.hint")}>
            <div ref={nameInput} className="flex w-full min-w-0 max-w-sm items-center gap-2" data-project-name-field="">
              <span className="shrink-0"><ProjectIconPicker disabled={locked || projectMade} hostId={hostId} canSyncPicture={features.has("project-icon-pictures")} value={icon} onIcon={setIcon} badge={badgeText || "?"} color={color} onColor={setColor} colorHex={features.has(PROJECT_COLOR_HEX_FEATURE)} /></span>
              <div className="min-w-0 flex-1"><TextInput width="w-full" value={name} onChange={setName} label={t("projects.name")} disabled={locked || projectMade} /></div>
            </div>
            {!projectMade && <ProjectNameHint hostId={hostId} match={named.match} id={named.id} form="project" onError={setError}
              onOpen={(id) => openProject(id, undefined, hostId)} onRestored={(id) => openProject(id, undefined, hostId)} />}
          </SettingRow>
          <SettingRow agents="none" source="host" label={t("projects.badge")} info={t(features.has("project-badge-wide") ? "projects.badgeHintWide" : "projects.badgeHint")}>
            <BadgeTextInput disabled={locked || projectMade} value={badge} onChange={setBadge} maxWidth={projectBadgeWidth(features)} onCompositionChange={setBadgeComposing} aria-label={t("projects.badge")} placeholder={autoBadge(name, projectBadgeWidth(features))} className="w-20 rounded border border-border bg-background px-2 py-1 text-sm outline-none focus:border-accent" />
          </SettingRow>
          <SettingRow agents="none" source="host" label={t("projects.color")} info={t("projects.colorHint")}>
            <ProjectColorButton disabled={locked || projectMade} value={color} onChange={setColor} hex={features.has(PROJECT_COLOR_HEX_FEATURE)} preview={{ badge: badgeText || "?", icon }} />
          </SettingRow>
          <SettingRow agents="next" source="host" label={t("projects.directory")} hint={<>{t(createRoot ? "projects.directoryCreateHint" : "projects.directoryNewHint")}{typedDir === null && suggestion ? <span className="mt-0.5 block">{t("projects.dirSuggested")}</span> : null}</>}>
            <div className="flex w-full min-w-0 max-w-xl flex-wrap items-center gap-1.5" data-project-directory-field="">
              <div className="min-w-0 flex-1 basis-48"><TextInput width="w-full" mono disabled={locked || projectMade} value={dir} onChange={setDir} label={t("projects.directory")} placeholder={t("projects.dirPlaceholder")} /></div>
              <Button
                disabled={pickBlocked || locked || projectMade}
                onClick={() => {
                  const token = ++picker.current;
                  void pickDirectory(dir.trim() || undefined, hostId).then((picked) => {
                    if (picked && token === picker.current) setDir(picked);
                  });
                }}
              >
                <Icon name="folderOpen" className="mr-1 inline" />
                {t("agent-config.newAgent.pickFolder")}
              </Button>
              {createRoot && (
                <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted" data-project-create-missing="">
                  <Toggle size="sm" reason={projectMade ? t("projects.createMissing.made") : null} checked={createMissing} label={t("projects.createMissing")} onChange={setCreateMissing} />
                  {t("projects.createMissing")}
                  <InfoTip>{t("projects.createMissingInfo")}</InfoTip>
                </label>
              )}
            </div>
          </SettingRow>
          <SettingRow agents="hostNowRuntimeNext" source="host" label={t("sidebar.director")} hint={optional ? <>{t(newDirector ? "projects.directorNewHereHint" : "projects.directorHint")}{fromStart && director === DIRECTOR_NONE && <span className="mt-0.5 block" data-start-team-hint="">{t("projects.newDirector.startStepHint")}</span>}</> : t("projects.directorLegacyHint")}>
            <Select value={director} options={directorOptions} onChange={setDirector} disabled={locked || projectMade} />
          </SettingRow>
          {newDirector && <NewDirectorFields hostId={hostId} accounts={accounts} draft={draft} onChange={setDraft} suggestedName={suggestedName} locked={locked || directorMade} />}
          {optional && <NewMemberRows hostId={hostId} rows={memberRows} accounts={accounts} made={membersMade} agents={memberAgents} agentLabel={agentLabel} suggested={memberSuggested} fromStart={fromStart} onChange={(next) => { if (!locked) setMembers(next); }} />}
          {newDirector && <NewDirectorTask disabled={locked || !!made.steps.messageSent} draft={draft} onChange={setDraft} />}
          {!optional && agents.length === 0 && <p className="py-2 text-xs text-warn">{t("projects.noIndependent")}</p>}
        </fieldset>
      </Section>
    </PageBody>
  );
}

/** `following`: the page follows the current conversation (lib/projectFollow): its page links keep following. */
function ProjectDetail({ project, tab: tabParam, focus: focusParam, rotate, pick, successor, following }: { project: ProjectSummary; tab: string | null; focus: string | null; rotate: boolean; pick: PickerMode | null; /** pick=director: the member chosen in its menu (设为主管…). */ successor: string | null; following: boolean }) {
  const { t } = useI18n();
  const hostId = useTargetHostId();
  const isFocus = useTargetIsFocus();
  const api = useTargetApi();
  const remote = useTargetIsRemote();
  const features = useTargetFeatures();
  const sidebar = useTargetSidebar();
  const refreshHostSidebar = useApp((s) => s.refreshHostSidebar);
  const refreshSidebar = () => refreshHostSidebar(hostId);
  // The pages this host offers (pages/registry): the fixed ones, then other modules' tabs; older links land on them.
  const moduleTabs = useProjectTabs(hostId, project.project_id);
  // v1.35 (§32): modules' `project.page` items come last.
  const addonPages = useProjectAddonPages(hostId);
  const communications = hasProjectComms(hostId, features);
  const pageTabs = useMemo(() => projectPageTabs(moduleTabs, addonPages, communications), [moduleTabs, addonPages, communications]);
  const want = landing(tabParam, focusParam);
  // A page no longer offered (module off, host without the capability, capabilities loading) shows 概览; the param
  // stays, so the page comes back when it is offered again.
  const current = pageTabs.find((x) => tabId(x) === want.page) ?? pageTabs[0]!;
  const PageComponent = current.kind === "page" ? PAGE_COMPONENTS[current.meta.id] : undefined;
  const page = tabId(current);
  const focus = page === want.page ? want.focus : null;
  const open = (next: string, part?: string) => (following ? openProjectFollow(next, part) : openProject(project.project_id, next, hostId, part));
  const setTab = (next: string) => { const to = landing(next); open(to.page, to.focus ?? undefined); };
  const [bodyRef, { narrow }] = useSizeFlags(BODY_FLAGS);
  // A `project.page` body gets the public summary only (pages/addonSummary).
  const slotProps = useProjectSlotProps(hostId, project, narrow, open);
  const pageEl = useRef<HTMLDivElement | null>(null);
  const [name, setName] = useState(project.presentation.display_name);
  const [badge, setBadge] = useState(project.presentation.badge_label);
  const [badgeComposing, setBadgeComposing] = useState(false);
  const [color, setColor] = useState(project.presentation.color);
  const id = project.project_id;
  const saveKey = basicsKey(hostId, id);
  const saving = useActionLabel(saveKey, t);
  const archiving = useActionLabel(archiveKey(hostId, id), t);
  const [saveIssue, setSaveIssue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const allServices = useHostData(hostId)?.services;
  const projectServices = useMemo(() => (allServices ?? []).filter((s) => s.projectId === project.project_id), [allServices, project.project_id]);
  const projectIcons = useProjectIcons();

  // A new saved presentation (保存, a picker colour, another device) replaces only the fields the
  // form hasn't changed, so a picked colour never wipes a half-typed name and 保存 never sends a stale
  // colour back. Another project resets the whole form.
  const saved = useRef({ id, presentation: project.presentation });
  useEffect(() => {
    const prev = saved.current;
    const next = project.presentation;
    const same = prev.id === id;
    if (!same) setBadgeComposing(false);
    saved.current = { id, presentation: next };
    setName((v) => (same && v !== prev.presentation.display_name ? v : next.display_name));
    setBadge((v) => (same && v !== prev.presentation.badge_label ? v : next.badge_label));
    setColor((v) => (same && v !== prev.presentation.color ? v : next.color));
    setError(null);
  }, [id, project.presentation]);

  const members = useMemo(() => {
    const all = [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])];
    return all.filter((s) => sidebar?.hostRows[s.cutexSessionId]?.projectId === id && s.lifecycle !== "retired");
  }, [sidebar, id]);
  const [operatorWorkspace, setOperatorWorkspace] = useState<Awaited<ReturnType<typeof api.projectRead>> | null>(null);
  const operatorReadEpoch = useRef(0);
  const [operatorBusy, setOperatorBusy] = useState<string | null>(null);
  const operatorWriteEpoch = useRef(0);
  useEffect(() => { operatorWriteEpoch.current++; setOperatorBusy(null); }, [hostId, id, api]);
  const operatorProjection = JSON.stringify(sidebar?.projectOperators?.[id] ?? null);
  useEffect(() => {
    const epoch = ++operatorReadEpoch.current;
    const currentHost = captureHostAction(hostId);
    setOperatorWorkspace(null);
    void api.projectRead(id).then((workspace) => {
      if (operatorReadEpoch.current === epoch && currentHost() && workspace.project_id === id) setOperatorWorkspace(workspace);
    }, () => {});
    return () => { operatorReadEpoch.current++; };
  }, [api, hostId, id, project.project_revision, project.authority_epoch, operatorProjection]);
  const hasOperators = operatorSupported(operatorWorkspace);
  const grantedOperators = useMemo(() => operatorIds(operatorWorkspace), [operatorWorkspace]);
  const memberIds = useMemo(() => new Set(members.map((s) => s.cutexSessionId)), [members]);
  // 职责 (cutex project-member-scope-v1): read again whenever 成员 opens (the Director may have changed them).
  useEffect(() => { if (page === "members") void refreshMemberScopes(hostId); }, [page, hostId, id]);
  // 项目可用 Profile: the members outside the project's list, read again when 成员 opens (lib/profileScope).
  useProfileScope(hostId, id, page === "members");
  const optional = features.has(OPTIONAL_DIRECTOR_FEATURE);
  // users: a non-owner connection may only look (no membership / Director changes; lib/projectMenus).
  const owner = isOwnerFeatures(features);
  const canManageOperators = owner && hasOperators && operatorWorkspace?.access_role === "human_management" &&
    operatorWorkspace.lifecycle === "active" && !!operatorWorkspace.director &&
    operatorWorkspace.authority_epoch === project.authority_epoch &&
    operatorWorkspace.director.cutex_session_id === project.director_cutex_session_id;
  const changeOperator = async (row: AgentRow, grant: boolean) => {
    if (!canManageOperators || operatorBusy || !memberIds.has(row.id) || row.id === project.director_cutex_session_id) return;
    const epoch = ++operatorWriteEpoch.current;
    const currentHost = captureHostAction(hostId);
    setOperatorBusy(row.id);
    setError(null);
    try {
      await setProjectOperator(hostId, id, row.id, grant);
    } catch (e) {
      if (operatorWriteEpoch.current === epoch && currentHost()) setError(errorText(e));
    } finally {
      if (operatorWriteEpoch.current === epoch && currentHost()) {
        const readEpoch = ++operatorReadEpoch.current;
        const workspace = await api.projectRead(id).catch(() => null);
        if (operatorWriteEpoch.current === epoch && currentHost()) {
          if (operatorReadEpoch.current === readEpoch) setOperatorWorkspace(workspace?.project_id === id ? workspace : null);
          setOperatorBusy(null);
        }
      }
    }
  };
  // 更换 to an existing member: cutex rotate_director (part of owner-rotation; any host of the scope).
  const switchOn = features.has(OWNER_ROTATION_FEATURE);
  const hasDirector = !!project.director_cutex_session_id;
  const expected = { authorityEpoch: project.authority_epoch, projectRevision: project.project_revision ?? 0 };
  // 允许主管开极速 (project-member-settings-v1; owner 2026-12-02): off unless the owner turns it on, per project.
  const ultrafastPolicy = owner && features.has(MEMBER_SETTINGS_FEATURE) && project.lifecycle === "active";
  // 极速 by account (project-profile-ultrafast-policy-v1, owner 2026-12-21): this switch is then the default of the
  // accounts set to 跟随项目 in 可用账号.
  const ultrafastByAccount = features.has(PROJECT_PROFILE_ULTRAFAST_FEATURE);
  const [ultrafastSaving, setUltrafastSaving] = useState(false);
  const setDirectorUltrafast = async (allowed: boolean) => {
    if (!ultrafastPolicy || ultrafastSaving) return;
    const currentHost = captureHostAction(hostId);
    setUltrafastSaving(true);
    setError(null);
    try {
      await api.projectMutation(id, expected, { kind: "set_director_ultrafast", allowed });
      await refreshSidebar();
      const workspace = await api.projectRead(id).catch(() => null);
      if (currentHost() && workspace?.project_id === id) setOperatorWorkspace(workspace);
    } catch (e) {
      if (currentHost()) setError(errorText(e));
    } finally {
      if (currentHost()) setUltrafastSaving(false);
    }
  };
  // 更换主管 › 新建继任者 (owner-rotation; owner 2026-12-26 merged 轮换 into 更换主管): the dialog, opened from the
  // picker's 新建继任者 or with param rotate=1.
  // The rotation store follows the focus host only (modules/projects/rotationStore).
  const rotationOn = isFocus && features.has(OWNER_ROTATION_FEATURE);
  const rotation = useProjectRotation(id);
  const [rotating, setRotating] = useState(false);
  const directorSession = useMemo(() => {
    const sid = project.director_cutex_session_id;
    return sid ? ([...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])].find((s) => s.cutexSessionId === sid) ?? null) : null;
  }, [sidebar, project.director_cutex_session_id]);
  useEffect(() => {
    if (rotationOn) void loadProjectRotation(id);
  }, [rotationOn, id]);
  useEffect(() => {
    if (rotate && rotationOn && hasDirector) setRotating(true);
  }, [rotate, rotationOn, hasDirector]);
  const closeRotation = () => {
    setRotating(false);
    if (rotate) open(page);
  };
  const rotationRunning = rotationOn && !!rotation && !isTerminalRotation(rotation.state);

  // 添加成员 / 指定·更换 Director picker (param pick=add|director from menus elsewhere).
  const canPickDirector = owner && (hasDirector ? switchOn : optional);
  const [picker, setPicker] = useState<PickerMode | null>(null);
  // The member chosen where 更换主管 was opened from (its menu's 设为主管…): selected when the picker opens.
  const [pickerInitial, setPickerInitial] = useState<string | null>(null);
  const openDirectorPicker = (initial: string | null = null) => {
    setPickerInitial(initial);
    setPicker("director");
  };
  useEffect(() => {
    if (pick === "add" && owner) setPicker("add");
    else if (pick === "director" && canPickDirector) openDirectorPicker(successor);
  }, [pick, owner, canPickDirector, successor]);
  // 先让 X 写交接 for an existing member (cutex owner-rotation-existing-v1; rotations follow the focus host only).
  const handoffToMember = rotationOn && hasDirector && features.has(OWNER_ROTATION_EXISTING_FEATURE);
  const handoffMinutes = useHandoffMinutes();
  const closePicker = () => {
    setPicker(null);
    if (pick) open(page);
  };

  /** The project as the host snapshot has it now (its revision moves with every mutation). */
  const fresh = () => {
    const now = sidebarOf(useApp.getState(), hostId)?.projects?.projects.find((p) => p.project_id === id) ?? project;
    return { authorityEpoch: now.authority_epoch, projectRevision: now.project_revision ?? 0 };
  };
  /** One mutation against the current revision, then the host's sidebar again; throws cutex's refusal. */
  const mutate = async (op: Parameters<typeof api.projectMutation>[2]) => {
    try {
      await api.projectMutation(id, fresh(), op);
    } finally {
      await refreshSidebar();
    }
  };
  const nameOf = (sid: string) => [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])].find((s) => s.cutexSessionId === sid)?.displayName ?? sid;
  // The picker bounds each write and its read separately. No refresh in a late write's finally.
  const addHostCurrent = captureHostAction(hostId);
  const addMember = async (sid: string) => {
    if (!addHostCurrent()) throw new Error("outcome_unknown");
    // Supplying an action id lets main distinguish a lost reply from a definite refusal.
    return api.projectMutation(id, fresh(), { kind: "add_member", cutex_session_id: sid }, { actionId: newProjectActionId() });
  };
  const checkMembers = async () => {
    if (!addHostCurrent()) throw new Error("host_changed");
    await refreshSidebar();
    const snapshot = sidebarOf(useApp.getState(), hostId);
    if (!addHostCurrent() || !snapshot?.projects?.projects.some((p) => p.project_id === id)) throw new Error("project_unavailable");
    const present = new Set(Object.keys(snapshot.hostRows).filter((sid) => snapshot.hostRows[sid]?.projectId === id));
    for (const agent of snapshot.projects.available_agents ?? []) if (agent.current_project_id === id) present.add(agent.cutex_session_id);
    return present;
  };
  /**
   * 设为 Director: assign (no Director) or switch (rotate_director). The picker states the consequences above its
   * button, so there is no second confirmation (changing back is possible: not irreversible). `handoff`: the old
   * Director first writes its handoff note, then `row` takes the seat (a rotation; its progress opens here).
   */
  const makeDirector = async (row: Pick<AgentRow, "id" | "name">, handoff = false): Promise<boolean> => {
    // The cached roster can be loading after a grant; always check the canonical successor role.
    const readEpoch = operatorReadEpoch.current;
    const currentHost = captureHostAction(hostId);
    const roster = await api.projectRead(id);
    if (operatorIds(roster).has(row.id)) {
      if (readEpoch === operatorReadEpoch.current && currentHost() && roster.project_id === id) {
        operatorReadEpoch.current++;
        setOperatorWorkspace(roster);
      }
      // The picker owns this refusal and stays open for a different choice.
      throw new DirectorPickerRefusal({ kind: "operator", name: row.name });
    }
    const current = project.director_cutex_session_id;
    if (current && handoff && handoffToMember) {
      const r = await startRotation({
        requestId: `desktop-${crypto.randomUUID()}`,
        projectId: id,
        expectedDirectorCutexSessionId: current,
        expectedAuthorityEpoch: project.authority_epoch,
        predecessor: "member",
        handoffTimeoutSecs: handoffMinutes * 60,
        successor: {},
        successorCutexSessionId: row.id,
      });
      if (!r.ok) throw new DirectorPickerRefusal({ kind: "rotation", code: r.error.code });
      setRotating(true);
    } else if (current) {
      await mutate({ kind: "rotate_director", successor_cutex_session_id: row.id });
    } else {
      await mutate({ kind: "assign_director", cutex_session_id: row.id });
    }
    return true;
  };
  /** 设为主管… on a member row: an operator is told to give that up first; otherwise the picker opens with it chosen. */
  const chooseDirector = async (row: Pick<AgentRow, "id" | "name">) => {
    const roster = await api.projectRead(id);
    if (operatorIds(roster).has(row.id)) return setError(t("projects.operatorSuccessor", { name: row.name }));
    openDirectorPicker(row.id);
  };
  const memberControls: MemberControls | undefined = owner
    ? {
        directorId: project.director_cutex_session_id ?? null,
        detach: (sid) => mutate({ kind: "detach_member", cutex_session_id: sid }),
        rowMenu: (row): MenuEntry[] => {
          const isDirector = row.id === project.director_cutex_session_id;
          if (isDirector) {
            return [
              // 更换主管… (the agent menu's own item is left out: same actionKey).
              switchOn && { actionKey: "changeDirector", label: t("projects.changeDirector"), icon: <Icon name="director" />, disabled: rotationRunning, title: rotationRunning ? t("projects.directorRotating") : undefined, onSelect: () => openDirectorPicker() },
              // 清除主管 sits in the danger group, just before 移出项目 (lib/projectRoles withPageRows).
              optional && {
                actionKey: "clearDirector",
                label: t("projects.clearDirector"),
                icon: <Icon name="clearDirector" />,
                danger: true,
                disabled: rotationRunning,
                title: rotationRunning ? t("projects.clearDirectorRotating") : undefined,
                // What it does (cutex clear_director only vacates the seat; it refuses while 副主管 are granted).
                info: t("projects.clearDirectorInfo", { project: project.presentation.display_name || id }),
                armed: t("projects.clearDirectorArmed", { name: row.name }),
                onSelect: () => void run(() => api.projectMutation(id, fresh(), { kind: "clear_director" })),
              },
              { actionKey: "detachMember", label: t("projects.detach"), icon: <Icon name="detach" />, disabled: true, title: t("projects.detachDirectorBlocked", { project: project.presentation.display_name || id }), onSelect: () => {} },
            ].filter(Boolean) as MenuEntry[];
          }
          // Members: the page's own rows (its operator check reads the canonical roster) take the place of the agent
          // menu's rows with the same actionKey (lib/projectRoles; components/AgentList keeps them in their groups).
          const canMake = hasDirector ? switchOn : optional;
          return [
            canManageOperators && memberIds.has(row.id) && {
              actionKey: "setOperator",
              label: t((grantedOperators.has(row.id) ? "projects.revokeOperator" : "projects.setOperator") as MessageKey),
              icon: <Icon name="operator" />,
              disabled: !!operatorBusy,
              onSelect: () => void changeOperator(row, !grantedOperators.has(row.id)),
            },
            // Greyed with why for a 副主管, as in the sidebar's agent menu (lib/projectRoles).
            canMake && {
              actionKey: "setDirector",
              label: t("projects.roles.makeDirector"),
              icon: <Icon name="director" />,
              disabled: grantedOperators.has(row.id) || rotationRunning,
              title: grantedOperators.has(row.id) ? t("projects.roles.operatorFirst") : rotationRunning ? t("projects.directorRotating") : undefined,
              onSelect: () => void chooseDirector(row).catch((e) => setError(errorText(e))),
            },
            { actionKey: "detachMember", label: t("projects.detach"), icon: <Icon name="detach" />, danger: true, armed: t("projects.detachArmed", { name: row.name }), onSelect: () => void run(() => api.projectMutation(id, fresh(), { kind: "detach_member", cutex_session_id: row.id })) },
          ].filter(Boolean) as MenuEntry[];
        },
      }
    : undefined;
  const directorButton = canPickDirector && (
    <Button disabled={rotationRunning} onClick={() => openDirectorPicker()}>
      <Icon name="director" size="xs" className="mr-1 inline" />
      {t(hasDirector ? "projects.changeDirector" : "projects.pickDirector")}
    </Button>
  );

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await refreshSidebar();
    } catch (e) {
      if (uiFailureCode(e) === "project_revision_conflict") {
        try { await refreshSidebar(); } catch { /* keep the conflict visible */ }
        setError(t("projects.projectChanged"));
        return;
      }
      setError(isBadgeLabelError(e) ? t(features.has("project-badge-wide") ? "projects.badgeHintWide" : "projects.badgeHint") : errorText(e));
    }
  };
  // The picker and explicit Save share one presentation revision. A colour change must not
  // submit half-typed edits to the name or badge.
  const saveBasics = (pickedColor?: string) => runOnce(saveKey, "info.saving", async advance => {
    const current = captureHostAction(hostId);
    const { display_name, badge_label } = project.presentation;
    const revision = project.presentation.revision ?? 0;
    const fields = pickedColor === undefined
      ? { display_name: name.trim(), badge_label: badge.trim(), color }
      : { display_name, badge_label, color: pickedColor };
    setSaveIssue(null);
    setError(null);
    try {
      await api.projectPresentation(id, { authorityEpoch: project.authority_epoch, presentationRevision: revision }, fields);
    } catch (e) {
      if (!current()) return;
      const detail = errorText(e);
      if (uiFailureCode(e) === "project_presentation_revision_conflict") {
        advance("projects.refreshingBasics");
        try { await refreshSidebar(); } catch { /* the snapshot below determines whether it changed */ }
        if (!current()) return;
        const latest = sidebarOf(useApp.getState(), hostId)?.projects?.projects.find(p => p.project_id === id);
        const loaded = latest && (latest.presentation.revision ?? 0) > revision;
        setSaveIssue(t(loaded ? "projects.basicsChanged" : "projects.basicsStale"));
      } else {
        setSaveIssue(isBadgeLabelError(e) ? t(features.has("project-badge-wide") ? "projects.badgeHintWide" : "projects.badgeHint") : detail);
      }
      return;
    }
    if (!current()) return;
    if (pickedColor !== undefined) setColor(pickedColor);
    else {
      setName(fields.display_name);
      setBadge(fields.badge_label);
    }
    advance("projects.refreshingBasics");
    try { await refreshSidebar(); } catch (e) { if (current()) setSaveIssue(errorText(e)); }
  });
  const applyColor = (c: string) => { void saveBasics(c); };
  const dirty = name !== project.presentation.display_name || badge !== project.presentation.badge_label || color !== project.presentation.color;
  const displayName = project.presentation.display_name;
  const deleteOffered = useProjectDeleteAvailable(hostId);

  // Archive is restorable (confirm by risk): one plain dialog, no typed name. With a live Director it offers
  // 「同时归档主管」 (lib/projectArchive: project first, then the Director); on a host with project-archive-members,
  // 「同时归档成员」 instead (the host archives them and lists the skipped ones).
  const archive = async () => {
    setError(null);
    try {
      await requestProjectArchive(hostId, project, t);
    } catch (e) {
      setError(isBadgeLabelError(e) ? t(features.has("project-badge-wide") ? "projects.badgeHintWide" : "projects.badgeHint") : errorText(e));
    }
  };

  const pageProps: ProjectPageProps = {
    hostId,
    projectId: id,
    project,
    narrow,
    focus,
    open,
    onError: setError,
    pick: { add: owner ? () => setPicker("add") : null, director: canPickDirector && !rotationRunning ? () => openDirectorPicker() : null },
  };
  // A part asked for (设置 › 协作, 可见用户): scrolled to once it is there.
  useEffect(() => {
    if (page !== "settings" || !focus) return;
    pageEl.current?.querySelector(`#project-settings-${focus}`)?.scrollIntoView({ block: "start" });
  }, [page, focus]);

  // The timeline owns the scroll viewport so it can preserve the first visible row on prepend.
  if (page === "communications" && PageComponent) return (
    // The same gutters, width and top edge as every other tab (PageFill, docs/ui/page-layout.md).
    <PageFill>
      <div ref={bodyRef} data-project-page-body={page} className="flex min-h-0 min-w-0 flex-1 flex-col">
        <PageComponent {...pageProps} />
      </div>
    </PageFill>
  );

  // 议程 (module agenda's tab, id "agenda"): its list and detail scroll in their own columns, so the page fills the height
  // like 通信 instead of scrolling as a whole (owner 12-31 scroll audit: the filters and the detail's head scrolled away).
  if (page === "agenda" && current.kind === "module" && current.slot.entry) return (
    <PageFill>
      {error && <ErrorNote>{error}</ErrorNote>}
      {owner && !project.workspace_root && <Banner tone="warn" className="mb-3" attrs={{ "data-project-root-banner": "" }}><ProjectRootPrompt hostId={hostId} project={project} remote={remote} /></Banner>}
      <div ref={(el) => { pageEl.current = el; return bodyRef(el); }} data-project-page-body={page} className="flex min-h-0 min-w-0 flex-1 flex-col pb-3">
        <ModuleTabBody entry={current.slot.entry} hostId={hostId} projectId={id} />
      </div>
    </PageFill>
  );

  // Lists and boards take the wide column; 设置 (forms) keeps the reading width (owner 2026-12-03).
  return (
    // 设置 is a settings page (owner 2026-12-16): the row of its parts stays above the scroller (components/settings/SettingsShell).
    <PageBody width={page === "settings" ? "reading" : "wide"} shell={page === "settings"}>
      {(error || saveIssue) && <ErrorNote>{error || saveIssue}</ErrorNote>}
      {rotationRunning && rotation && !rotating && (
        <Banner tone="info" className="mb-3" icon={<Icon name="rotation" />} attrs={{ "data-rotation-banner": "" }}
          actions={<button onClick={() => setRotating(true)} className="press shrink-0 rounded-sm text-accent hover:underline">{t("projects.rotation.view")}</button>}>
          <span className="block truncate">{tNodes(t, "projects.rotation.banner", { from: <EntityMention entity={{ kind: "agent", id: rotation.predecessor.cutexSessionId, name: rotation.predecessor.name }}>{rotation.predecessor.name}</EntityMention>, to: rotation.successorSpec.name, state: t(`projects.rotation.state.${rotation.state}` as MessageKey) })}</span>
        </Banner>
      )}
      {rotating && <DirectorRotationDialog project={project} director={directorSession} onClose={closeRotation} onPickMember={switchOn ? () => { setRotating(false); openDirectorPicker(); } : null} />}

      {/* No 项目目录 yet (owner 2026-12-09): members cannot start; set it here instead of hunting for 设置 → 项目目录. */}
      {owner && !project.workspace_root && page !== "settings" && <Banner tone="warn" className="mb-3" attrs={{ "data-project-root-banner": "" }}><ProjectRootPrompt hostId={hostId} project={project} remote={remote} /></Banner>}
      <div ref={(el) => { pageEl.current = el; return bodyRef(el); }} data-project-page-body={page}>
      {current.kind === "module" && current.slot.entry && <ModuleTabBody entry={current.slot.entry} hostId={hostId} projectId={id} />}
      {current.kind === "addon" && <AddonPageBody entry={current.entry} props={slotProps} />}
      {current.kind === "page" && PageComponent && <PageComponent {...pageProps} />}
      {current.kind === "page" && current.meta.moduleTab && (() => {
        const moduleTab = current.meta.moduleTab;
        const entry = moduleTabs.find((x) => x.tab === moduleTab)?.entry;
        return entry ? <ModuleTabBody entry={entry} hostId={hostId} projectId={id} /> : null;
      })()}
      {/* 成员: its blocks 24 px apart (PageSections, docs/ui/page-layout.md); a block that shows nothing leaves no gap. */}
      {page === "members" && (
        <PageSections>
          {/* 协助本项目的助理 (owner 2026-12-02): read-only, above the members. */}
          <ProjectAssistantsCard hostId={hostId} projectId={id} heading />
          {/* 成员 (owner 2026-12-03, project page v2): the title and the owner's buttons over the card, as on 概览. */}
          <section>
          <OverviewHeading
            title={t("projects.page.members")}
            actions={owner && (
              <>
                {directorButton}
                <Button primary onClick={() => setPicker("add")}>
                  <Icon name="add" size="xs" className="mr-1 inline" />
                  {t("projects.addMember")}
                </Button>
              </>
            )}
          />
          <AgentList
            key={id}
            groupId={id}
            variant="page"
            members={memberControls}
            renderHeader={(tabs) => <div className="flex flex-wrap items-center gap-2 px-4 pt-3">{tabs}</div>}
          />
          </section>
          {/* 成员工作树 (managed-worktrees-ownership-v1): each member's checkouts; nothing on older hosts. */}
          {features.has(MANAGED_WORKTREES_OWNERSHIP_FEATURE) && <MemberWorktrees hostId={hostId} projectId={id} members={members} canRegister={owner} />}
          {/* 主管交接历史 (owner 2026-12-03): under the members; nothing while there is no record. */}
          <DirectorPanel hostId={hostId} projectId={id} nameOf={(sid, fallback) => (sid ? (nameOf(sid) === sid ? (fallback ?? sid) : nameOf(sid)) : null)} page />
          {/* 归档与退休 (owner 2026-12-03: moved here from the 委托树 workspace; the delegations module's part). Hidden while it draws nothing but empty boxes, so it adds no gap. */}
          {moduleTabs.filter((x) => x.tab === "delegation-members" && x.entry).map((x) => (
            <div key={x.tab} className="[&:not(:has(:not(:empty)))]:hidden" data-project-members-part="delegation-members"><ModuleTabBody entry={x.entry!} hostId={hostId} projectId={id} /></div>
          ))}
        </PageSections>
      )}
      {picker && (
        <MemberPicker
          key={JSON.stringify([hostId, id, picker])}
          mode={picker}
          project={project}
          initial={picker === "director" ? pickerInitial : null}
          operators={hasOperators ? grantedOperators : undefined}
          onClose={closePicker}
          onAddFirst={() => setPicker("add")}
          onRotate={rotationOn && hasDirector ? () => {
            setPicker(null);
            setRotating(true);
          } : null}
          handoff={handoffToMember}
          onAdd={addMember}
          onCheck={checkMembers}
          onPickDirector={makeDirector}
        />
      )}
      {page === "memory" && (
        <>
      <ProjectMemorySection hostId={hostId} projectId={id} focus={focus} />

        </>
      )}
      {page === "settings" && (
        <ScopeBaseline source="host">
      <Section pin
        title={t("projects.basics")}
        actions={
          (dirty || saving) && (
            <Button
              primary
              disabled={!!saving || badgeComposing || displayWidth(badge.trim()) > projectBadgeWidth(features)}
              onClick={() => void saveBasics()}
            >
              {saving ?? t("settings.save")}
            </Button>
          )
        }
      >
        <SettingRow agents="none" source={["host", "local"]} label={t("projects.name")} info={t("projects.icon.hint")}>
          <div className="flex items-center gap-2">
            <ProjectIconPicker canSyncPicture={features.has("project-icon-pictures")} hostId={hostId} projectId={id} badge={badge.trim() || name.trim().slice(0, 1) || project.presentation.display_name.slice(0, 1)} color={color} onColor={applyColor} colorHex={features.has(PROJECT_COLOR_HEX_FEATURE)} disabled={!!saving} />
            <TextInput width="w-56" value={name} onChange={setName} disabled={!!saving} />
          </div>
        </SettingRow>
        {/* The ID (owner 2026-12-06): renaming keeps it, agents and tools know the project by it. Read-only, copyable. */}
        <SettingRow agents="none" source="host" readOnly label={t("projects.idLabel")} info={t("projects.idInfo")}>
          <IdCopy id={id} attr="data-project-id" />
        </SettingRow>
        <SettingRow agents="none" source="host" label={t("projects.badge")} info={t(features.has("project-badge-wide") ? "projects.badgeHintWide" : "projects.badgeHint")}>
          <BadgeTextInput disabled={!!saving} key={`${hostId}:${id}`} value={badge} onChange={setBadge} maxWidth={projectBadgeWidth(features)} onCompositionChange={setBadgeComposing} aria-label={t("projects.badge")} className="w-20 rounded border border-border bg-background px-2 py-1 text-sm outline-none focus:border-accent" />
        </SettingRow>
        {/* Saved at once, like the colour in the icon picker (the 保存 above is for the name and the badge). */}
        <SettingRow agents="none" source="host" label={t("projects.color")} info={t("projects.colorHint")}>
          <ProjectColorButton value={color} onChange={applyColor} hex={features.has(PROJECT_COLOR_HEX_FEATURE)} disabled={!!saving} preview={{ badge: badge.trim() || name.trim().slice(0, 1) || project.presentation.display_name.slice(0, 1), icon: projectIcon(projectIcons, hostId, id) }} />
        </SettingRow>
        <SettingRow agents="next" source="host" label={t("projects.directory")} info={t("projects.directoryHint")}>
          <ProjectRootEditor
            hostId={hostId}
            current={project.workspace_root ?? null}
            remote={remote}
            apply={async (root) => {
              await api.projectMutation(id, expected, { kind: "set_workspace_root", workspace_root: root });
              await refreshSidebar();
            }}
          />
        </SettingRow>
        {ultrafastPolicy && (
          <SettingRow agents="next" source="host" label={t("projects.directorUltrafast")} info={t("projects.directorUltrafastInfo")} hint={ultrafastByAccount ? t("projects.directorUltrafastDefault") : undefined}>
            <Toggle label={t("projects.directorUltrafast")} checked={operatorWorkspace?.allow_director_ultrafast === true} disabled={ultrafastSaving || !operatorWorkspace} onChange={(on) => void setDirectorUltrafast(on)} />
          </SettingRow>
        )}
      </Section>

      {/* 协作 (owner 2026-12-03: the former 协作 segment is a part of 设置) and the modules' parts (可见用户). */}
      <ShellSection id="project-settings-collab" label={t("projects.collabTitle")}>
      <div id="project-settings-collab" data-project-settings-part="collab">
        <ProjectCollab hostId={hostId} projectId={id} entries={moduleTabs.filter((x) => x.entry?.item.segment === "collab")} />
      </div>
      </ShellSection>
      {/* 构筑 (module work-modes): one line pointing to 项目 › 构筑, where it is managed. */}
      {moduleTabs.filter((x) => x.tab === "work-modes-settings" && x.entry).map((x) => (
        <div key={x.tab} id="project-settings-work-modes-settings" data-project-settings-part="work-modes-settings"><ModuleTabBody entry={x.entry!} hostId={hostId} projectId={id} /></div>
      ))}
      {moduleTabs.filter((x) => x.tab === "users" && x.entry).map((x) => (
        <div key={x.tab} id="project-settings-users" data-project-settings-part="users"><ModuleTabBody entry={x.entry!} hostId={hostId} projectId={id} /></div>
      ))}
      {/* 委托与审核 (owner 2026-12-03: run control and the routing policy, moved here from the 委托树 workspace). */}
      {moduleTabs.filter((x) => x.tab === "delegation-review" && x.entry).map((x) => (
        <div key={x.tab} id="project-settings-delegation-review" data-project-settings-part="delegation-review"><ModuleTabBody entry={x.entry!} hostId={hostId} projectId={id} /></div>
      ))}
      {/* 项目议程 (module agenda, §34): this project's switch, kept on its host. */}
      {moduleTabs.filter((x) => x.tab === "agenda-settings" && x.entry).map((x) => (
        <div key={x.tab} id="project-settings-agenda-settings" data-project-settings-part="agenda-settings"><ModuleTabBody entry={x.entry!} hostId={hostId} projectId={id} /></div>
      ))}
      {/* 成员请示（试行） (module member-requests): this project's switch, kept on its host. */}
      {moduleTabs.filter((x) => x.tab === "member-requests-settings" && x.entry).map((x) => (
        <div key={x.tab} id="project-settings-member-requests-settings" data-project-settings-part="member-requests-settings"><ModuleTabBody entry={x.entry!} hostId={hostId} projectId={id} /></div>
      ))}
      {/* 项目可用 Profile (module profile-scope, owner 2026-12-15): which Profiles the members may use and the default. */}
      {moduleTabs.filter((x) => x.tab === "profile-scope-settings" && x.entry).map((x) => (
        <div key={x.tab} id="project-settings-profile-scope-settings" data-project-settings-part="profile-scope-settings"><ModuleTabBody entry={x.entry!} hostId={hostId} projectId={id} /></div>
      ))}
      {/* 主人变量 (module owner-variables): this project's switch and its values, kept on its host. */}
      {moduleTabs.filter((x) => x.tab === "owner-variables-settings" && x.entry).map((x) => (
        <div key={x.tab} id="project-settings-owner-variables-settings" data-project-settings-part="owner-variables-settings"><ModuleTabBody entry={x.entry!} hostId={hostId} projectId={id} /></div>
      ))}

      {/* MCP（项目层）: editable where the host has scoped-mcp (ProjectMcp). */}
      <div id="project-settings-mcp" data-project-settings-part="mcp"><ProjectMcpCard projectId={id} /></div>

      <ShellSection id="project-settings-danger" label={t("projects.danger")}>
      <section className="mt-8 rounded-xl border border-danger/40 bg-danger/5 px-4 py-3">
        <h3 className="mb-2 text-sm font-semibold text-danger-text">{t("projects.danger")}</h3>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm">{t("projects.archive")}</div>
            <div className="text-xs text-subtle">{t(members.length === 0 ? "projects.archiveHintEmpty" : "projects.archiveHint")}</div>
          </div>
          <button type="button" disabled={!!archiving} onClick={() => void archive()} className={btn({ danger: true, size: "sm" })} data-testid="project-archive">
            <Icon name="archive" size="xs" />
            {archiving ?? t("projects.archive")}
          </button>
        </div>
        {/* 永久删除项目 (project-permanent-delete-v1): the dialog previews first; an active project's preview asks to archive it. */}
        {deleteOffered && (
          <div className="mt-3 flex items-center gap-3 border-t border-danger/20 pt-3" data-project-delete-entry="">
            <div className="min-w-0 flex-1">
              <div className="text-sm">{t("projectDelete.settings")}</div>
              <div className="text-xs text-subtle">{t("projectDelete.settingsHint")}</div>
            </div>
            <button type="button" onClick={() => openProjectDelete({ hostId, projectId: id, name: displayName, badge: project.presentation.badge_label || displayName.slice(0, 1) || id.slice(0, 1), color: project.presentation.color })} className={btn({ danger: true, size: "sm" })} data-testid="project-delete-open">
              <Icon name="delete" size="xs" />
              {t("projectDelete.menu")}
            </button>
          </div>
        )}
      </section>
      </ShellSection>
        </ScopeBaseline>
      )}
      </div>
    </PageBody>
  );
}

/** The page body's width flag (lib/sizeFlags): narrow = under NARROW_PAGE_WIDTH. */
const BODY_FLAGS = { narrow: (box: Box) => box.width < NARROW_PAGE_WIDTH };

/**
 * 协作: this project's collaboration settings — external agents it may see, the projects it is linked with, then the
 * modules' `segment: "collab"` sections (自动审批规则). Host-wide ones (项目边界, message format, delivery, queues) stay in
 * 设置 › 协作.
 */
function ProjectCollab({ hostId, projectId, entries }: { hostId: string; projectId: string; entries: readonly { tab: string; entry: ProjectTabEntry | null }[] }) {
  const { t } = useI18n();
  const openSettings = useApp((s) => s.openSettings);
  return (
    <div data-project-collab="">
      <p className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-subtle">
        <span>{t("projects.collabIntro")}</span>
        <button type="button" onClick={() => openSettings("collab")} className="press rounded-sm text-accent hover:underline" data-open-global-collab="">
          {t("projects.collabGlobal")}<Icon name="go" size="xs" inline className="ml-1" />
        </button>
      </p>
      <ExternalAgentsSection projectId={projectId} />
      <ProjectLinksSection projectId={projectId} />
      {entries.map((x) => x.entry && <ModuleTabBody key={x.tab} entry={x.entry} hostId={hostId} projectId={projectId} />)}
    </div>
  );
}

/** Every project of the scope's hosts (switcher order), then the param's host when it is outside the scope; archived too. */
function useScopeProjects(hostId: string): { projects: HostProjectRef[]; known: boolean; loading: boolean } {
  const scope = useHostScope();
  const hostsState = useApp((s) => s.hosts);
  const sidebar = useApp((s) => s.sidebar);
  const byHost = useApp((s) => s.byHost);
  const features = useApp((s) => s.features);
  return useMemo(() => {
    const source = { hosts: hostsState, sidebar, byHost, features };
    const ids = scope.hostsInScope.map((h) => h.id);
    if (!ids.includes(hostId)) ids.push(hostId);
    const snapshots = ids.map((id) => [id, sidebarOf(source, id)] as const);
    const projects = snapshots.flatMap(([id, snap]) => [
      ...(snap?.projects?.projects ?? []).map((project) => ({ hostId: id, project, archived: false })),
      ...(snap?.projects?.archived_projects ?? []).map((project) => ({ hostId: id, project, archived: true })),
    ]);
    // Loading: a connected host of the view has no snapshot yet (not 「不提供」 while it is still on its way).
    const loading = snapshots.some(([id, snap]) => !snap && (scope.host(id)?.connected ?? id === hostId));
    return { projects, known: snapshots.some(([, snap]) => !!snap?.projects), loading };
  }, [scope.hostsInScope, scope.host, hostId, hostsState, sidebar, byHost, features]);
}

/**
 * The 项目 page (`projects.page`). No `project` (and no `tab`): 「全部项目」, the table of every project of the view
 * (owner 2026-11-25, option B). `project`: an id, or "__new__" for the 新建 form; `tab`; `host`: the project's host.
 */
export function ProjectsPage({ params: given }: { params: PageParams }) {
  // A Shelf page following the current conversation shows its project (lib/projectFollow).
  const following = isFollowing(given);
  const params = useFollowedParams(given);
  const projectId = params.project ?? null;
  const tab = params.tab ?? null;
  const { t } = useI18n();
  const scope = useHostScope();
  const hostId = params.host ?? scope.focus;
  useArchivedAgents(hostId);
  const { projects, known, loading } = useScopeProjects(hostId);
  // A 个人助理's coordination project is the assistant's, not a project of the list (stage 4, owner 2026-12-03): the
  // picker groups it under 个人助理 and a link by id still opens it.
  const paVersion = usePaAgentsVersion((s) => s.version);
  const listed = useMemo(() => {
    const own = paHostKeys().projects;
    return projects.filter((p) => !own.has(hostKey(p.hostId, p.project.project_id)));
  }, [projects, paVersion]); // eslint-disable-line react-hooks/exhaustive-deps -- paVersion: the assistants changed
  const facts = useProjectFacts(listed);
  const creating = projectId === NEW;
  const live = projects.filter((p) => !p.archived);
  // `project` names one; an older link with only a `tab` (组合框 「项目记忆」) opens the first project of the host.
  const selected = creating
    ? null
    : projectId
      ? (live.find((p) => p.hostId === hostId && p.project.project_id === projectId) ?? null)
      : params.tab
        ? (live.find((p) => p.hostId === hostId) ?? null)
        : null;
  const selectedKey = selected ? hostKey(selected.hostId, selected.project.project_id) : null;
  // 最近: projects opened on purpose, not each one a following page passes through.
  useEffect(() => {
    if (selectedKey && !following) noteProjectOpened(selectedKey);
  }, [selectedKey, following]);
  const newProject = () => openProject(NEW);
  return (
    <main className="flex min-w-0 flex-1">
      {creating ? (
        <NewProject fromStart={params.from === "start"} host={params.host} />
      ) : selected ? (
        <TargetHostContext.Provider value={selected.hostId}>
          <ProjectDetail
            key={hostKey(selected.hostId, selected.project.project_id)}
            project={selected.project}
            tab={tab}
            focus={params.focus ?? null}
            rotate={params.rotate === "1"}
            pick={params.pick === "add" || params.pick === "director" ? params.pick : null}
            successor={params.successor ?? null}
            following={following}
          />
        </TargetHostContext.Provider>
      ) : !known && loading ? (
        <div className="flex flex-1 items-center justify-center text-sm text-subtle" role="status" data-projects-loading="">{t("projects.loading")}</div>
      ) : !known ? (
        <div className="flex flex-1 items-center justify-center text-sm text-subtle">{t("projects.unavailable")}</div>
      ) : (
        <AllProjects facts={facts} newProject={newProject} />
      )}
    </main>
  );
}

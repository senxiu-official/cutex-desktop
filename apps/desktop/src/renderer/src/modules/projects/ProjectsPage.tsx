// Projects page (DESIGN §4.18): 全部项目, the 新建 form, or one project. A project has pages (project page v2, owner
// 2026-12-03; modules/projects/pages): 概览 · 成员 · 委托 · 成果 · 服务 · 记忆 · 设置 and any other module's tab. The page
// files own their content; this shell owns the project, the page switch, the pickers and dialogs. Membership and
// Director changes live only here, on 成员 (the list + MemberPicker).
import { PROJECT_COLOR_HEX_FEATURE } from "../../lib/projectColors";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useArchivedAgents } from "../../lib/useArchivedAgents";
import { displayWidth, isBadgeLabelError, projectBadgeWidth } from "../../lib/badgeWidth";
import { BadgeTextInput } from "../../components/BadgeTextInput";
import { Archive, ArrowRightLeft, Crown, FolderOpen, Shield, UserMinus, UserX } from "lucide-react";
import type { ProjectSummary } from "@cutex-desktop/protocol";
import type { ProjectMemoryView } from "../../../../shared/ipc";
import { useI18n, type MessageKey } from "../../i18n";
import { confirmDialog, openMenuFrom, type MenuEntry } from "../../lib/contextMenu";
import { shortenHome } from "../../lib/workspace";
import { useSidebarModel } from "../../lib/sidebarView";
import { ExternalAgentsSection, ProjectLinksSection } from "../../components/settings/SecuritySettings";
import { paHostKeys, usePaAgentsVersion } from "../../lib/paNames";
import { sidebarOf, useApp } from "../../store";
import type { PageParams } from "../slots";
import type { ProjectTabEntry } from "../../lib/projectTabs";
import { useProjectTabs } from "../../lib/projectTabsView";
import { useProjectAddonPages } from "../../lib/projectAddonsView";
import { openProject, openProjectFollow } from "./projectNav";
import { isFollowing, useFollowedParams } from "../../lib/projectFollow";
import { AgentList, type MemberControls } from "../../components/AgentList";
import { ProjectMemoryList } from "../../components/ProjectMemory";
import { PROJECT_MEMORY_FEATURE, PROJECT_MEMORY_INDEX_V2_FEATURE } from "../../../../shared/projectMemory";
import { ProjectMemoryPage } from "./MemoryPage";
import { PageBody } from "../../components/Page";
import { Button, FormFields, InfoTip, ScopeBaseline, SettingRow, SettingsGroup, Section, Select, TextInput, Toggle } from "../../components/settings/Form";
import { MEMBER_SETTINGS_FEATURE } from "../../../../shared/memberSettings";
import { ProjectColorPicker } from "../../components/ProjectColorPicker";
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
import type { ProjectIconChoice } from "../../lib/projectIcons";
import { setProjectIconOn, useProjectIcons } from "../../lib/projectIconSync";
import { pickDirectory, useFolderPickBlocked } from "../../lib/remoteMode";
import { workspaceRootErrorCode, workspaceRootErrorKey } from "../../lib/projectRoot";
import { services } from "../app";
import { isTerminalRotation, OWNER_ROTATION_FEATURE } from "../../../../shared/directorRotation";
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
import { loadProjectRotation, useProjectRotation } from "./rotationStore";
import { useUiPrefs } from "../../lib/prefs";
import { editProjectRemark } from "../../lib/projectMenus";
import { archiveProject, confirmProjectArchive } from "../../lib/projectArchive";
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
import { ModuleTabBody } from "./pages/ModuleTabBody";
import { AddonPageBody } from "./pages/ProjectAddons";
import { useProjectSlotProps } from "./pages/addonSummary";
import { landing, PAGE_COMPONENTS, projectPageTabs, tabId } from "./pages/registry";
import { NARROW_PAGE_WIDTH, type ProjectPageProps } from "./pages/types";
import { useSizeFlags, type Box } from "../../lib/sizeFlags";
import { useProjectMcp, useProjectMemory } from "./pages/data";

/** Pseudo project id for the "new project" form. */
const NEW = "__new__";

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Director choice in the 新建 form: none, a new agent (opens 新建智能体 next), or an existing agent id. */
const DIRECTOR_NONE = "";
const DIRECTOR_NEW = "__new_director__";

/** The 新建 form; multi-host (P1 step 2c): a host picker on top (★ Q10 default), the project and its Director come from / go to that host. */
function NewProject() {
  const target = useCreateHost();
  return (
    <TargetHostContext.Provider value={target.hostId}>
      <FormFields><NewProjectForm key={target.hostId} target={target} /></FormFields>
    </TargetHostContext.Provider>
  );
}

function NewProjectForm({ target }: { target: CreateHost }) {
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
  const [icon, setIcon] = useState<ProjectIconChoice | null>(null);
  /** The typed / picked folder; null = untouched: the suggestion (cutex-projects/<name> under the host home) applies. */
  const [typedDir, setDir] = useState<string | null>(null);
  /** 不存在就创建 (create_workspace_root), ticked by default. */
  const [createMissing, setCreateMissing] = useState(true);
  const [director, setDirector] = useState(DIRECTOR_NONE);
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
  // What this host already has under the name (active / archived), while typing (owner 2026-12-09).
  const named = projectNameState(sidebar?.projects, name);
  const nameTaken = named.match.kind === "active";
  // Why 创建 cannot act, with the fix (components/ReasonButton).
  const createReason = firstReason(
    !online && t("hostPicker.unavailable", { host: hostLabel }),
    !name.trim() && t("projects.reason.name"),
    nameTaken && t("projects.reason.nameTaken"),
    (badgeComposing || displayWidth(badge.trim()) > projectBadgeWidth(features)) && t(features.has("project-badge-wide") ? "projects.badgeHintWide" : "projects.badgeHint"),
    !dir.trim() && t("projects.reason.dir"),
    !optional && !director && t("projects.reason.director"),
  );
  const nameInput = useRef<HTMLDivElement>(null);
  const create = async () => {
    if (badgeComposing || displayWidth(badge.trim()) > projectBadgeWidth(features)) return;
    setError(null);
    setPartial(null);
    setBusy(true);
    try {
      const existing = director && director !== DIRECTOR_NEW ? director : null;
      // A free id on this host: an archived project of the same name keeps its own (the new one gets `-2` …).
      const { projectId: id } = await createWithFreeId(
        { listProjects: async () => (await api.sidebar()).projects ?? null, create: (spec) => createProject(api, spec, optional) },
        { id: named.id, presentation: { display_name: name.trim(), badge_label: badgeText, color }, workspaceRoot: dir.trim() || null, director: existing, createDirectory: createRoot && createMissing },
      );
      if (icon) void setProjectIconOn(hostId, id, icon);
      rememberCreateHost(hostId);
      // The new Director agent is created on the same host (its form opens preset to it).
      if (newDirector) services.ui.openPage("agent-config.newAgent", { project: id, director: "1", host: hostId });
      else {
        // The page lists every host of the scope: the new project opens in place.
        await refreshHostSidebar(hostId);
        openProject(id, undefined, hostId);
      }
    } catch (e) {
      if (e instanceof ProjectDirectoryError) {
        if (icon) void setProjectIconOn(hostId, e.projectId, icon);
        await refreshHostSidebar(hostId);
        setPartial(e.projectId);
      }
      // A refused directory (create_project's workspace_root, or the follow-up set_workspace_root).
      const rootError = workspaceRootErrorKey(e);
      setError(rootError ? withCode(t, t(rootError), workspaceRootErrorCode(e)) : isBadgeLabelError(e) ? t(features.has("project-badge-wide") ? "projects.badgeHintWide" : "projects.badgeHint") : isProjectIdTakenError(e) ? withCode(t, t("projects.idTaken"), "project_id_already_used") : errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const directorOptions = optional
    ? [{ value: DIRECTOR_NONE, label: t("projects.directorNone") }, { value: DIRECTOR_NEW, label: t("projects.directorNew") }, ...agents]
    : [{ value: DIRECTOR_NONE, label: "—" }, ...agents];
  return (
    <PageBody>
      {error && (
        <div className="mb-3 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger">
          {partial ? t("projects.directoryFailed", { error }) : error}
          {partial && (
            <button onClick={() => openProject(partial, "settings", hostId)} className="press ml-2 rounded-sm underline">
              {t("projects.openSettings")}
            </button>
          )}
        </div>
      )}
      <Section title={t("projects.basics")} hint={<>{t(optional ? "projects.newHintOptional" : "projects.newHint")}<span className="mt-1 block" data-form-host="">{t("hostPicker.opensOther", { host: hostLabel })}</span></>} actions={<ReasonButton className={`${btn({ variant: "primary" })} aria-disabled:opacity-50`} disabled={busy} reason={createReason} data-project-create=""
        onBlocked={() => nameInput.current?.querySelector("input")?.focus()} onClick={() => void create()}>{t("projects.create")}</ReasonButton>}>
        {target.mode !== "none" && (
          <SettingRow
            agents="none"
            source="local"
            label={t("hostPicker.label")}
            hint={!online ? <span className="text-warn">{t("hostPicker.unavailable", { host: hostLabel })}</span> : undefined}
          >
            <HostPicker value={hostId} onChange={target.setHostId} mode={target.mode} title={t("hostPicker.createTitle")} />
          </SettingRow>
        )}
        <SettingRow agents="none" source={["host", "local"]} label={t("projects.name")} info={t("projects.icon.hint")}>
          <div ref={nameInput} className="flex w-full min-w-0 max-w-sm items-center gap-2" data-project-name-field="">
            <span className="shrink-0"><ProjectIconPicker value={icon} onIcon={setIcon} badge={badgeText || "?"} color={color} onColor={setColor} colorHex={features.has(PROJECT_COLOR_HEX_FEATURE)} /></span>
            <div className="min-w-0 flex-1"><TextInput width="w-full" value={name} onChange={setName} label={t("projects.name")} /></div>
          </div>
          <ProjectNameHint hostId={hostId} match={named.match} id={named.id} form="project" onError={setError}
            onOpen={(id) => openProject(id, undefined, hostId)} onRestored={(id) => openProject(id, undefined, hostId)} />
        </SettingRow>
        <SettingRow agents="none" source="host" label={t("projects.badge")} info={t(features.has("project-badge-wide") ? "projects.badgeHintWide" : "projects.badgeHint")}>
          <BadgeTextInput value={badge} onChange={setBadge} maxWidth={projectBadgeWidth(features)} onCompositionChange={setBadgeComposing} aria-label={t("projects.badge")} placeholder={autoBadge(name, projectBadgeWidth(features))} className="w-20 rounded border border-border bg-background px-2 py-1 text-sm outline-none focus:border-accent" />
        </SettingRow>
        <SettingRow agents="none" source="host" label={t("projects.color")} info={t("projects.colorHint")}>
          <ProjectColorPicker value={color} onChange={setColor} hex={features.has(PROJECT_COLOR_HEX_FEATURE)} preview={{ badge: badgeText || "?", icon }} />
        </SettingRow>
        <SettingRow agents="next" source="host" label={t("projects.directory")} hint={<>{t(createRoot ? "projects.directoryCreateHint" : "projects.directoryNewHint")}{typedDir === null && suggestion ? <span className="mt-0.5 block">{t("projects.dirSuggested")}</span> : null}</>}>
          <div className="flex w-full min-w-0 max-w-xl flex-wrap items-center gap-1.5" data-project-directory-field="">
            <div className="min-w-0 flex-1 basis-48"><TextInput width="w-full" mono value={dir} onChange={setDir} label={t("projects.directory")} placeholder={t("projects.dirPlaceholder")} /></div>
            <Button
              disabled={pickBlocked}
              onClick={() =>
                void pickDirectory(dir.trim() || undefined, hostId).then((picked) => {
                  if (picked) setDir(picked);
                })
              }
            >
              <FolderOpen size={13} className="mr-1 inline" />
              {t("agent-config.newAgent.pickFolder")}
            </Button>
            {createRoot && (
              <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted" data-project-create-missing="">
                <input type="checkbox" checked={createMissing} onChange={(e) => setCreateMissing(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--accent)]" />
                {t("projects.createMissing")}
                <InfoTip>{t("projects.createMissingInfo")}</InfoTip>
              </label>
            )}
          </div>
        </SettingRow>
        <SettingRow agents="hostNowRuntimeNext" source="host" label={t("sidebar.director")} hint={optional ? t(newDirector ? "projects.directorNewHint" : "projects.directorHint") : t("projects.directorLegacyHint")}>
          <Select value={director} options={directorOptions} onChange={setDirector} />
        </SettingRow>
        {!optional && agents.length === 0 && <p className="py-2 text-xs text-warn">{t("projects.noIndependent")}</p>}
      </Section>
    </PageBody>
  );
}

/** `following`: the page follows the current conversation (lib/projectFollow): its page links keep following. */
function ProjectDetail({ project, tab: tabParam, focus: focusParam, rotate, pick, following }: { project: ProjectSummary; tab: string | null; focus: string | null; rotate: boolean; pick: PickerMode | null; following: boolean }) {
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
  const pageTabs = useMemo(() => projectPageTabs(moduleTabs, addonPages), [moduleTabs, addonPages]);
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
  const [colorSaving, setColorSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const allServices = useHostData(hostId)?.services;
  const projectServices = useMemo(() => (allServices ?? []).filter((s) => s.projectId === project.project_id), [allServices, project.project_id]);
  const { memory, reload: reloadMemory } = useProjectMemory(project.project_id);
  const mcp = useProjectMcp(project.project_id);
  const id = project.project_id;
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
  const grantedOperators = operatorIds(operatorWorkspace);
  const memberIds = useMemo(() => new Set(members.map((s) => s.cutexSessionId)), [members]);
  // 职责 (cutex project-member-scope-v1): read again whenever 成员 opens (the Director may have changed them).
  useEffect(() => { if (page === "members") void refreshMemberScopes(hostId); }, [page, hostId, id]);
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
  // 轮换主管 (owner-rotation): the dialog, opened here or from the agent menu (param rotate=1).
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
  useEffect(() => {
    if (pick === "add" && owner) setPicker("add");
    else if (pick === "director" && canPickDirector) setPicker("director");
  }, [pick, owner, canPickDirector]);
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
  const addMembers = async (ids: string[]) => {
    const failed: Record<string, string> = {};
    // One at a time: each add advances the project revision the next one is fenced with.
    for (const sid of ids) {
      try {
        await mutate({ kind: "add_member", cutex_session_id: sid });
      } catch (e) {
        failed[sid] = errorText(e);
      }
    }
    return failed;
  };
  /** 设为 Director: assign (no Director) or switch (rotate_director, after a confirm naming its consequences). */
  const makeDirector = async (row: Pick<AgentRow, "id" | "name">): Promise<boolean> => {
    // The cached roster can be loading after a grant; always check the canonical successor role.
    const roster = await api.projectRead(id);
    if (operatorIds(roster).has(row.id)) {
      setError(t("projects.operatorSuccessor", { name: row.name }));
      return false;
    }
    const current = project.director_cutex_session_id;
    if (current) {
      const ok = await confirmDialog(t("projects.switchDirectorConfirm", { from: nameOf(current), to: row.name }), false, { ok: t("projects.switchDirectorOk"), cancel: t("projects.picker.cancel") });
      if (!ok) return false;
      await mutate({ kind: "rotate_director", successor_cutex_session_id: row.id });
    } else {
      await mutate({ kind: "assign_director", cutex_session_id: row.id });
    }
    return true;
  };
  // Armed in place (the row's `armed`): a member is added back from the picker; the agent itself stays.
  const detachOne = async (row: Pick<AgentRow, "id" | "name">) => {
    await run(() => api.projectMutation(id, fresh(), { kind: "detach_member", cutex_session_id: row.id }));
  };
  const memberControls: MemberControls | undefined = owner
    ? {
        directorId: project.director_cutex_session_id ?? null,
        detach: (sid) => mutate({ kind: "detach_member", cutex_session_id: sid }),
        rowMenu: (row): MenuEntry[] => {
          const isDirector = row.id === project.director_cutex_session_id;
          if (isDirector) {
            return [
              // 轮换 (handoff + a new successor; the same item as the agent menu's, which then leaves it out).
              rotationOn && { label: t("projects.rotation.menu"), icon: <ArrowRightLeft size={14} />, onSelect: () => setRotating(true) },
              switchOn && { label: t("projects.changeDirector"), icon: <Crown size={14} />, disabled: rotationRunning, title: rotationRunning ? t("projects.directorRotating") : undefined, onSelect: () => setPicker("director") },
              optional && {
                label: t("projects.clearDirector"),
                icon: <UserX size={14} />,
                danger: true,
                disabled: rotationRunning,
                title: rotationRunning ? t("projects.clearDirectorRotating") : undefined,
                armed: t("projects.clearDirectorArmed", { name: row.name }),
                onSelect: () => void run(() => api.projectMutation(id, fresh(), { kind: "clear_director" })),
              },
              { label: t("projects.detach"), icon: <UserMinus size={14} />, disabled: true, title: t("projects.detachDirectorBlocked"), onSelect: () => {} },
            ].filter(Boolean) as MenuEntry[];
          }
          const canMake = hasDirector ? switchOn : optional;
          return [
            canManageOperators && memberIds.has(row.id) && {
              label: t((grantedOperators.has(row.id) ? "projects.revokeOperator" : "projects.setOperator") as MessageKey),
              icon: <Shield size={14} />,
              disabled: !!operatorBusy,
              onSelect: () => void changeOperator(row, !grantedOperators.has(row.id)),
            },
            canMake && {
              label: t("projects.setDirector"),
              icon: <Crown size={14} />,
              disabled: rotationRunning,
              title: rotationRunning ? t("projects.directorRotating") : undefined,
              onSelect: () => void makeDirector(row).catch((e) => setError(errorText(e))),
            },
            { label: t("projects.detach"), icon: <UserMinus size={14} />, danger: true, armed: t("projects.detachArmed", { name: row.name }), onSelect: () => void detachOne(row) },
          ].filter(Boolean) as MenuEntry[];
        },
      }
    : undefined;
  const directorButton = canPickDirector && (
    <Button disabled={rotationRunning} onClick={() => setPicker("director")}>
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
      setError(isBadgeLabelError(e) ? t(features.has("project-badge-wide") ? "projects.badgeHintWide" : "projects.badgeHint") : errorText(e));
    }
  };
  // A colour from the icon picker applies at once (with the *saved* name / badge, so half-typed
  // form edits don't ride along); the rest of the form keeps its explicit 保存.
  const applyColor = (c: string) => {
    if (colorSaving) return;
    setColorSaving(true);
    // Retain the current colour until the host accepts it (older hosts may reject RGB).
    void run(async () => {
      await api.projectPresentation(id, { authorityEpoch: project.authority_epoch, presentationRevision: project.presentation.revision ?? 0 }, { display_name: project.presentation.display_name, badge_label: project.presentation.badge_label, color: c });
      if (saved.current.id === id) setColor(c);
    }).finally(() => setColorSaving(false));
  };
  const dirty = name !== project.presentation.display_name || badge !== project.presentation.badge_label || color !== project.presentation.color;
  const displayName = project.presentation.display_name;
  const deleteOffered = useProjectDeleteAvailable(hostId);

  // Archive is restorable (confirm by risk): one plain dialog, no typed name. With a live Director it offers
  // 「同时归档主管」 (lib/projectArchive: project first, then the Director); on a host with project-archive-members,
  // 「同时归档成员」 instead (the host archives them and lists the skipped ones).
  const archive = async () => {
    const director = directorSession && directorSession.lifecycle !== "retired" ? directorSession : null;
    const answer = await confirmProjectArchive({ displayName, memberCount: members.length, director, hostId, t });
    if (!answer.ok) return;
    setError(null);
    try {
      await archiveProject({ hostId, projectId: id, displayName, expected, directorId: director?.cutexSessionId ?? null, withDirector: answer.withDirector, withMembers: answer.withMembers, actionId: answer.actionId, t });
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
    pick: { add: owner ? () => setPicker("add") : null, director: canPickDirector && !rotationRunning ? () => setPicker("director") : null },
  };
  // A part asked for (设置 › 协作, 可见用户): scrolled to once it is there.
  useEffect(() => {
    if (page !== "settings" || !focus) return;
    pageEl.current?.querySelector(`#project-settings-${focus}`)?.scrollIntoView({ block: "start" });
  }, [page, focus]);

  // Lists and boards take the wide column; 设置 (forms) keeps the reading width (owner 2026-12-03).
  return (
    <PageBody width={page === "settings" ? "reading" : "wide"}>
      {error && <p className="mb-3 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger">{error}</p>}
      {rotationRunning && rotation && !rotating && (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-xs">
          <ArrowRightLeft size={13} className="shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate">{tNodes(t, "projects.rotation.banner", { from: <EntityMention entity={{ kind: "agent", id: rotation.predecessor.cutexSessionId, name: rotation.predecessor.name }}>{rotation.predecessor.name}</EntityMention>, to: rotation.successorSpec.name, state: t(`projects.rotation.state.${rotation.state}` as MessageKey) })}</span>
          <button onClick={() => setRotating(true)} className="press shrink-0 rounded-sm text-accent hover:underline">
            {t("projects.rotation.view")}
          </button>
        </div>
      )}
      {rotating && <DirectorRotationDialog project={project} director={directorSession} onClose={closeRotation} />}

      {/* No 项目目录 yet (owner 2026-12-09): members cannot start; set it here instead of hunting for 设置 → 项目目录. */}
      {owner && !project.workspace_root && page !== "settings" && <ProjectRootPrompt hostId={hostId} project={project} remote={remote} className="mb-3 rounded-lg border border-warn/30 bg-warn/5 px-3 py-2" />}
      <div ref={(el) => { pageEl.current = el; return bodyRef(el); }} data-project-page-body={page}>
      {current.kind === "module" && current.slot.entry && <ModuleTabBody entry={current.slot.entry} hostId={hostId} projectId={id} />}
      {current.kind === "addon" && <AddonPageBody entry={current.entry} props={slotProps} />}
      {current.kind === "page" && PageComponent && <PageComponent {...pageProps} />}
      {current.kind === "page" && current.meta.moduleTab && (() => {
        const moduleTab = current.meta.moduleTab;
        const entry = moduleTabs.find((x) => x.tab === moduleTab)?.entry;
        return entry ? <ModuleTabBody entry={entry} hostId={hostId} projectId={id} /> : null;
      })()}
      {/* 协助本项目的助理 (owner 2026-12-02): read-only, above the members. */}
      {page === "members" && <ProjectAssistantsCard hostId={hostId} projectId={id} heading />}
      {/* 成员 (owner 2026-12-03, project page v2): the title and the owner's buttons over the card, as on 概览. */}
      {page === "members" && (
        <>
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
          {/* 成员工作树 (managed-worktrees-ownership-v1): each member's checkouts; nothing on older hosts. */}
          {features.has(MANAGED_WORKTREES_OWNERSHIP_FEATURE) && <MemberWorktrees hostId={hostId} projectId={id} members={members} canRegister={owner} />}
          {/* 主管交接历史 (owner 2026-12-03): under the members; nothing while there is no record. */}
          <div className="mt-6">
            <DirectorPanel hostId={hostId} projectId={id} nameOf={(sid, fallback) => (sid ? (nameOf(sid) === sid ? (fallback ?? sid) : nameOf(sid)) : null)} page />
          </div>
          {/* 归档与退休 (owner 2026-12-03: moved here from the 委托树 workspace; the delegations module's part). */}
          {moduleTabs.filter((x) => x.tab === "delegation-members" && x.entry).map((x) => (
            <div key={x.tab} className="mt-6" data-project-members-part="delegation-members"><ModuleTabBody entry={x.entry!} hostId={hostId} projectId={id} /></div>
          ))}
        </>
      )}
      {picker && (
        <MemberPicker
          mode={picker}
          project={project}
          onClose={closePicker}
          onAddFirst={() => setPicker("add")}
          onRotate={rotationOn && hasDirector ? () => {
            setPicker(null);
            setRotating(true);
          } : null}
          onAdd={addMembers}
          onPickDirector={makeDirector}
        />
      )}
      {page === "memory" && (
        <>
      <Section title={t("projects.memory")} hint={memory ? `${t("projects.memoryHint")} · ${shortenHome(memory.dir)}` : t("projects.memoryHint")}>
        <SettingsGroup agents="none" source="host">
          {/* cutex project-memory-index-v2: groups, area filter, search, 需要处理 and a generated index; older hosts keep the list. */}
          {features.has(PROJECT_MEMORY_INDEX_V2_FEATURE)
            ? <ProjectMemoryPage hostId={hostId} projectId={id} memory={memory} editable={features.has(PROJECT_MEMORY_FEATURE)} onChanged={reloadMemory} />
            : <ProjectMemoryList hostId={hostId} projectId={id} memory={memory} editable={features.has(PROJECT_MEMORY_FEATURE)} onChanged={reloadMemory} />}
        </SettingsGroup>
      </Section>

        </>
      )}
      {page === "settings" && (
        <ScopeBaseline source="host">
      <Section
        title={t("projects.basics")}
        actions={
          dirty && (
            <Button
              primary
              disabled={badgeComposing || displayWidth(badge.trim()) > projectBadgeWidth(features)}
              onClick={() =>
                !badgeComposing && displayWidth(badge.trim()) <= projectBadgeWidth(features) && void run(() =>
                  api.projectPresentation(id, { authorityEpoch: project.authority_epoch, presentationRevision: project.presentation.revision ?? 0 }, { display_name: name.trim(), badge_label: badge.trim(), color }),
                )
              }
            >
              {t("settings.save")}
            </Button>
          )
        }
      >
        <SettingRow agents="none" source={["host", "local"]} label={t("projects.name")} info={t("projects.icon.hint")}>
          <div className="flex items-center gap-2">
            <ProjectIconPicker hostId={hostId} projectId={id} badge={badge.trim() || name.trim().slice(0, 1) || project.presentation.display_name.slice(0, 1)} color={color} onColor={applyColor} colorHex={features.has(PROJECT_COLOR_HEX_FEATURE)} disabled={colorSaving} />
            <TextInput width="w-56" value={name} onChange={setName} />
          </div>
        </SettingRow>
        {/* The ID (owner 2026-12-06): renaming keeps it, agents and tools know the project by it. Read-only, copyable. */}
        <SettingRow agents="none" source="host" readOnly label={t("projects.idLabel")} info={t("projects.idInfo")}>
          <IdCopy id={id} attr="data-project-id" />
        </SettingRow>
        <SettingRow agents="none" source="host" label={t("projects.badge")} info={t(features.has("project-badge-wide") ? "projects.badgeHintWide" : "projects.badgeHint")}>
          <BadgeTextInput key={`${hostId}:${id}`} value={badge} onChange={setBadge} maxWidth={projectBadgeWidth(features)} onCompositionChange={setBadgeComposing} aria-label={t("projects.badge")} className="w-20 rounded border border-border bg-background px-2 py-1 text-sm outline-none focus:border-accent" />
        </SettingRow>
        {/* Saved at once, like the colour in the icon picker (the 保存 above is for the name and the badge). */}
        <SettingRow agents="none" source="host" label={t("projects.color")} info={t("projects.colorHint")}>
          <ProjectColorPicker value={color} onChange={applyColor} hex={features.has(PROJECT_COLOR_HEX_FEATURE)} disabled={colorSaving} preview={{ badge: badge.trim() || name.trim().slice(0, 1) || project.presentation.display_name.slice(0, 1), icon: projectIcon(projectIcons, hostId, id) }} />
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
          <SettingRow agents="next" source="host" label={t("projects.directorUltrafast")} info={t("projects.directorUltrafastInfo")}>
            <Toggle label={t("projects.directorUltrafast")} checked={operatorWorkspace?.allow_director_ultrafast === true} disabled={ultrafastSaving || !operatorWorkspace} onChange={(on) => void setDirectorUltrafast(on)} />
          </SettingRow>
        )}
      </Section>

      {/* 协作 (owner 2026-12-03: the former 协作 segment is a part of 设置) and the modules' parts (可见用户). */}
      <div id="project-settings-collab" data-project-settings-part="collab">
        <ProjectCollab hostId={hostId} projectId={id} entries={moduleTabs.filter((x) => x.entry?.item.segment === "collab")} />
      </div>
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

      <Section title={t("projects.mcp")} hint={t("projects.mcpHint")}>
        {mcp === undefined && <p className="py-2 text-xs text-subtle">…</p>}
        {mcp === null && <p className="py-2 text-xs text-subtle">{t("projects.unavailable")}</p>}
        {mcp && Object.keys(mcp.servers).length === 0 && <p className="py-2 text-xs text-subtle">{t("projects.mcpNone")}</p>}
        {mcp &&
          Object.entries(mcp.servers).map(([server, cfg]) => (
            <SettingRow readOnly key={server} agents="next" source="host" label={server} hint={JSON.stringify(cfg).slice(0, 120)}>
              <span />
            </SettingRow>
          ))}
      </Section>

      <section className="mt-8 rounded-xl border border-danger/40 bg-danger/5 px-4 py-3">
        <h3 className="mb-2 text-sm font-semibold text-danger">{t("projects.danger")}</h3>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm">{t("projects.archive")}</div>
            <div className="text-xs text-subtle">{t(members.length === 0 ? "projects.archiveHintEmpty" : "projects.archiveHint")}</div>
          </div>
          <button onClick={() => void archive()} className="press-solid flex shrink-0 items-center gap-1 rounded-md bg-danger-solid px-3 py-1 text-xs font-medium text-white hover:brightness-95">
            <Archive size={13} />
            {t("projects.archive")}
          </button>
        </div>
        {/* 永久删除项目 (project-permanent-delete-v1): the dialog previews first; an active project's preview asks to archive it. */}
        {deleteOffered && (
          <div className="mt-3 flex items-center gap-3 border-t border-danger/20 pt-3" data-project-delete-entry="">
            <div className="min-w-0 flex-1">
              <div className="text-sm">{t("projectDelete.settings")}</div>
              <div className="text-xs text-subtle">{t("projectDelete.settingsHint")}</div>
            </div>
            <button type="button" onClick={() => openProjectDelete({ hostId, projectId: id, name: displayName })} className={btn({ danger: true, size: "sm" })} data-testid="project-delete-open">
              <Icon name="delete" size="xs" />
              {t("projectDelete.menu")}
            </button>
          </div>
        )}
      </section>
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
        <NewProject />
      ) : selected ? (
        <TargetHostContext.Provider value={selected.hostId}>
          <ProjectDetail
            key={hostKey(selected.hostId, selected.project.project_id)}
            project={selected.project}
            tab={tab}
            focus={params.focus ?? null}
            rotate={params.rotate === "1"}
            pick={params.pick === "add" || params.pick === "director" ? params.pick : null}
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

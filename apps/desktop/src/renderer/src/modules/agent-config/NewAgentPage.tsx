import { create as createStore } from "zustand";
import { modalitiesAllowImages } from "../../lib/modelModalities";
import { CreationRuntimeTag } from "../../components/CreationRuntimeTag";
import { NewAgentRuntimePicker } from "./NewAgentRuntimePicker";
import { dshLaunchFromForm } from "../../lib/dshLaunch";
import { profileProblems } from "../../lib/profileCards";
import { profileRuntimeAvailable } from "../../lib/profileKind";
import { createVariantId, variantEffort, variantCreateRefusalKey } from "../../lib/profileVariants";import { defaultVariantOf, primaryVariantOwnsDefaults, variantsOf, variantsOn, rowResolution, runtimeModelChoices, claudeCatalogChoices, claudeShortName, isClaudeCatalog } from "@cutex-desktop/cutex-client/models";
// New agent (DESIGN §3.1): cutex `POST /v2/human/agents` — name, project, directory, profile,
// start now, and (human-create-session) floating per-thread launch options beside the composer.
// One agent = one cutex session = one native thread. With cutex `project-optional-director` the
// project list also offers 「新项目…」 (create_project, then the agent joins it) and the new agent
// can become the project's Director (assign_director; params.director = "1" from the projects page).
// Multi-host (P1 step 2c, RFC §9.2): a host picker on top (★ Q10 default; params.host presets it,
// params.project without a host = the focus host's project); everything the form loads and creates
// goes to that host (lib/targetHost), and the new agent opens there.
// Claude profiles (cutex human-agent-claude): Advanced keeps model / effort and shows the profile's
// write / exec rules instead of the Codex-only sandbox / approval / network / writable roots; a
// host without the capability greys Claude profiles out (lib/newAgentClaude).
// Profile auto-pick (cutex profile-auto-pick, design 041): the profile list picks the provider first;
// its account defaults to 「自动（推荐 …）」 (lib/newAgentAutoPick) — cutex picks when it creates.
import { isImeComposing } from "../../lib/ime";
import { effectiveDefaultEffort } from "../../../../shared/effortFallback";
import { displayWidth, isBadgeLabelError, projectBadgeWidth } from "../../lib/badgeWidth";
import { BadgeTextInput } from "../../components/BadgeTextInput";
import { effortName as levelName, effortText, effortTip, launchEffortShown, resolutionShown, unsetChoice } from "../../lib/effortDisplay";import { unlistedModel } from "../../lib/models";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MenuLayersContext, menuLayerContains, useMenuLayers } from "../../lib/menuLayers";
import type { SessionAvatar } from "@cutex-desktop/protocol";
import type { SkillMetadata, SkillsListResponse } from "@cutex-desktop/protocol/codex/v2";
import { LOCAL_HOST_ID } from "../../../../shared/hosts";
import { CLAUDE_MAX_IMAGE_BYTES, MAX_IMAGE_BYTES, type ProfileItem, type ProfileModelsView, type SidebarSnapshot } from "../../../../shared/ipc";
import { dataUrlBytes, MAX_EXTRA_INPUTS, type DraftImage } from "../../../../shared/input";
import { SANDBOX_MODES, BUILTIN_THREAD_DEFAULTS, LAUNCH_PERMISSION_KEYS, formWithDefaults, hostDefaultsKnown, launchFromForm, readNewThreadDefaults, type ClaudeLaunchMode, type HostDefaultsStatus, type LaunchForm, type LaunchPermissions } from "../../../../shared/launch";
import { useI18n, type MessageKey } from "../../i18n";
import { ReasonButton } from "../../components/ReasonButton";
import { modelControlTitle, useModelName } from "../../lib/modelDisplay";
import { cachedProfileList, loadProfileList } from "../../lib/profileSnapshot";
import { useOrderedProfiles } from "../../lib/profileOrder";
import { useTrackOverlay } from "../../lib/openOverlays";
import { profileColor } from "../../lib/profileLook";
import { saveAgentPicture } from "../../lib/agentPicture";
import { AgentAvatarPicker } from "../../components/AgentAvatarPicker";
import { AVATAR_COLOR_FEATURE, HUMAN_AGENT_AVATAR_MODE_FEATURE } from "../../lib/avatar";
import { PROJECT_COLOR_HEX_FEATURE } from "../../lib/projectColors";
import { EntityIcon } from "../../components/EntityIcon";
import { projectEntity } from "../../lib/entityIcon";
import { noteFolderAgent } from "../../lib/startState";
import { preparedFolder } from "../../lib/firstConversation";
import { pickDirectory, useFolderPickBlocked, useImagePickBlocked } from "../../lib/remoteMode";
import { imageFileToDataUrl } from "../../lib/images";
import { pickHostImagesForDraft, useImageDraftSignal } from "../../lib/draftImagePicker";
import { draftSubmit, hasDraftContent } from "../../lib/pendingChat";
import { appendToken } from "../../lib/composerTools";
import { getUiPrefs, setUiPref, useUiPrefs } from "../../lib/prefs";
import { newAgentStyleAvatar } from "../../lib/avatarStyleAssign";
import { portraitRefOf } from "../../lib/portraitPacks";
import { leaveFirstAvatarToCreator } from "../../lib/portraitSave";
import { writeMetadataRetrying } from "../../lib/metadataRetry";
import { modelFamily } from "../../lib/avatarThemes";
import { projectIcon } from "../../lib/projectIcons";
import { autoBadge, CREATE_ROOT_FEATURE, createProject, ensureNewProject, isProjectIdTakenError, OPTIONAL_DIRECTOR_FEATURE, ProjectNameTakenError, sameProjectElsewhere, slugifyProjectId, suggestedProjectDir } from "../../lib/projectCreate";
import { hostKey } from "../../lib/hostKeys";
import { joinShownView } from "../../lib/sidebarViewActions";
import { workspaceRootErrorCode, workspaceRootErrorKey } from "../../lib/projectRoot";
import { ProjectNameHint, projectNameState } from "../../components/ProjectNameHint";
import { ProjectRootPrompt } from "../../components/ProjectRootPrompt";
import { Icon } from "@cutex-desktop/ui-icons";
import { ProjectKindChoice, type ProjectKind } from "./ProjectKindChoice";
import { useHostHomeOf } from "../../lib/hostHome";
import { firstReason } from "../../lib/disabledReason";
import { withCode } from "../../lib/unknownCode";
import { ProjectIconPicker } from "../../components/ProjectIconPicker";
import type { ProjectIconChoice } from "../../lib/projectIcons";
import { setProjectIconOn, useProjectIconDraft, useProjectIcons } from "../../lib/projectIconSync";
import { useHostScope } from "../../lib/useHostScope";
import { ComponentNotice } from "../../components/ComponentCard";
import { CLAUDE_RUNTIME_COMPONENT, componentBlocks } from "../../lib/componentCard";
import { ACP_RUNTIME_INFO, acpRuntimeAvailable, isAcpRuntime, type AcpRuntime } from "../../lib/acpRuntimes";
import { ACP_APPROVALS, ACP_CREATE_PERMISSIONS_FEATURE, acpCreateLaunch, acpPermissionFields, type AcpApproval, type AcpSandbox } from "../../lib/acpPermissions";
import { permissionFallbackText } from "../../lib/permissionFallback";
import { runtimeEfforts, variantCatalogModels, variantCatalogView } from "../../lib/runtimeChoices";import { useComponentState } from "../../lib/componentView";
import { claudeLaunchFromForm, claudeLaunchModes, effectiveProfile, HUMAN_AGENT_CLAUDE_FEATURE, isClaudeCreatorRefusal, isClaudeProfile, shownClaudeMode } from "../../lib/newAgentClaude";
import { FirstAgentNotice } from "../../components/FirstAgentNotice";
import { canRetryRetained, firstAgent, firstAgentIssue, unresolvedFor, useRetainedCreate, useUnresolvedCreate, type FirstAgentIssue } from "../../lib/firstAgent";
import { NewAgentStepError, NO_PROGRESS, type NewAgentProgress, type NewAgentStep } from "../../lib/newAgentSteps";
import { isHostBusyActionPending } from "../../lib/hostBusyActions";
import { ProjectColorButton } from "../../components/ProjectColorPicker";
import { ProjectBadge } from "../../components/ProjectBadge";
import { shortenHome } from "../../lib/workspace";
import { WorktreeChoice } from "../../components/WorktreeChoice";
import { MANAGED_WORKTREES_CREATE_FEATURE, recordWorktree, useWorktreeBase, worktreeChoiceShown, worktreeErrorWords, type WorktreeChoice as WorktreeChoiceValue } from "../../lib/managedWorktrees";
import { RequestIdentity, worktreeErrorCode, worktreeRetryable } from "@cutex-desktop/cutex-client/worktrees";
import { TargetHostContext, useFocusHostId, useTargetApi, useTargetFeatures, useTargetSidebar } from "../../lib/targetHost";
import { rememberCreateHost, useCreateHost, type CreateHost } from "../../lib/useCreateHost";
import { draftFits, dropNewAgentDraft, keepNewAgentDraft, keptNewAgentDraft } from "../../lib/newAgentReturn";
import { setSettingsHost } from "../../lib/settingsHost";
import { HostPicker } from "../../components/HostPicker";
import { AssistantChoice } from "./AssistantChoice";
import { PERSONAL_ASSISTANTS_FEATURE } from "../../../../shared/personalAssistants";
import { useApp } from "../../store";
import { apiFor, bridge } from "../../bridge";
import type { PageParams } from "../slots";
import { WritableRootsEditor } from "../../components/LaunchOptions";
import { LaunchAttachments, LaunchComposer, LaunchDock, LaunchFieldsBox, LaunchIntro, LaunchPage } from "../../components/LaunchPage";
import { profileProvider } from "../../lib/provider";
import { autoProfile, PROFILE_AUTO_PICK_FEATURE, type AutoPickPreview } from "../../../../shared/profileAutoPick";
import { groupOffersAuto, isAutoPickRefusal, pickDetails, pickReason, profileForFamily, providerGroups, QUOTA_EXCLUSIONS, resolveAuto } from "../../lib/newAgentAutoPick";
import { claudeTokenHintKey, useClaudeTokenHints } from "../../lib/claudeTokenHint";
import { ChipDivider, EffortPicker, ProfileQuota } from "../../components/Composer";
import { ComposerTools } from "../../components/ComposerTools";
import { Menu, Popover } from "../../components/Menu";
import { ModelPicker } from "../../components/ModelPicker";
import { LAUNCH_FOR_MODE, LAUNCH_REVIEWER_FEATURE, PERMISSION_MODES, permissionModeOfLaunch, reviewerForCreate } from "@cutex-desktop/cutex-client/permissions";
import { Button, ErrorNote, FormFields, Segmented, SettingRow, Select, TextInput, Toggle } from "../../components/settings/Form";
import { useOwnerWindow } from "../../lib/ownerContext";
import { useProfileScope } from "../../lib/profileScope";
import { ProfileScopeTag } from "../../components/ProfileScopeTag";
import { MEMORY_INJECTION_FEATURE } from "../../../../shared/memoryInjection";
import { SESSION_AVATAR_FEATURE, uploadAgentPicture } from "../../lib/agentPictureUpload";

const INDEPENDENT = "";
/** cutex can give a cwd-less, project-less `POST /v2/human/agents` a scratch workspace. Not
 *  implemented yet (cutex answers `cwd_required`; TODO.md) — until a host reports it, an
 *  independent agent needs a directory. */
const HUMAN_AGENT_SCRATCH_FEATURE = "human-agent-scratch-cwd";
/** Project dropdown entry: create a new project (optional-Director cutex only). */
const NEW_PROJECT = "__new_project__";
/** Example workspace path for this computer (the local host); a remote host gets a POSIX one. */
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

const formFrom = (d: LaunchPermissions): LaunchForm => ({ ...d, writableRoots: [...d.writableRoots], model: "", reasoningEffort: "" });

/** Chip body: the label gives way before the value (LaunchPage.css); the full text is the tooltip. */
function LaunchValue({ label, value, icon, title }: { label: string; value: string; icon?: ReactNode; /** Default "label: value". */ title?: string }) {
  return <span className="launch-value" data-tip={title ?? `${label}: ${value}`}><span className="launch-value-label text-subtle">{label}</span>{icon}<span className="launch-value-text text-foreground">{value}</span><Icon name="expand" size="xs" className="ml-auto shrink-0 text-subtle" /></span>;
}

/** Small, separate panels keep launch choices beside the composer without a scrolling form. */
function LaunchModelPanel({ profile, catalog, form, touched, onChange, onReset, runtime = null, variantModel = null }: {
  profile: string | null;
  /** An ACP runtime (DSH, Kimi): its own model names / efforts when the catalog has none (lib/runtimeChoices). */
  runtime?: AcpRuntime | null;
  /** A secondary variant's default model (no catalog of its own). */
  variantModel?: string | null;
  catalog: ProfileModelsView | null;
  form: LaunchForm;
  touched: boolean;
  onChange(patch: Partial<LaunchForm>): void;
  onReset(): void;
}) {
  const { t } = useI18n();
  const modelName = useModelName();
  const models = catalog?.models ?? [];
  const selected = catalog?.selectedModel ?? variantModel;
  // An ACP runtime without a catalog row (a DSH variant of another Profile, an unread list): its own names (lib/runtimeChoices).
  const runtimeNames = runtime && !models.length ? (runtimeModelChoices(runtime, null, form.model || selected) ?? []) : [];
  const extra = [...runtimeNames, ...(catalog?.discovery?.models ?? []), ...(selected ? [selected] : [])]
    .filter((id, i, all) => all.indexOf(id) === i && !models.some((m) => m.id === id));
  // Claude (docs/design/024-model-list.md): one choice per real model, aliases folded in.
  const claude = isClaudeCatalog(catalog);
  const choices = claude
    ? claudeCatalogChoices([...models, ...extra.map((id) => ({ id, displayName: null }))], form.model || selected || null, t).map((c) => ({ value: c.id, label: modelName(c.id, c.option, profile) }))
    : [
        ...models.map((m) => ({ value: m.id, label: modelName(m.id, m.displayName, profile) })),
        ...extra.map((id) => ({ value: id, label: modelName(id, null, profile) })),
      ];
  const defaultName = (id: string) => (claude ? (claudeShortName(models, id, t) ?? undefined) : models.find((m) => m.id === id)?.displayName);
  const shown = models.find((m) => m.id === (form.model || selected));
  const efforts = shown?.supportedReasoningEfforts.length ? shown.supportedReasoningEfforts : runtime ? [...(runtimeEfforts(runtime) ?? EFFORTS)] : EFFORTS;
  const effortName = (e: string) => {
    const key = `composer.effort.${e}` as MessageKey;
    return t(key) === key ? e : t(key);
  };
  return (
    <LaunchFieldsBox>
        <div className="launch-fields">
          <label className="launch-field">
            {t("composer.modelTitle")}
            {choices.length > 0 ? (
              <Select width="w-full" value={form.model}
                options={[{ value: "", label: t("launch.profileDefault", { model: selected ? modelName(selected, defaultName(selected), profile) : "—" }) }, ...choices]}
                onChange={(model) => onChange({ model, reasoningEffort: "" })} />
            ) : (
              <TextInput mono width="w-full" value={form.model} placeholder={selected ?? t("launch.profileDefault", { model: "—" })} onChange={(model) => onChange({ model })} />
            )}
          </label>
          <label className="launch-field">
            {t("agent-config.newAgent.effort")}
            <Select width="w-full" value={form.reasoningEffort}
              options={[{ value: "", label: unsetChoice(t, rowResolution(shown) ? resolutionShown(rowResolution(shown)) : shown?.defaultReasoningEffort ? { level: shown.defaultReasoningEffort, none: null, skipped: [] } : null) }, ...efforts.map((e) => ({ value: e, label: effortName(e) }))]}
              onChange={(reasoningEffort) => onChange({ reasoningEffort })} />
          </label>
        </div>
      {touched && <div className="mt-3 flex justify-end"><Button onClick={onReset}>{t("agent-config.newAgent.advancedReset")}</Button></div>}
    </LaunchFieldsBox>
  );
}

// The page can unmount before its submit finishes. Expose this to the next
// form before it starts project setup, without cancelling the original call.
const useCreating = createStore<ReadonlySet<string>>(() => new Set());
const creationKey = (host: string, name: string) => JSON.stringify([host, name.trim().toLowerCase()]);

/** `agent-config.newAgent` (params.project presets the project, params.host its host, params.profile the Profile). */
export function NewAgentPage({ params }: { params: PageParams }) {
  const focus = useFocusHostId();
  // A draft kept while the owner added / managed profiles (lib/newAgentReturn) comes back with its host.
  const [restored] = useState(() => {
    const kept = keptNewAgentDraft();
    return kept && draftFits(kept, params) ? kept : null;
  });
  useEffect(() => {
    if (restored) dropNewAgentDraft();
  }, [restored]);
  const preset = params.host ?? (params.project ? focus : null);
  const target = useCreateHost(restored?.hostId ?? preset);
  const { setHostId } = target;
  // Opened again for another project / host while mounted.
  useEffect(() => {
    if (preset) setHostId(preset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.host, params.project]);
  return (
    <TargetHostContext.Provider value={target.hostId}><FormFields>
      <NewAgentForm key={params.folderChoice} params={params} target={target} presetHost={preset} restored={restored?.hostId === target.hostId ? { ...(restored.form as NewAgentDraft), ...(restored.createdProfile ? { profile: restored.createdProfile, launch: { ...(restored.form as NewAgentDraft).launch, model: "", reasoningEffort: "" } } : {}) } : null} />
    </FormFields></TargetHostContext.Provider>
  );
}

/** The form fields kept while the owner adds / manages profiles (lib/newAgentReturn). */
interface NewAgentDraft {
  name: string;
  submittedNames?: ReadonlyMap<string, string>;
  avatar: SessionAvatar | null;
  /** 跟随 Profile (cutex human-agent-avatar-mode): created with avatarMode inherit. Absent in older drafts = off. */
  avatarFollow?: boolean;
  picture: string | null;
  task: string;
  images: (DraftImage & { bytes: number })[];
  pickedSkills: { name: string; path: string }[];
  project: string;
  cwd: string;
  cwdTouched: boolean;
  profile: string;
  start: boolean;
  /** cutex agent-memory-injection: 使用项目记忆 (absent in older drafts = on). */
  memoryInjection?: boolean;
  launch: LaunchForm;
  launchTouched: boolean;
  /** The fields the owner changed (absent in older drafts: every field when launchTouched). */
  launchEdits?: (keyof LaunchForm)[];
  /** Claude profiles (cutex claude-launch-permission-mode): the picked starting mode; null = the default. */
  variantPick?: { profile: string; id: string } | null;
  acpSandbox?: AcpSandbox | null;
  acpApproval?: AcpApproval | null;
  claudeMode?: ClaudeLaunchMode | null;
  lastPermission?: "codex" | "claude" | "acp" | null;
  projectName: string;
  projectBadge: string;
  projectColorName: string;
  projectIconChoice: ProjectIconChoice | null;
  asDirector: boolean;
  directorChoices?: Map<string, boolean>;
}

/**
 * `presetHost`: the host `params.project` belongs to (null = no preset project). `restored`: a draft
 * kept on the way to Settings → Profiles (its host is the form's host).
 */
function NewAgentForm({ params, target, presetHost, restored }: { params: PageParams; target: CreateHost; presetHost: string | null; restored: NewAgentDraft | null }) {
  const ownerWin = useOwnerWindow();
  const hostId = target.hostId;
  const projectId = params.project ?? null;
  const { t } = useI18n();
  const api = useTargetApi();
  const features = useTargetFeatures();
  const sidebar = useTargetSidebar();
  const openAgent = useApp((s) => s.openAgent);
  const projects = sidebar?.projects?.projects ?? [];
  // Projects of the same name can live on several hosts (two 「Chores」): name the host in the picker
  // whenever more than one host is connected or the form targets another host than the focus host.
  const scope = useHostScope();
  const focusSidebar = useApp((s) => s.sidebar);
  const byHost = useApp((s) => s.byHost);
  const [name, setName] = useState(restored?.name ?? "");
  const [avatar, setAvatar] = useState<SessionAvatar | null>(restored?.avatar ?? null);
  const [avatarFollow, setAvatarFollow] = useState(restored?.avatarFollow === true);
  const [picture, setPicture] = useState<string | null>(restored?.picture ?? null);
  const [task, setTask] = useState(restored?.task ?? "");
  const [images, setImages] = useState<(DraftImage & { bytes: number })[]>(restored?.images ?? []);
  const [imageLoading, setImageLoading] = useState(false);
  const imageLoadingRef = useRef(false);
  const draftGeneration = useRef(0);
  const imageDraftSignal = useImageDraftSignal(hostId);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [allSkills, setAllSkills] = useState<SkillMetadata[] | null>(null);
  const [skillsError, setSkillsError] = useState<string | null>(null);
  const [pickedSkills, setPickedSkills] = useState<{ name: string; path: string }[]>(restored?.pickedSkills ?? []);
  const imagePickBlocked = useImagePickBlocked();
  const hasTask = hasDraftContent({ text: task, images });
  const [panel, setPanel] = useState<"project" | "model" | null>(null);
  useTrackOverlay(!!panel);
  const optionsRef = useRef<HTMLDivElement>(null);
  const detailsRef = useRef<HTMLDivElement>(null);
  const layers = useMenuLayers();
  useEffect(() => {
    if (!panel) return;
    const outside = (event: MouseEvent) => {
      const target = event.target as Node;
      const trigger = optionsRef.current?.querySelector<HTMLButtonElement>(`[data-launch-option="${panel}"]`);
      // A pick list portalled out of the panel (EntitySelect's Popover) is part of it: closing on its mousedown dropped the pick.
      if (!detailsRef.current?.contains(target) && !trigger?.contains(target) && !menuLayerContains(layers, target)) setPanel(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setPanel(null);
      optionsRef.current?.querySelector<HTMLButtonElement>(`[data-launch-option="${panel}"]`)?.focus();
    };
    ownerWin.document.addEventListener("mousedown", outside);
    ownerWin.document.addEventListener("keydown", escape);
    return () => {
      ownerWin.document.removeEventListener("mousedown", outside);
      ownerWin.document.removeEventListener("keydown", escape);
    };
  }, [panel]);
  const sending = useRef(false);
  const messageId = useRef(crypto.randomUUID());
  // Keep one requestId for retries of the same create payload, including worktree creates.
  const createIdentity = useRef(new RequestIdentity(() => crypto.randomUUID()));
  const [worktreeChoice, setWorktreeChoice] = useState<WorktreeChoiceValue>("source");
  const [project, setProject] = useState<string>(restored?.project ?? projectId ?? INDEPENDENT);
  const pickedFolder = preparedFolder(hostId, params.folderChoice);
  const [cwd, setCwd] = useState(restored?.cwd ?? pickedFolder ?? "");
  // params.profile (a Profile id): the first-run card's 「用 <Profile> 新建智能体」 picks it.
  const [profile, setProfile] = useState(restored?.profile ?? params.profile ?? "");
  useEffect(() => {
    if (params.profile) {
      profilePicked.current = true;
      setProfile(params.profile);
    }
  }, [params.profile]);
  const [start, setStart] = useState(restored?.start ?? true);
  const [memoryOn, setMemoryOn] = useState(restored?.memoryInjection ?? true);
  // From the host's cached list first (shared with 快速启动), so a revisit paints the launcher art in
  // its first frame instead of the icon intro until the list arrives; refreshed below.
  const [profiles, setProfiles] = useState<{ defaultProfile: string | null; profiles: ProfileItem[] } | null>(() => cachedProfileList(hostId));
  /** The host's profiles in the owner's manual order (lib/profileOrder), for the picker and the portraits. */
  const ordered = useOrderedProfiles(profiles?.profiles, hostId);
  const available = useMemo(() => ordered?.filter((p) => profileRuntimeAvailable(p, features)), [ordered, features]);
  // 项目可用 Profile (owner 2026-12-15, lib/profileScope): the chosen project's list and default. Until the owner picks a
  // Profile, the current project's default is chosen; another project (or none, or a new one) goes back to the host's
  // fallback (""), so a default never carries over. A Profile the owner picked stays; outside the list it is tagged.
  const scopeProject = project !== INDEPENDENT && project !== NEW_PROJECT ? project : null;
  const profileScope = useProfileScope(hostId, scopeProject)?.value ?? null;
  const profilePicked = useRef(!!(restored?.profile ?? params.profile));
  const scopeDefault = profileScope?.defaultProfileId ?? null;
  useEffect(() => {
    if (profilePicked.current) return;
    setProfile(scopeDefault && available?.some((p) => p.id === scopeDefault) ? scopeDefault : "");
  }, [scopeDefault, available, scopeProject, hostId]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canLaunch = features.has("human-create-session");
  /** The host creates Claude agents (otherwise Claude profiles are greyed out). */
  const claudeOk = features.has(HUMAN_AGENT_CLAUDE_FEATURE);
  const hasDefaults = features.has("new-thread-defaults");
  const [defaults, setDefaults] = useState<LaunchPermissions>(BUILTIN_THREAD_DEFAULTS.agent);
  // Where `defaults` come from (shared/launch HostDefaultsStatus): only an older host's built-ins or the host's own say
  // what an unchanged field will be; while loading or after a failed read the host decides when it creates.
  const [defaultsStatus, setDefaultsStatus] = useState<HostDefaultsStatus>(hasDefaults ? "loading" : "legacy");
  const [launch, setLaunch] = useState<LaunchForm>(() => restored?.launch ?? formFrom(BUILTIN_THREAD_DEFAULTS.agent));
  // The fields the owner changed: only these are sent (the host's defaults apply to the rest).
  const [launchEdits, setLaunchEdits] = useState<ReadonlySet<keyof LaunchForm>>(() =>
    new Set(restored?.launchEdits ?? (restored?.launchTouched ? (Object.keys(restored.launch) as (keyof LaunchForm)[]) : [])),
  );
  const launchTouched = launchEdits.size > 0;
  const launchEditsRef = useRef(launchEdits);
  launchEditsRef.current = launchEdits;
  const clearLaunchEdits = () => setLaunchEdits(new Set<keyof LaunchForm>());
  // The last explicit permission choice belongs to its runtime, independent of how the account was picked.
  const [lastPermission, setLastPermission] = useState<NewAgentDraft["lastPermission"]>(restored?.lastPermission);
  const [permissionSignal, setPermissionSignal] = useState(0);
  const [claudeMode, setClaudeMode] = useState<ClaudeLaunchMode | null>(restored?.claudeMode ?? null);
  // ACP runtimes (lib/acpPermissions): null = 继承默认值, the field is left out of the create request.
  const [acpSandbox, setAcpSandbox] = useState<AcpSandbox | null>(restored?.acpSandbox ?? null);
  const [acpApproval, setAcpApproval] = useState<AcpApproval | null>(restored?.acpApproval ?? null);
  const [cwdTouched, setCwdTouched] = useState(restored?.cwdTouched ?? !!pickedFolder);
  const remote = hostId !== LOCAL_HOST_ID;
  const hostLabel = target.look?.label ?? "";
  const showHost = !!hostLabel && (hostId !== scope.focus || scope.hosts.filter((h) => h.connected).length > 1);
  const withHost = (name: string) => (showHost ? `${name} · ${hostLabel}` : name);
  /** The target host's daemon is online (an offline host keeps the form; creating waits). */
  const online = target.look?.indicator.status === "online";
  const optional = features.has(OPTIONAL_DIRECTOR_FEATURE);
  // 「新项目…」: the project's name / badge / colour; its directory is the agent's working directory.
  const [projectName, setProjectName] = useState(restored?.projectName ?? "");
  const [projectBadge, setProjectBadge] = useState(restored?.projectBadge ?? "");
  const [projectBadgeComposing, setProjectBadgeComposing] = useState(false);
  const [projectColorName, setProjectColorName] = useState(restored?.projectColorName ?? "cyan");
  /** 项目图标 of 「新项目…」 (same picker as 项目设置), saved once the project was created. */
  const [projectIconChoice, setProjectIconChoice] = useProjectIconDraft(hostId, restored?.projectIconChoice ?? null);
  const [directorChoices, setDirectorChoices] = useState(() => restored?.directorChoices ?? new Map<string, boolean>(restored ? [[restored.project, restored.asDirector]] : []));
  const asDirector = directorChoices.get(project) ?? (project === NEW_PROJECT || (project === projectId && presetHost === hostId && params.director === "1"));
  const chooseDirector = (id: string, checked: boolean) => setDirectorChoices((choices) => new Map(choices).set(id, checked));
  // Steps already done, so a retry after a partial failure does not create things twice.
  // 「新项目…」 that exists now (created or reused): the form switched to it, so a retry only creates
  // the agent. `keepSteps`: that switch is the page's own, not the owner changing the form.
  const [projectReady, setProjectReady] = useState<{ id: string; name: string; outcome: "created" | "reused" } | null>(null);
  const keepSteps = useRef(false);
  /** 「切换设备」 from the same-name hint: the project to select once the form moved to that host. */
  const pendingSwitch = useRef<{ hostId: string; projectId: string } | null>(null);
  const [progress, setProgress] = useState<NewAgentProgress>(NO_PROGRESS);
  const createdAgent = progress.agent;
  /** Appearance and Director assignment can still be retried on the form. */
  const [failedStep, setFailedStep] = useState<NewAgentStep | null>(null);
  const [failure, setIssue] = useState<FirstAgentIssue | null>(null);
  const [abandonedHost, setAbandonedHost] = useState<string>();
  // Remember the operation this draft submitted, even if the editable name
  // changes or the form visits profile settings. A new draft is independent.
  const [submittedNames, setSubmittedNames] = useState(() => {
    const names = new Map(restored?.submittedNames);
    // A draft saved before the request was resolved can also be restored on a new mount.
    if (!names.has(hostId) && restored?.name.trim() && (unresolvedFor(hostId, restored.name)(useUnresolvedCreate.getState()) ||
      useCreating.getState().has(creationKey(hostId, restored.name)))) names.set(hostId, restored.name);
    return names;
  });
  const submitted = submittedNames.get(hostId);
  const unresolved = useUnresolvedCreate(state =>
    (submitted ? unresolvedFor(hostId, submitted)(state) : undefined) ??
    (name.trim() ? unresolvedFor(hostId, name)(state) : undefined));
  const abandonCreate = unresolved?.newAgent ? unresolved.abandon : undefined;
  const operation = creationKey(hostId, name);
  const creating = useCreating(active => active.has(operation) || (!!submitted && active.has(creationKey(hostId, submitted))));
  const elsewhereCreating = !busy && creating;
  const issue = unresolved ?? failure;
  const blockCreation = !!(elsewhereCreating || issue?.unknown || issue?.saved || issue?.name || issue?.d.retryable === false || (createdAgent && !failedStep));
  const newProject = project === NEW_PROJECT;
  const newProjectBlocked = newProject && !optional;
  const selectedSummary = projects.find((p) => p.project_id === project);
  /** 「新项目…」 named like a project of another connected host (wrong host picked?): offer to switch. */
  const elsewhere = useMemo(() => {
    const name = projectName.trim();
    if (!newProject || !name || projects.some((p) => p.presentation.display_name.trim().toLocaleLowerCase() === name.toLocaleLowerCase())) return null;
    const lists = [{ hostId: scope.focus, projects: focusSidebar?.projects }, ...Object.entries(byHost).map(([id, slice]) => ({ hostId: id, projects: slice.sidebar?.projects }))];
    return sameProjectElsewhere(lists, hostId, name);
  }, [newProject, projectName, projects, scope.focus, focusSidebar, byHost, hostId]);
  // 「新项目…」: what this host already has under the name (owner 2026-12-09).
  const named = newProject ? projectNameState(sidebar?.projects, projectName) : null;
  const icons = useProjectIcons();
  // Director checkbox: a new project, or an existing project that has none.
  const canDirect = optional && (newProject || (!!selectedSummary && !selectedSummary.director_cutex_session_id));
  const directorReason = canDirect ? null : t(!optional ? "agent-config.newAgent.directorUnsupported" : selectedSummary?.director_cutex_session_id ? "agent-config.newAgent.directorExists" : "agent-config.newAgent.directorNeedsProject");
  // Profile auto-pick: the preview for the provider the list shows (when it offers 「自动」), keyed by
  // what it depends on; `pickNonce` asks again after a refused create.
  const autoOk = features.has(PROFILE_AUTO_PICK_FEATURE);
  const groups = useMemo(() => providerGroups(profiles?.profiles.filter((p) => profileRuntimeAvailable(p, features)) ?? []), [profiles, features]);
  const [preview, setPreview] = useState<{ key: string; family: string; data: AutoPickPreview } | null>(null);
  const [pickNonce, setPickNonce] = useState(0);
  const [pickDetailsOpen, setPickDetailsOpen] = useState(false);
  const base = resolveAuto({ enabled: autoOk, picked: profile, profiles, preview: null, previewFamily: null });
  const pickFamily = autoOk ? base.family : null;
  const pickKey = pickFamily && groupOffersAuto(groups.find((g) => g.family === pickFamily)) ? `${hostId}|${pickFamily}|${launch.model}|${launch.reasoningEffort}|${pickNonce}` : null;
  useEffect(() => {
    if (!pickKey || !pickFamily) return;
    let alive = true;
    api.profileAutoPick({ provider: pickFamily, model: launch.model || null, effort: launch.reasoningEffort || null }).then(
      (data) => { if (alive) setPreview({ key: pickKey, family: pickFamily, data }); },
      (e: unknown) => {
        if (alive) setPreview({ key: pickKey, family: pickFamily, data: { available: true, unavailableReason: null, providers: [{ provider: pickFamily, providerLabel: pickFamily, profiles: 0, optedIn: 0, pick: null, refusal: { code: "preview_failed", detail: e instanceof Error ? e.message : String(e) } }] } });
      },
    );
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, pickKey]);
  const fresh = preview && preview.key === pickKey ? preview : null;
  const auto = resolveAuto({ enabled: autoOk, picked: profile, profiles, preview: fresh?.data ?? null, previewFamily: fresh?.family ?? null });
  /** The shown provider's preview entry (the 「自动」 row's recommendation, also while an account is picked by hand). */
  const pickEntry = fresh?.data.providers.find((p) => p.provider === pickFamily) ?? null;
  // A Claude account left out for its quota reading: why, when it is the access token (owner 2026-12-17).
  const tokenHints = useClaudeTokenHints(hostId, (pickEntry?.pick?.excluded ?? []).filter((e) => QUOTA_EXCLUSIONS.has(e.reason) && profiles?.profiles.some((p) => p.name === e.profile && p.cliKind === "claude")).map((e) => e.profile));
  const chosen = autoOk ? auto.shown : effectiveProfile(profiles, profile);
  // profile-runtime-variants (docs/design/042): the new agent runs on the picked variant's runtime — cutex's answer
  // (`runtimeVariants`), not the profile kind; fixed once the agent exists. Older hosts: the kind, as before.
  const variantsUi = variantsOn(features);
  const [variantPick, setVariantPick] = useState<{ profile: string; id: string } | null>(restored?.variantPick ?? null);
  const variantList = variantsUi ? variantsOf(chosen) : null;
  const chosenVariant = variantList ? (variantList.find((v) => !!variantPick && variantPick.profile === chosen?.id && v.id === variantPick.id) ?? defaultVariantOf(chosen)) : null;
  /** Not the profile's own runtime: its model / effort come from the variant's defaults, not the profile catalog. */
  // The variant owns the defaults (no Profile model fields): a secondary variant, or a Kimi-kind Profile's own kimi variant.
  const secondaryVariant = !!chosenVariant && (!chosenVariant.primary || primaryVariantOwnsDefaults(chosenVariant.runtime));
  const modelName = useModelName();
  const [modelSignal, setModelSignal] = useState(0);
  const [catalogResult, setCatalogResult] = useState<{ host: string; profile: string; data: ProfileModelsView } | null>(null);
  const catalog = catalogResult?.host === hostId && catalogResult.profile === chosen?.id ? catalogResult.data : null;
  useEffect(() => {
    if (!chosen) return;
    let alive = true;
    setCatalogResult(null);
    api.profileModels(chosen.id).then(
      (data) => { if (alive) setCatalogResult({ host: hostId, profile: chosen.id, data }); },
      () => { if (alive) setCatalogResult(null); },
    );
    return () => { alive = false; };
  }, [api, hostId, chosen?.id]);
  const claude = chosenVariant ? chosenVariant.runtime === "claude" : isClaudeProfile(chosen);
  /** Claude Code modes the new agent can start in (same names as the composer's Claude mode menu). */
  const claudeModes = useMemo(() => claudeLaunchModes(chosen), [chosen]);
  const pickedClaudeMode = claudeMode && claudeModes?.includes(claudeMode) ? claudeMode : null;
  const shownMode = shownClaudeMode(pickedClaudeMode, claudeModes);
  /** A Claude profile (picked, or the default) on a host that cannot create Claude agents. */
  /** An ACP runtime (DSH, Kimi): no Codex sandbox / plan / goal; its component and capability decide. */
  const acp: AcpRuntime | null = chosenVariant ? (isAcpRuntime(chosenVariant.runtime) ? chosenVariant.runtime : null) : isAcpRuntime(chosen?.cliKind) ? chosen.cliKind : null;
  const dsh = acp !== null;
  const dshBlocked = acp !== null && !acpRuntimeAvailable(acp, features);
  const acpFields = acp ? acpPermissionFields(acp, features) : null;
  // Gemini asks before tools by default (cutex r328: a new Gemini session is on-request). An older host would inherit
  // the saved 「新建」 default (often `never` after a migration, which rejects every tool that needs approval), so the
  // form sends on-request explicitly unless the owner picks 从不询问.
  const geminiApproval = acp === "antigravity" && !!acpFields?.approval;
  const createApproval: AcpApproval | null = acpApproval ?? (geminiApproval ? "on-request" : null);
  // Claude: 继承默认值 until a mode is picked, where the host resolves the saved defaults for Claude too.
  const claudeInherits = features.has(ACP_CREATE_PERMISSIONS_FEATURE);
  const claudeBlocked = (claude && !claudeOk) || dshBlocked;
  // All runtime variants share one profile credential. As in the project wizard, Claude manages its own login.
  const authReason = (p: ProfileItem | null) => {
    if (p?.authPresent !== false) return null;
    const problems = profileProblems(p, undefined);
    if (problems.includes("notLoggedIn")) return t("projects.newDirector.needsLogin");
    if (problems.includes("keyMissing")) return t("projects.newDirector.needsKey");
    return null;
  };
  // While automatic selection is pending, the card shown is only a placeholder.
  const accountIssue = auto.state.kind === "loading" ? null : authReason(chosen);
  const configureAccount = useRef<HTMLButtonElement>(null);
  // components spec v2 §5: a Claude agent needs the host's claude-runtime component; creating one
  // cannot work while it is missing / installing / needs the owner (viewing the form never blocks).
  const runtime = useComponentState(hostId, acp ? ACP_RUNTIME_INFO[acp].component : CLAUDE_RUNTIME_COMPONENT, { active: (claude && claudeOk) || (dsh && !dshBlocked) });
  const runtimeBlocked = ((claude && claudeOk) || (dsh && !dshBlocked)) && componentBlocks(runtime.state);

  // Profiles of the target host (another host has other profiles); reloaded when the host changes.
  useEffect(() => {
    let alive = true;
    setProfiles(cachedProfileList(hostId));
    loadProfileList(hostId).then(
      // A failed load ends "loading" with an empty list, so the intro falls back to the icon one.
      (r) => alive && setProfiles(r ?? { defaultProfile: null, profiles: [] }),
      () => alive && setProfiles((p) => p ?? { defaultProfile: null, profiles: [] }),
    );
    return () => {
      alive = false;
    };
  }, [api, hostId]);
  // Prefill Advanced from the configured agent defaults (Settings → New thread defaults).
  useEffect(() => {
    setDefaults(BUILTIN_THREAD_DEFAULTS.agent);
    if (!canLaunch || !hasDefaults) {
      setDefaultsStatus("legacy");
      return;
    }
    setDefaultsStatus("loading");
    let alive = true;
    api.getSettings().then(
      (s) => {
        if (!alive) return;
        const d = readNewThreadDefaults(s);
        if (d) setDefaults(d.current.agent);
        setDefaultsStatus(d ? "loaded" : "failed");
      },
      () => alive && setDefaultsStatus("failed"),
    );
    return () => {
      alive = false;
    };
  }, [canLaunch, hasDefaults, api]);
  // Another host: its projects, profiles, folders and defaults differ — those fields start over
  // (the name stays). The preset project only belongs to its own host.
  const [formHost, setFormHost] = useState(hostId);
  if (formHost !== hostId) {
    setFormHost(hostId);
    if (picture) { setPicture(null); setAvatar(null); }
    const pending = pendingSwitch.current?.hostId === hostId ? pendingSwitch.current.projectId : null;
    pendingSwitch.current = null;
    setProject(pending ?? (projectId && presetHost === hostId ? projectId : INDEPENDENT));
    setDirectorChoices(new Map());
    setProfile("");
    profilePicked.current = false;
    draftGeneration.current++;
    setImages([]);
    setImageLoading(false);
    imageLoadingRef.current = false;
    setAllSkills(null);
    setSkillsError(null);
    setPickedSkills([]);
    setCwd("");
    setCwdTouched(false);
    clearLaunchEdits();
    setLastPermission(null);
    setProjectReady(null);
    setProgress(NO_PROGRESS);
    setFailedStep(null);
    setIssue(null);
    setError(null);
  }
  // New defaults: every field the owner did not change follows them.
  useEffect(() => {
    setLaunch((f) => formWithDefaults(f, defaults, launchEditsRef.current));
  }, [defaults]);
  const lastPreset = useRef({ projectId, director: params.director });
  useEffect(() => {
    if (lastPreset.current.projectId === projectId && lastPreset.current.director === params.director) return;
    lastPreset.current = { projectId, director: params.director };
    setProject(projectId ?? INDEPENDENT);
    if (projectId) chooseDirector(projectId, params.director === "1");
  }, [projectId, params.director]);
  // Changing the form after a partial failure starts over (not the page's own switch to the project
  // 「新项目…」 just created).
  useEffect(() => {
    if (keepSteps.current) {
      keepSteps.current = false;
      return;
    }
    setProjectReady(null);
    setProgress(NO_PROGRESS);
    setFailedStep(null);
  }, [project, projectName]);
  // The project list follows cutex events; a project mutation alone sends none, so read the target
  // host's list again whenever the form opens on a host (a project created elsewhere shows up).
  useEffect(() => {
    void useApp.getState().refreshHostSidebar(hostId);
  }, [hostId]);
  useEffect(() => {
    setProgress(NO_PROGRESS);
    setFailedStep(null);
    setIssue(null);
  }, [name]);
  useEffect(() => {
    setIssue(null);
  }, [profile, project, cwd, launch, variantPick]);

  const root = selectedSummary?.workspace_root ?? null;
  // 独立工作树: the project's own folder only (its Git status is the base); a typed other folder has no Git scope here.
  const worktreeScopeId = features.has(MANAGED_WORKTREES_CREATE_FEATURE) && project && !newProject && root && (!cwd.trim() || cwd.trim() === root) ? project : null;
  const worktreeScope = useMemo(() => (worktreeScopeId ? { kind: "project" as const, id: worktreeScopeId } : null), [worktreeScopeId]);
  const worktreeBase = useWorktreeBase(hostId, worktreeScope);
  const worktreeShown = !!worktreeScope && worktreeChoiceShown(worktreeBase, worktreeChoice);
  const worktreeAsked = worktreeShown && worktreeChoice === "worktree";
  const worktreeBaseSha = worktreeAsked && worktreeBase.state === "ready" ? worktreeBase.sha : null;
  /** The chosen project has no 项目目录: 选择目录 next to the picker (owner 2026-12-09). */
  const rootless = !newProject && selectedSummary && !root ? selectedSummary : null;
  // 临时项目 / 新建项目 / 已有项目 (owner 2026-12-09): three visible choices instead of one dropdown.
  const kind: ProjectKind = newProject ? "new" : project ? "existing" : "scratch";
  const lastExisting = useRef<string | null>(project && project !== NEW_PROJECT ? project : null);
  useEffect(() => {
    if (project && project !== NEW_PROJECT) lastExisting.current = project;
  }, [project]);
  const pickKind = (next: ProjectKind) => {
    if (next === kind) return;
    setCwdTouched(false);
    if (next === "scratch") setProject(INDEPENDENT);
    else if (next === "new") setProject(NEW_PROJECT);
    else setProject(projects.some((x) => x.project_id === lastExisting.current) ? lastExisting.current! : (projects[0]?.project_id ?? INDEPENDENT));
  };
  /** 不存在就创建 for 新建项目's folder (create_workspace_root), ticked by default. */
  const [createMissing, setCreateMissing] = useState(true);
  const createRootOk = features.has(CREATE_ROOT_FEATURE);
  // 新建项目: a real suggested folder (cutex-projects/<name> under the host home) where cutex can create it.
  const home = useHostHomeOf(hostId, newProject && createRootOk);
  const suggestedDir = newProject && createRootOk ? suggestedProjectDir(home, projectName) : null;
  const [rootSignal, setRootSignal] = useState(0);
  const nameInput = useRef<HTMLInputElement>(null);
  const projectNameInput = useRef<HTMLInputElement>(null);
  const projectDirInput = useRef<HTMLInputElement>(null);
  const scratchOk = features.has(HUMAN_AGENT_SCRATCH_FEATURE);
  const memoryOk = features.has(MEMORY_INJECTION_FEATURE);
  // What cutex needs for a cwd: a directory, or a project with a workspace root, or (with the
  // scratch capability) nothing for an independent agent. 「新项目…」 always needs a directory.
  const missingWorkspace = !cwd.trim() && (newProject ? true : project ? !root : !scratchOk);
  // 独立工作树 chosen but no base yet (still reading, or the read failed): never fall back to the original folder.
  const worktreeWaiting = worktreeAsked && !worktreeBaseSha;
  // A project prefills its workspace root. With the scratch capability an independent agent
  // starts with no client-selected path (cutex owns scratch allocation); without it the last
  // directory used on this host is prefilled, as before the launcher redesign.
  useEffect(() => {
    if (cwdTouched) return;
    setCwd(project && project !== NEW_PROJECT ? (root ?? "") : newProject ? (suggestedDir ?? "") : scratchOk ? "" : remote ? (getUiPrefs().remoteAgentCwd[hostId] ?? "") : getUiPrefs().lastAgentCwd);
  }, [project, root, cwdTouched, hostId, remote, scratchOk, newProject, suggestedDir]);
  const pickBlocked = useFolderPickBlocked();
  const pick = async () => {
    const dir = await pickDirectory(cwd.trim() || root || undefined, hostId);
    if (dir) {
      setCwd(dir);
      setCwdTouched(true);
    }
  };
  const create = async () => {
    if (newProject && (projectBadgeComposing || displayWidth(projectBadge.trim()) > projectBadgeWidth(features))) return;
    if (blockCreation || sending.current || imageLoadingRef.current || !online || claudeBlocked || runtimeBlocked || !!accountIssue || !name.trim() || imageError || modelUnavailable || missingWorkspace || worktreeWaiting || newProjectBlocked || (newProject && !projectName.trim())) return;
    // useTargetApi may be the mutable focus proxy. Every step in this attempt must
    // keep the form's original host even if the owner switches focus while awaiting IO.
    const api = apiFor(hostId);
    // A second page might still have a submit callback from before the store update.
    if (useCreating.getState().has(operation)) return;
    useCreating.setState(active => new Set(active).add(operation), true);
    setSubmittedNames(names => new Map(names).set(hostId, name.trim()));
    sending.current = true;
    setBusy(true);
    setError(null);
    setIssue(null);
    setAbandonedHost(undefined);
    setFailedStep(null);
    /** The project of 「新项目…」 exists (this attempt or an earlier one): say so if the agent step fails. */
    let madeProject: { id: string; name: string } | null = null;
    let avatarProfile = chosen ?? null;
    // human-agent-avatar-mode (r318): 跟随 Profile is created inherit, a picked face fixed (never a Profile face first);
    // older hosts get neither (the face is written after creation as before).
    const createAvatarMode: "inherit" | "fixed" | null = !features.has(HUMAN_AGENT_AVATAR_MODE_FEATURE) ? null : avatarFollow ? "inherit" : avatar ? "fixed" : null;
    try {
      if ((!project || newProject) && cwd.trim()) {
        if (remote) setUiPref("remoteAgentCwd", { ...getUiPrefs().remoteAgentCwd, [hostId]: cwd.trim() });
        else setUiPref("lastAgentCwd", cwd.trim());
      }
      // 1. 「新项目…」: a Director-less project whose directory is the agent's working directory.
      // An empty project of the same name (e.g. from an attempt whose agent step failed) is reused;
      // afterwards the form shows that project, so a retry only creates the agent.
      let target = project || null;
      let readyNow: { id: string; name: string } | null = projectReady && projectReady.id === project ? projectReady : null;
      if (newProject) {
        const display = projectName.trim();
        const listProjects = async () => {
          const snapshot = await api.sidebar();
          void useApp.getState().refreshHostSidebar(hostId);
          return snapshot.projects;
        };
        const ensured = await ensureNewProject({ listProjects, create: (spec) => createProject(api, spec, true) }, hostId,
          { id: slugifyProjectId(display), presentation: { display_name: display, badge_label: projectBadge.trim() || autoBadge(display, projectBadgeWidth(features)), color: projectColorName }, workspaceRoot: cwd.trim() || null, director: null, createDirectory: createRootOk && createMissing });
        target = ensured.projectId;
        // 侧栏视图: a project made while a view is shown joins it (lib/sidebarViewActions).
        if (ensured.outcome === "created") joinShownView(hostKey(hostId, target));
        if (ensured.outcome === "created" && projectIconChoice) void setProjectIconOn(hostId, target, projectIconChoice, () => useApp.getState().notify(t("projects.icon.saveFailed"), "error"));
        await useApp.getState().refreshHostSidebar(hostId);
        keepSteps.current = true;
        chooseDirector(target, asDirector);
        setProject(target);
        setProjectReady({ id: target, name: display, outcome: ensured.outcome });
        readyNow = { id: target, name: display };
      }
      madeProject = readyNow;
      // 2. The agent, joining the project. 3. Director of that project (CAS from the refreshed
      // summary). A Director is created stopped and started only after the assignment, so its
      // runtime starts with the Director tools (cutex hands out the MCP tool list at start).
      const directorOf = target;
      // Read this host directly for Director CAS and refresh its store slice before starting.
      let fresh: SidebarSnapshot | null = null;
      let entered = !!progress.agent;
      // Pass the auto reviewer in launch where supported, or set it after starting.
      const reviewer = dsh
        ? {
          launch: acpCreateLaunch(dshLaunchFromForm(launch, launchTouched), { sandbox: acpSandbox, approval: createApproval }, acpFields),
          fallback: null,
        }
        : reviewerForCreate(
          launchFromForm(launch, launchEdits),
          permissionsEdited ? permissionModeOfLaunch(launch.sandbox, launch.approvalPolicy, launch.approvalsReviewer) : "custom",
          features.has(LAUNCH_REVIEWER_FEATURE),
        );
      // Auto-pick uses the default variant of the profile it selects.
      const variantId = createVariantId(chosenVariant, autoOk ? auto.send : profile);
      const request = {
        name: name.trim(),
        ...(createAvatarMode ? { avatarMode: createAvatarMode } : {}),
        projectId: target ?? undefined,
        cwd: cwd.trim() || undefined,
        profile: (autoOk ? auto.send : profile) || undefined,
        ...(variantId ? { variantId } : {}),
        ...(memoryOk && !memoryOn ? { memoryInjection: false } : {}),
        start: false,
        launch: !canLaunch ? undefined : claude ? claudeLaunchFromForm(launch, launchEdits, pickedClaudeMode, claudeModes) : reviewer.launch,
        ...(worktreeBaseSha ? { worktree: { baseSha: worktreeBaseSha } } : {}),
      };
      const identity = JSON.stringify([hostId, "newAgent", request]);
      const retained = useRetainedCreate.getState()[identity];
      if (!progress.agent && retained && !canRetryRetained(retained)) {
        setError(t("firstAgent.noReplay"));
        return;
      }
      const requestId = retained?.requestId ?? createIdentity.current.idFor(identity);
      await firstAgent(hostId,
        {
          create: async () => {
            entered = true;
            let created: Awaited<ReturnType<typeof api.createAgent>>;
            try {
              created = await api.createAgent({ ...request, requestId });
            } catch (e) {
              const refusal = firstAgentIssue(e);
              if (worktreeErrorCode(e) ? !worktreeRetryable(e) : !request.worktree && !refusal.unknown && !refusal.saved && !isHostBusyActionPending(e)) {
                createIdentity.current.settle();
              }
              throw e;
            }
            if (!created.cutexSessionId?.trim()) throw new Error("request_outcome_unknown");
            createIdentity.current.settle();
            if (request.worktree) recordWorktree(hostId, created.cutexSessionId, { baseSha: request.worktree.baseSha, branch: null });
            const id = created.cutexSessionId;
            // Design 028 (c): the profile default effort the model does not offer was replaced.
            const fallback = created.effortFallback;
            if (fallback) useApp.getState().notify(t("createAbandon.effortFallback", { requested: levelName(t, fallback.requested), model: modelName(fallback.model, null, profile) || fallback.model, used: levelName(t, fallback.used) }), "info");
            // runtime-create-permissions-v1: the runtime cannot do the resolved sandbox / approval exactly; say what it does.
            if (created.permissionFallback) useApp.getState().notify(t("agent-config.newAgent.permissionFallback", { detail: permissionFallbackText(created.permissionFallback, t) }), "info", { hostId, sessionId: id });
            if (canLaunch && !claude && !dsh && reviewer.fallback) useApp.getState().expectApprovalsReviewer(id, hostId, reviewer.fallback);
            // Profile auto-pick: say once, on the new agent, which account cutex picked and why.
            if (created.profilePick) useApp.getState().notify(t("autoPick.created", { reason: pickReason(created.profilePick, t) }), "info", { hostId, sessionId: id });
            if (created.profilePick) avatarProfile = profiles?.profiles.find((p) => p.id === created.profilePick!.pickedId || p.name === created.profilePick!.picked) ?? avatarProfile;
            return id;
          },
          // No own avatar: resolve the actually chosen Profile's style and store a fixed portrait. An emoji / letter
          // default stores nothing — it is drawn (owner 2026-10-25: an agent without an avatar keeps its fallback, the
          // initial tile in 仅重要智能体; lib/portraitSave). Project picks skip already worn portraits where alternatives exist.
          // The first avatar is this page's (lib/portraitSave leaves the agent alone). The new agent's startup events
          // can win cutex's store CAS against this write (「头像保存失败：… session store revision conflict」): retried
          // briefly while the agent still has no avatar (lib/metadataRetry), never shown when a retry fixes it.
          saveAppearance: async (id) => {
            // 跟随 Profile: cutex resolves the face from the Profile (created with avatarMode inherit); nothing to store.
            if (createAvatarMode === "inherit") return;
            const styled = avatar ? null : newAgentStyleAvatar(id, hostId, target, avatarProfile ? modelFamily(avatarProfile) : null, avatarProfile?.id ?? null);
            const chosenAvatar = avatar ?? (portraitRefOf(styled) ? styled : null);
            if (!chosenAvatar) return;
            leaveFirstAvatarToCreator(hostId, id);
            if (picture && avatar) {
              try { saveAgentPicture(avatar, picture); }
              catch { throw new Error(t("info.avatar.pictureSaveFailed")); }
            }
            const initial = (await api.sidebar()).active.find((r) => r.cutexSessionId === id);
            // Created `fixed` (a face picked, human-agent-avatar-mode) still has no avatar: this write gives it one.
            const untouched = (r: { avatar?: unknown; avatarMode?: string | null }) => !r.avatar && (r.avatarMode == null || (createAvatarMode === "fixed" && r.avatarMode === "fixed"));
            if (!initial || !untouched(initial)) return;
            await writeMetadataRetrying({
              write: (fresh) => {
                const current = fresh ?? initial;
                if (!untouched(current)) return Promise.resolve();
                // session-avatar-pictures (r304): a cropped picture goes up to cutex (avatarMode fixed with it).
                if (picture && avatar && features.has(SESSION_AVATAR_FEATURE)) return uploadAgentPicture(hostId, id, current.revision, picture);
                return api.sessionAction(id, "cutex/session/metadata/update", { avatar: chosenAvatar, expectedRevision: current.revision, ...(features.has("session-avatar-mode") ? { avatarMode: "fixed" } : {}) });
              },
              reread: async () => (await api.sidebar()).active.find((r) => r.cutexSessionId === id) ?? null,
              before: { avatar: null, avatarMode: createAvatarMode === "fixed" ? "fixed" : null },
              fenced: true,
              changed: () => new Error(t("menu.metadataConflict")),
            });
          },
          refresh: async () => {
            // Refresh this exact host's store slice before its tracked online action needs the identity.
            [fresh] = await Promise.all([api.sidebar(), useApp.getState().refreshHostSidebar(hostId)]);
          },
          assignDirector: async (id) => {
            if (!directorOf) throw new Error("no project");
            const summary = fresh?.projects?.projects.find((p) => p.project_id === directorOf);
            await api.projectMutation(directorOf, { authorityEpoch: summary?.authority_epoch ?? 0, projectRevision: summary?.project_revision ?? 0 }, { kind: "assign_director", cutex_session_id: id });
          },
          start: async (id) => {
            await useApp.getState().sessionAction(id, "cutex/runtime/online", { openVisibleTerminal: false }, hostId);
          },
          submit: async (id, text, extra) => {
            // The tracked start already completed; a concurrent owner stop must not start it again.
            await api.submit(id, text, "auto", false, { clientUserMessageId: messageId.current, extra });
          },
        },
        { name: request.name, start: start || hasTask, director: canDirect && asDirector && !!target, message: task, extra: firstInput.extra, newAgent: { identity, requestId } },
        progress,
        setProgress,
        openAgent,
        (id) => {
          rememberCreateHost(hostId);
          if (pickedFolder && !target && cwd.trim() === pickedFolder) noteFolderAgent(hostId, id);
        },
      );
      // A concurrent creation from another surface may hold firstAgent's guard.
      if (!entered) setError(t("agent-config.newAgent.createInFlight"));
    } catch (e) {
      if (e instanceof NewAgentStepError && e.step !== "create") setFailedStep(e.step);

      if (isHostBusyActionPending(e instanceof NewAgentStepError ? e.cause : e)) return;
      const message = e instanceof Error ? e.message : String(e);
      // Profile auto-pick: no candidate any more (or the pick closed) — ask the preview again; the form falls back to a manual account.
      const pickRefused = isAutoPickRefusal(message);
      if (pickRefused) setPickNonce((n) => n + 1);
      const worktreeWords = worktreeErrorWords(t, e instanceof NewAgentStepError ? e.cause : e);
      const rootKey = workspaceRootErrorKey(e);
      if (e instanceof NewAgentStepError && e.step === "create" && !worktreeWords && !rootKey && !pickRefused && !isClaudeCreatorRefusal(message) && !variantCreateRefusalKey(message) && !message.includes("cwd_required")) {
        // The unresolved record owns its lifetime, so removing it must not leave a stale local block.
        if (!unresolvedFor(hostId, name)(useUnresolvedCreate.getState())) setIssue(firstAgentIssue(e));
        return;
      }
      const shown = worktreeWords ? worktreeWords : rootKey ? withCode(t, t(rootKey), workspaceRootErrorCode(e)) : isBadgeLabelError(e) ? t(features.has("project-badge-wide") ? "projects.badgeHintWide" : "projects.badgeHint") : pickRefused ? t("autoPick.createRefused") : e instanceof ProjectNameTakenError ? t("agent-config.newAgent.projectNameTaken") : isProjectIdTakenError(e) ? withCode(t, t("projects.idTaken"), "project_id_already_used") : isClaudeCreatorRefusal(message) ? t("agent-config.newAgent.claudeUnsupported") : variantCreateRefusalKey(message) ? t(variantCreateRefusalKey(message)!) : message.includes("cwd_required") ? t("agent-config.newAgent.scratchUnsupported") : message;
      // The agent itself failed after the project was made: the project stays selected, a retry only creates the agent.
      setError(madeProject && e instanceof NewAgentStepError && e.step === "create" ? t("agent-config.newAgent.agentFailedProjectReady", { project: madeProject.name, error: shown }) : shown);
    } finally {
      if (!unresolvedFor(hostId, name)(useUnresolvedCreate.getState())) {
        setSubmittedNames(names => {
          const next = new Map(names);
          next.delete(hostId);
          return next;
        });
      }
      useCreating.setState(active => {
        const next = new Set(active);
        next.delete(operation);
        return next;
      }, true);
      sending.current = false;
      setBusy(false);
    }
  };

  const defaultName = profiles?.defaultProfile ?? "—";
  const actionLabel = busy ? t("agent-config.newAgent.creating") : error && projectReady && projectReady.id === project && !createdAgent ? t("agent-config.newAgent.retryAgent") : failedStep === "appearance" ? t("agent-config.newAgent.retryAppearance") : failedStep === "director" ? t("agent-config.newAgent.retryDirector") : hasTask ? t("agent-config.newAgent.createAndSend") : t("agent-config.newAgent.create");
  const panelTitles = {
    project: t("agent-config.newAgent.workspace"),
    model: t("launch.model"),
  };
  const closePanel = () => {
    const trigger = optionsRef.current?.querySelector<HTMLButtonElement>(`[data-launch-option="${panel}"]`);
    setPanel(null);
    trigger?.focus();
  };
  // Project icons (main 9689da4): the chosen project's ProjectBadge; 「新项目…」 shows the badge it will get (audit P1-11),
  // without a chosen picture: a private upload is read only when it is sent (newAgentHostBinding), never to preview here.
  const projectChip = newProject ? (
    <ProjectBadge icon={projectIconChoice?.picture ? null : projectIconChoice} badge={projectBadge.trim() || autoBadge(projectName, projectBadgeWidth(features)) || "?"} color={projectColorName} fit />
  ) : selectedSummary ? (
    <ProjectBadge icon={projectIcon(icons, hostId, project)} badge={selectedSummary.presentation.badge_label || selectedSummary.presentation.display_name.slice(0, 1) || project.slice(0, 1)} color={selectedSummary.presentation.color ?? "blue"} fit />
  ) : undefined;
  const projectLabel = newProject ? withHost(projectName || t("agent-config.newAgent.newProject")) : selectedSummary ? withHost(selectedSummary.presentation.display_name || project) : t(cwd.trim() ? "agent-config.newAgent.customCwd" : scratchOk ? "agent-config.newAgent.scratchShort" : "agent-config.newAgent.needWorkspace");
  const locked = busy || !!createdAgent;
  const unspecified = t("agent-config.newAgent.unspecified");
  const models = secondaryVariant ? variantCatalogModels(chosenVariant) : (catalog?.models ?? []);
  // The profile's default model left upstream (cutex lists it under unavailableModels): starting with
  // it would fail, so the form starts with the first model the profile still offers, and says so.
  const goneDefault = !secondaryVariant && catalog?.selectedModel && catalog.unavailableModels?.some((u) => u.id === catalog.selectedModel) ? catalog.selectedModel : null;
  const defaultModel = secondaryVariant ? (chosenVariant!.defaults.model ?? null) : goneDefault ? (models[0]?.id ?? null) : (models.find((m) => m.isDefault)?.id ?? catalog?.selectedModel ?? chosen?.model ?? null);
  useEffect(() => {
    if (goneDefault && !launch.model && defaultModel && canLaunch && !locked) patchLaunch({ model: defaultModel, reasoningEffort: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goneDefault, defaultModel, launch.model, canLaunch, locked]);
  const model = launch.model || defaultModel;
  const modelUnavailable = canLaunch && unlistedModel(models, model, secondaryVariant ? !!chosenVariant : !!catalog && !catalog.modelsUnavailableReason);
  const row = models.find((m) => m.id === model);
  // Unknown modalities allow images and the native decides (lib/modelModalities) — except DSH, which takes images
  // only on a model cutex lists with them (r265 DSH accepts images per model; nothing to ask before the agent exists).
  const canImages = modalitiesAllowImages(row?.inputModalities, !dsh);
  const imageLimit = claude ? CLAUDE_MAX_IMAGE_BYTES : MAX_IMAGE_BYTES;
  const oversized = images.find((image) => image.bytes > imageLimit);
  const firstInput = draftSubmit({ text: task, images, skills: claude ? [] : pickedSkills });
  const imageError = images.length && !canImages ? t("composer.image.unsupported") : oversized ? t("composer.image.tooLarge", { name: oversized.name }) : firstInput.extra.length > MAX_EXTRA_INPUTS ? t("agent-config.newAgent.tooManyAttachments") : null;
  const disabled = blockCreation || !online || claudeBlocked || runtimeBlocked || !!accountIssue || !name.trim() || busy || imageLoading || !!imageError || modelUnavailable || missingWorkspace || worktreeWaiting || newProjectBlocked || (newProject && (!projectName.trim() || projectBadgeComposing || displayWidth(projectBadge.trim()) > projectBadgeWidth(features)));
  // Why 发送 cannot act, with the fix (components/ReasonButton; owner 2026-12-09): the tip on hover / focus, a press leads there.
  const badgeBad = newProject && (projectBadgeComposing || displayWidth(projectBadge.trim()) > projectBadgeWidth(features));
  const sendReason = busy || imageLoading ? null : firstReason(
    elsewhereCreating && t("agent-config.newAgent.createInFlight"),
    blockCreation && t(issue?.name ? "firstAgent.name" : issue?.unknown || issue?.saved ? "firstAgent.refresh" : "firstAgent.check"),
    !online && t("hostPicker.unavailable", { host: hostLabel }),
    claudeBlocked && t("agent-config.newAgent.claudeUnsupported"),
    runtimeBlocked && t("agent-config.newAgent.reason.runtime"),
    accountIssue,
    newProjectBlocked && t("agent-config.newAgent.kind.newUnsupported"),
    !name.trim() && t("agent-config.newAgent.reason.name"),
    newProject && !projectName.trim() && t("agent-config.newAgent.reason.newProjectName"),
    newProject && named?.match.kind === "active" && !named.match.reusable && t("agent-config.newAgent.reason.newProjectTaken"),
    badgeBad && t(features.has("project-badge-wide") ? "projects.badgeHintWide" : "projects.badgeHint"),
    missingWorkspace && (rootless ? t("agent-config.newAgent.reason.projectRoot", { project: rootless.presentation.display_name || rootless.project_id }) : newProject ? t("agent-config.newAgent.reason.newProjectDir") : t("agent-config.newAgent.reason.workspace")),
    modelUnavailable && t("composer.model.unlisted"),
    worktreeWaiting && (worktreeBase.state === "error" ? t("worktree.baseError", { error: worktreeBase.error instanceof Error ? worktreeBase.error.message : String(worktreeBase.error) }) : t("worktree.baseLoading")),
    imageError,
  );
  const leadToFix = () => {
    if (accountIssue) configureAccount.current?.focus();
    else if (!name.trim()) nameInput.current?.focus();
    else if (newProject && !projectName.trim()) projectNameInput.current?.focus();
    else if (newProject && missingWorkspace) projectDirInput.current?.focus();
    else if (newProject && badgeBad) setPanel("project");
    else if (missingWorkspace && !rootless) setPanel("project");
    else if (missingWorkspace && rootless) setRootSignal((n) => n + 1);
    else if (modelUnavailable) { setPanel(null); setModelSignal((n) => n + 1); }
  };
  /** First thing the owner still has to fill in, shown in the composer. */
  const missing = !name.trim() ? t("agent-config.newAgent.needName") : missingWorkspace ? t(project && !newProject ? "agent-config.newAgent.projectNoRoot" : "agent-config.newAgent.needWorkspace") : null;
  const addImages = async (files?: File[]) => {
    if (locked || imageLoadingRef.current) return;
    if (!canImages) { setError(t("composer.image.unsupported")); return; }
    if (!files && imagePickBlocked) return;
    const generation = draftGeneration.current;
    imageLoadingRef.current = true;
    setImageLoading(true);
    setError(null);
    try {
      const additions: (DraftImage & { bytes: number })[] = [];
      if (files) {
        for (const file of files.filter((file) => file.type.startsWith("image/"))) {
          const url = await imageFileToDataUrl(file, imageLimit);
          if (generation !== draftGeneration.current) return;
          if (!url) { setError(t("composer.image.tooLarge", { name: file.name || "image" })); continue; }
          additions.push({ id: crypto.randomUUID(), name: file.name || "image", bytes: dataUrlBytes(url), preview: url, source: { kind: "data", url } });
        }
      } else {
        const selected = await pickHostImagesForDraft(hostId, api, imageDraftSignal(), imageLimit);
        if (generation !== draftGeneration.current) return;
        for (const image of selected) {
          if (image.error) { setError(t(image.error === "tooLarge" ? "composer.image.tooLarge" : "composer.image.unreadable", { name: image.name })); continue; }
          if (image.shrunk && image.preview) {
            additions.push({ id: crypto.randomUUID(), name: image.name, bytes: image.size, preview: image.preview, source: { kind: "data", url: image.preview } });
          } else {
            additions.push({ id: crypto.randomUUID(), name: image.name, bytes: image.size, preview: image.preview, pickedLocally: true, source: { kind: "path", path: image.path } });
          }
        }
      }
      setImages((previous) => [...previous, ...additions]);
    } catch (e) {
      if (generation === draftGeneration.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (generation === draftGeneration.current) { imageLoadingRef.current = false; setImageLoading(false); }
    }
  };
  const loadSkills = () => {
    setPanel(null);
    const generation = draftGeneration.current;
    api.codexRequest("skills/list", {}).then((result) => {
      if (generation !== draftGeneration.current) return;
      setAllSkills((result as SkillsListResponse).data.flatMap((entry) => entry.skills));
      setSkillsError(null);
    }, (e: unknown) => { if (generation === draftGeneration.current) setSkillsError(e instanceof Error ? e.message : String(e)); });
  };
  const shownModel = model ? modelName(model, (isClaudeCatalog(catalog) ? claudeShortName(models, model, t) : null) ?? row?.displayName, chosen?.id) : unspecified;
  // No alias / model id in the normal UI (owner 2026-11-18).
  const shownModelTitle = undefined;
  // The row's own levels; without a pick, the level cutex will actually use (a profile default the
  // model does not offer falls back, design 028 (b)). Nothing is sent unless the owner picks one.
  const efforts = secondaryVariant ? (row?.supportedReasoningEfforts.length ? row.supportedReasoningEfforts : [...(runtimeEfforts(chosenVariant!.runtime) ?? [])]) : (row?.supportedReasoningEfforts ?? []);
  // No pick: the host's resolution for the row (cutex resolved-reasoning-effort), else the level worked out here the
  // old way (design 028 (b)), else 「—」 with 未上报 / 不支持 — never 「默认」 (owner 2026-11-20, lib/effortDisplay).
  const effortView = launchEffortShown(launch.reasoningEffort, secondaryVariant ? null : row, secondaryVariant ? variantEffort(chosenVariant!, model) : effectiveDefaultEffort(model, launch.model ? null : (chosen?.modelReasoningEffort ?? null), efforts, row?.defaultReasoningEffort ?? null), claude);
  const effort = effortView.level;
  const effortLabel = effortText(t, effortView);
  const effortHover = effortTip(t, effortView);
  const workspace = !dsh && !claude && launch.sandbox === "workspace-write";
  const network = launch.sandbox === "danger-full-access" || (workspace && launch.networkAccess);
  const mode = permissionModeOfLaunch(launch.sandbox, launch.approvalPolicy, launch.approvalsReviewer);
  const permissionsEdited = LAUNCH_PERMISSION_KEYS.some((k) => launchEdits.has(k));
  // The host's defaults not known (still reading, or the read failed) and no mode picked: the chip says the host decides.
  const modeFromHost = !permissionsEdited && !hostDefaultsKnown(defaultsStatus);
  const approvalLabel = (v: string) => t(v === "never" ? "agent-config.newAgent.approvalNever" : "agent-config.newAgent.approvalAsk");
  const codexModeLabel = (value: ReturnType<typeof permissionModeOfLaunch>) => t(`composer.mode.${value}`);
  const claudeModeLabel = (value: ClaudeLaunchMode) => t(`composer.claudeMode.${value}`);
  const inheritedMode = hostDefaultsKnown(defaultsStatus)
    ? permissionModeOfLaunch(defaults.sandbox, defaults.approvalPolicy, defaults.approvalsReviewer) : null;
  const inheritedLabel = inheritedMode
    ? t("agent-config.newAgent.inheritDefault", { value: codexModeLabel(inheritedMode) })
    : t("agent-config.newAgent.hostDefaultMode");
  const useInherited = claudeInherits && !pickedClaudeMode;
  const codexLabel = modeFromHost ? t("agent-config.newAgent.hostDefaultMode") : codexModeLabel(mode);
  const claudeLabel = useInherited ? inheritedLabel : shownMode ? claudeModeLabel(shownMode) : null;
  const previousPermission = lastPermission === "codex" && (claude || dsh) && permissionsEdited && mode !== "full" ? codexLabel
    : lastPermission === "claude" && (!claude || !pickedClaudeMode) && claudeMode && claudeMode !== "bypassPermissions" ? claudeModeLabel(claudeMode)
    : lastPermission === "acp" && acpSandbox && acpSandbox !== "danger-full-access" && !acpFields?.sandboxes.includes(acpSandbox) ? t(`launch.sandbox.${acpSandbox}`)
    : null;
  const permissionMenu = dsh ? null : claude ? (shownMode ? claudeLabel : null) : codexLabel;
  const onPermissionOpen = () => { setPanel(null); setPermissionSignal(0); };
  const patchLaunch = (patch: Partial<LaunchForm>) => {
    if (locked) return;
    if (LAUNCH_PERMISSION_KEYS.some((key) => key in patch)) setLastPermission("codex");
    setLaunch((f) => ({ ...f, ...patch }));
    setLaunchEdits((e) => new Set([...e, ...(Object.keys(patch) as (keyof LaunchForm)[])]));
  };
  /** Settings → Profiles (添加 or the list) on the form's host; the draft waits in lib/newAgentReturn. */
  const toProfiles = (create: boolean) => {
    if (locked) return;
    // Only a Profile the owner picked is kept: the project default is worked out again on return (项目可用 Profile).
    const form: NewAgentDraft = { name, submittedNames, avatar, avatarFollow, picture, task, images, pickedSkills, project, cwd, cwdTouched, profile: profilePicked.current ? profile : "", start, memoryInjection: memoryOn, launch, launchTouched, launchEdits: [...launchEdits], claudeMode, lastPermission, variantPick, acpSandbox, acpApproval, projectName, projectBadge, projectColorName, projectIconChoice, asDirector, directorChoices };
    keepNewAgentDraft({ hostId, params, form });
    // Host pages open on the form's host (the settings host picker; reset when Settings closes).
    if (hostId !== scope.focus) setSettingsHost(hostId);
    useApp.getState().openSettings("profiles", create ? { create: true } : undefined);
  };
  const profileList = (close: () => void) => {
    const select = (value: string) => {
      if (locked) return;
      profilePicked.current = true;
      setProfile(value);
      setLaunch((f) => ({ ...f, model: "", reasoningEffort: "" }));
      close();
    };
    // Profile auto-pick: provider first, then 「自动」 + that provider's accounts (owner order).
    const shownGroup = autoOk ? groups.find((g) => g.family === auto.family) : undefined;
    /** 「自动」 is what will be sent (a refused pick fell back to a manual account). */
    const autoSelected = auto.state.kind === "ready" || auto.state.kind === "loading";
    const pick = pickEntry?.pick ?? null;
    const details = pick ? pickDetails(pick, t, (name) => (tokenHints[name] ? t(claudeTokenHintKey(null)) : null)) : [];
    const autoLabel = pick ? t("autoPick.autoRecommend", { reason: pickReason(pick, t) }) : pickEntry ? t("autoPick.auto") : t("autoPick.autoLoading");
    const defaultIssue = authReason(effectiveProfile(profiles, ""));
    const accounts = shownGroup ? (available ?? []).filter((p) => p.providerFamily === shownGroup.family) : (available ?? []);
    return (
      <div className="grid grid-cols-1 gap-1 p-1">
        {shownGroup ? (
          <>
            <div className="px-2 py-1 text-xs text-subtle">{t("autoPick.provider")}</div>
            <div className="flex flex-wrap gap-1 px-1 pb-1" role="group" aria-label={t("autoPick.provider")} data-testid="new-agent-providers">
              {groups.map((g) => (
                <button type="button" key={g.family} disabled={locked} aria-pressed={g.family === shownGroup.family} title={g.fullLabel === g.label ? undefined : g.fullLabel}
                  onClick={() => { if (g.family !== shownGroup.family) select(profileForFamily(groups, g.family, effectiveProfile(profiles, ""))); }}
                  className={`rounded-full border px-2.5 py-0.5 text-xs ${g.family === shownGroup.family ? "border-accent bg-accent/10 text-foreground" : "border-border text-muted hover:bg-surface-2"}`}>
                  {g.label}
                </button>
              ))}
            </div>
            <div className="px-2 py-1 text-xs text-subtle">{t("agent-config.newAgent.profile")}</div>
            {groupOffersAuto(shownGroup) && (
              <>
                <div className="flex items-center gap-0.5">
                  <button type="button" disabled={locked || (!!pickEntry && !pick)} onClick={() => select(autoProfile(shownGroup.family))} className="launch-profile-choice min-w-0 flex-1" title={t("autoPick.autoHint")} data-testid="new-agent-auto">
                    <span className="min-w-0 whitespace-normal">{autoLabel}</span>{autoSelected && <Icon name="checked" className="shrink-0 text-accent" />}
                  </button>
                  {(details.length > 0 || pickEntry?.refusal) && (
                    <button type="button" aria-label={t("autoPick.details")} aria-expanded={pickDetailsOpen} title={pick ? details.join("\n") : pickEntry?.refusal?.detail}
                      onClick={() => setPickDetailsOpen((open) => !open)} className="shrink-0 rounded-md p-1.5 text-subtle hover:bg-surface-2 hover:text-foreground" data-testid="new-agent-auto-details">
                      <Icon name="info" />
                    </button>
                  )}
                </div>
                {pickDetailsOpen && (
                  <ul className="mx-2 mb-1 grid gap-0.5 rounded-md bg-surface-2 px-2 py-1.5 text-xs text-muted" data-testid="new-agent-auto-detail-list">
                    {pick ? details.map((line) => <li key={line}>{line}</li>) : <><li className="text-foreground">{t(pickEntry?.refusal?.code === "auto_pick_unavailable" ? "autoPick.unavailable" : "autoPick.noCandidate")}</li><li className="break-words">{pickEntry?.refusal?.detail}</li></>}
                  </ul>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <div className="px-2 py-1 text-xs text-subtle">{t("agent-config.newAgent.profile")}</div>
            {profileRuntimeAvailable(effectiveProfile(profiles, ""), features) && <button type="button" disabled={locked} onClick={() => select("")} className="launch-profile-choice">
              <ProfileChoiceName profile={effectiveProfile(profiles, "")} hostId={hostId}>{t("agent-config.newAgent.profileDefault", { name: defaultName })}</ProfileChoiceName>
              {defaultIssue && <span className="text-xs text-warn-text">{defaultIssue}</span>}{!profile && <Icon name="checked" className="text-accent" />}
            </button>}
          </>
        )}
        {accounts.map((p) => {
          const runtime = defaultVariantOf(p)?.runtime ?? p.cliKind;
          const issue = authReason(p);
          return (
            <ReasonButton key={p.id} disabled={locked} reason={isClaudeProfile(p) && !claudeOk ? t("agent-config.newAgent.claudeUnsupported") : null} onClick={() => select(p.id)} className="launch-profile-choice" data-new-agent-profile={p.id}>
              <ProfileChoiceName profile={p} hostId={hostId}>{isClaudeProfile(p) && !claudeOk ? t("agent-config.newAgent.claudeUnsupportedOption", { name: p.name }) : p.name}</ProfileChoiceName>
              <CreationRuntimeTag runtime={runtime} enabled={isAcpRuntime(runtime) && acpRuntimeAvailable(runtime, features)} />
              {issue && <span className="text-xs text-warn-text">{issue}</span>}
              <ProfileScopeTag scope={profileScope} profileId={p.id} />
              {(shownGroup ? !autoSelected && chosen?.id === p.id : profile === p.id) && <Icon name="checked" className="text-accent" />}
            </ReasonButton>
          );
        })}
        {/* Add / manage profiles of this host without losing the draft (Settings → Profiles offers the way back). */}
        <div className="my-0.5 border-t border-border" role="separator" />
        <button type="button" disabled={locked} onClick={() => (close(), toProfiles(true))} className="launch-profile-choice text-muted" data-testid="new-agent-add-profile">
          <span>{t("agent-config.newAgent.addProfile")}</span>
          <Icon name="add" />
        </button>
        <button type="button" disabled={locked} onClick={() => (close(), toProfiles(false))} className="launch-profile-choice text-muted">
          <span>{t("agent-config.newAgent.manageProfiles")}</span>
        </button>
      </div>
    );
  };
  const detailsPanel = panel && (
            <MenuLayersContext.Provider value={layers}><div ref={detailsRef} id="agent-launch-options" role="dialog" aria-label={panelTitles[panel]} className="launch-popover">
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="text-sm font-medium">{panelTitles[panel]}</h2>
                <button type="button" onClick={closePanel} aria-label={t("common.close")} className="rounded-md p-1 text-subtle hover:bg-surface-2 hover:text-foreground"><Icon name="close" size="md" /></button>
              </div>
              <fieldset disabled={busy || !!createdAgent} className="min-w-0">
                {panel === "project" && (
                  <LaunchFieldsBox>
                    <div className="launch-fields">
                      <div className="launch-field">
                        {t("agent-config.newAgent.project")}
                        <span className="truncate py-1 text-foreground">{projectLabel}</span>
                      </div>
                      <div className="launch-field">
                        <label htmlFor="agent-launch-cwd">{t("agent-config.newAgent.cwd")}</label>
                        <div className="flex min-w-0 items-center gap-1.5">
                          <input id="agent-launch-cwd" className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1 font-mono text-xs outline-none focus:border-accent"
                            value={cwd} onChange={(e) => { setCwd(e.target.value); setCwdTouched(true); }}
                            placeholder={root ? shortenHome(root) : !project && scratchOk ? t("agent-config.newAgent.scratchCwd") : t(remote ? "agent-config.newAgent.cwdRequiredRemote" : "agent-config.newAgent.cwdRequired")} />
                          <button type="button" disabled={pickBlocked} title={pickBlocked ? t("remote.noDirBrowse") : t("agent-config.newAgent.pickFolder")} aria-label={t("agent-config.newAgent.pickFolder")} onClick={() => void pick()} className="shrink-0 rounded-md p-1.5 text-muted hover:bg-surface-2 disabled:opacity-40"><Icon name="folderOpen" size="md" /></button>
                        </div>
                      </div>
                    </div>
                    {rootless && <ProjectRootPrompt hostId={hostId} project={rootless} remote={remote} className="mt-3" />}
                    <p className="mt-3 text-xs text-subtle">{t(newProject ? "agent-config.newAgent.cwdNewProjectHint" : project ? (root ? "agent-config.newAgent.cwdHint" : "agent-config.newAgent.projectNoRootHint") : scratchOk ? "agent-config.newAgent.scratchHint" : "agent-config.newAgent.cwdRequiredHint")}</p>
                    {worktreeShown && <div className="mt-3"><WorktreeChoice value={worktreeChoice} onChange={setWorktreeChoice} base={worktreeBase} hostId={hostId} disabled={busy} /></div>}
                    {newProject && (
                      <div className="mt-3 border-t border-border pt-2">
                        <SettingRow agents="none" source="host" label={t("projects.badge")} info={t(features.has("project-badge-wide") ? "projects.badgeHintWide" : "projects.badgeHint")}><BadgeTextInput value={projectBadge} onChange={setProjectBadge} maxWidth={projectBadgeWidth(features)} onCompositionChange={setProjectBadgeComposing} aria-label={t("projects.badge")} placeholder={autoBadge(projectName, projectBadgeWidth(features))} className="w-20 rounded border border-border bg-background px-2 py-1 text-sm outline-none focus:border-accent" /></SettingRow>
                        <SettingRow agents="none" source="host" label={t("projects.color")}><ProjectColorButton value={projectColorName} onChange={setProjectColorName} hex={features.has(PROJECT_COLOR_HEX_FEATURE)} preview={{ badge: projectBadge.trim() || autoBadge(projectName, projectBadgeWidth(features)) || "?", icon: projectIconChoice }} /></SettingRow>
                      </div>
                    )}
                    <SettingRow agents="newAgents" source="host" label={t("agent-config.newAgent.start")} hint={hasTask ? t("agent-config.newAgent.taskStarts") : undefined}>
                      <Toggle checked={start || hasTask} reason={hasTask ? t("agent-config.newAgent.taskStarts") : undefined} onChange={setStart} />
                    </SettingRow>
                    {memoryOk && (
                      <SettingRow agents="newAgents" source="host" label={t("agent-config.memoryInjection.label")} hint={t("agent-config.memoryInjection.newHint")}>
                        <Toggle data-testid="new-agent-memory" checked={memoryOn} onChange={setMemoryOn} />
                      </SettingRow>
                    )}
                  </LaunchFieldsBox>
                )}
                {panel === "model" && (
                  <LaunchModelPanel
                    profile={chosen?.id ?? null} catalog={secondaryVariant ? (chosen ? variantCatalogView({ id: chosen.id, name: chosen.name }, chosenVariant) : null) : catalog} runtime={acp} variantModel={secondaryVariant ? (chosenVariant!.defaults.model ?? null) : null}
                    form={launch} touched={launchTouched}
                    onChange={patchLaunch}
                    onReset={() => { clearLaunchEdits(); setLaunch(formFrom(defaults)); }} />
                )}
              </fieldset>
            </div></MenuLayersContext.Provider>
  );

  return (
    <LaunchPage intro={<LaunchIntro columns={{ hostId, profileId: chosen?.id, profiles: available ?? null,
      auto: auto.state.kind === "ready" || auto.state.kind === "loading", disabled: locked,
      unavailable: (p) => (isClaudeProfile(p) && !claudeOk ? t("agent-config.newAgent.claudeUnsupported") : null),
      // Keep an incomplete account selectable so its configuration link can preserve the draft.
      description: authReason,
      tag: (p) => {
        const issue = authReason(p);
        return <>
          {issue && <span className="mr-1 text-xs text-warn-text">{issue}</span>}
          <ProfileScopeTag scope={profileScope} profileId={p.id} showDefault={false} />
        </>;
      },
      onSelect: (id) => { if (locked) return; profilePicked.current = true; setProfile(id); setLaunch((f) => ({ ...f, model: "", reasoningEffort: "" })); setPanel(null); } }} provider={chosen ? profileProvider(chosen) : undefined} icon={<Icon name="toolSkill" size="xl" />} title={t("agent-config.newAgent.welcome")} hint={t(missingWorkspace ? "agent-config.newAgent.welcomeHintWorkspace" : "agent-config.newAgent.welcomeHint")} />}>
      <LaunchDock>
        {/* A host with personal assistants offers one here too (its own create form, on that host). */}
        {features.has(PERSONAL_ASSISTANTS_FEATURE) && !locked && <AssistantChoice hostId={hostId} disabled={!online} />}
        {projectReady?.outcome === "reused" && projectReady.id === project && <p role="status" className="mb-2 text-xs text-subtle">{t("agent-config.newAgent.projectReused", { project: projectReady.name })}</p>}
        {elsewhere && !locked && named?.match.kind !== "archived" && (
          <p className="mb-2 text-xs text-warn">
            {t("agent-config.newAgent.sameNameElsewhere", { host: scope.host(elsewhere.hostId)?.label ?? elsewhere.hostId, project: elsewhere.displayName })}
            <button type="button" className="ml-2 underline" onClick={() => { pendingSwitch.current = { hostId: elsewhere.hostId, projectId: elsewhere.projectId }; target.setHostId(elsewhere.hostId); }}>{t("agent-config.newAgent.switchHost")}</button>
          </p>
        )}
        {elsewhereCreating && <p role="status" className="mb-2 text-sm text-muted">{t("agent-config.newAgent.createInFlight")}</p>}
        {abandonedHost === hostId && !issue && <p role="status" className="mb-2 text-sm text-muted">{t("firstAgent.abandoned")}</p>}
        {issue && <FirstAgentNotice host={hostId} issue={issue} busy={busy || unresolved?.busy} rename={() => nameInput.current?.focus()}
          abandon={abandonCreate && (() => {
            abandonCreate();
            setIssue(null);
            setError(null);
            setAbandonedHost(hostId);
          })}
          useName={value => { setName(value); setIssue(null); nameInput.current?.focus(); }} retry={disabled ? undefined : () => void create()} />}
        {error && (
          // A long error scrolls in its own box (docs/ui/states.md): the form below stays where it was.
          <div data-new-agent-error="" className="mb-3 max-h-24 overflow-y-auto [overflow-wrap:anywhere]"><ErrorNote>
            {failedStep === "director"
              ? t("agent-config.newAgent.directorFailed", { error }) + (start ? ` ${t("agent-config.newAgent.notStarted")}` : "")
              : failedStep === "appearance" ? t("agent-config.newAgent.appearanceFailed", { error })
              : error}
            {failedStep && createdAgent && (
              <button onClick={() => void openAgent(createdAgent, hostId)} className="ml-2 underline">{t("agent-config.newAgent.openAgent")}</button>
            )}
          </ErrorNote></div>
        )}
        {!online && <p className="mb-2 text-xs text-warn">{t("hostPicker.unavailable", { host: hostLabel })}</p>}
        {auto.state.kind === "refused" && !locked && (
          <p role="status" className="mb-2 text-xs text-warn" title={auto.state.detail} data-testid="new-agent-auto-refused">
            {auto.state.code === "auto_pick_unavailable" ? t("autoPick.unavailable") : t("autoPick.refused", { name: chosen?.name ?? "—" })}
          </p>
        )}
        {claudeBlocked && <p className="mb-2 text-xs text-warn">{t("agent-config.newAgent.claudeUnsupported")}</p>}
        {claude && claudeOk && <ComponentNotice name={CLAUDE_RUNTIME_COMPONENT} hostId={hostId} className="mb-2" />}
        {acp && !dshBlocked && <ComponentNotice name={ACP_RUNTIME_INFO[acp].component} hostId={hostId} className="mb-2" />}
        {runtimeBlocked && <p className="mb-2 text-xs text-warn">{t("modules.component.blocksStart", { component: t(`modules.component.${acp ? ACP_RUNTIME_INFO[acp].component : CLAUDE_RUNTIME_COMPONENT}.name` as MessageKey) })}</p>}

        <div ref={optionsRef} className="relative">
          {panel === "model" && detailsPanel}
          <fieldset disabled={locked} className="launch-settings mb-3" aria-label={t("agent-config.newAgent.settings")}>
            {chosen && chosenVariant && variantList && (
              <div className="launch-setting-row launch-setting-single" data-launch-runtime={chosenVariant.runtime}>
                <div className="launch-inline-control" title={t("variants.agent.fixed")}>
                  <span className="shrink-0 text-subtle">{t("variants.agent.variant")}</span>
                  <NewAgentRuntimePicker variants={variantList} chosen={chosenVariant} defaultId={defaultVariantOf(chosen)?.id} features={features}
                    onChange={(id) => { setVariantPick({ profile: chosen.id, id }); setLaunch((f) => ({ ...f, model: "", reasoningEffort: "" })); setPanel(null); }} />
                  <span className="ml-auto min-w-0 truncate text-subtle">{t("variants.agent.fixed")}</span>
                </div>
              </div>
            )}
            <div className="launch-setting-row launch-setting-model">
              <Popover width="w-72" triggerTitle={t("agent-config.newAgent.profile")} onOpen={() => setPanel(null)}
                trigger={<LaunchValue label={t("agent-config.newAgent.profile")} value={auto.state.kind === "ready" ? `${t("autoPick.auto")} · ${chosen?.name ?? ""}` : auto.state.kind === "loading" ? t("autoPick.autoLoading") : (chosen?.name ?? unspecified)} />}>
                {profileList}
              </Popover>
              {canLaunch && models.length > 0 ? <Menu title={t("composer.modelTitle")} onOpen={() => setPanel(null)}
                trigger={<LaunchValue label={t("composer.modelTitle")} value={shownModel} title={shownModelTitle} />} align="right"
                items={models.map((m) => ({ value: m.id, label: modelName(m.id, m.displayName, chosen?.id) }))}
                selected={model} onSelect={(model) => patchLaunch({ model, reasoningEffort: "" })} /> : (
                <button type="button" disabled={!canLaunch} data-launch-option="model" onClick={() => setPanel("model")}>
                  <LaunchValue label={t("composer.modelTitle")} value={shownModel} title={shownModelTitle} />
                </button>
              )}
              {canLaunch && efforts.length > 0 ? <Menu title={t("composer.effortTitle")} align="right" onOpen={() => setPanel(null)}
                trigger={<LaunchValue label={t("launch.reasoning")} value={effortLabel} title={effortHover ? `${t("launch.reasoning")}: ${effortLabel}\n${effortHover}` : undefined} />}
                items={efforts.map((e) => { const key = `composer.effort.${e}` as MessageKey; return { value: e, label: t(key) === key ? e : t(key) }; })}
                selected={effort} onSelect={(reasoningEffort) => patchLaunch({ reasoningEffort })} /> : (
                <button type="button" disabled={!canLaunch} onClick={() => setPanel("model")}><LaunchValue label={t("launch.reasoning")} value={effortLabel} title={effortHover ? `${t("launch.reasoning")}: ${effortLabel}\n${effortHover}` : undefined} /></button>
              )}
            </div>
            {canLaunch && (
              <details className="col-span-full min-w-0" data-launch-more="">
                <summary className="cursor-pointer text-meta text-muted hover:text-foreground" onClick={() => setPanel(null)}>{t("menu.more")}</summary>
                <div className="mt-1 grid gap-1.5">
                  {dsh && acpFields && (
                    <div className="launch-setting-row" data-acp-launch-permissions={acp ?? ""}>
                      {acpFields.sandboxes.length > 0 && (
                        <Menu<AcpSandbox | "inherit"> title={t("launch.sandbox")} onOpen={() => setPanel(null)}
                          trigger={<LaunchValue label={t("launch.sandbox")} value={acpSandbox ? t(`launch.sandbox.${acpSandbox}`) : t("agent-config.newAgent.inheritDefault", { value: t(`launch.sandbox.${defaults.sandbox}`) })} />}
                          items={[{ value: "inherit" as const, label: t("agent-config.newAgent.inheritDefault", { value: t(`launch.sandbox.${defaults.sandbox}`) }) }, ...acpFields.sandboxes.map((v) => ({ value: v, label: t(`launch.sandbox.${v}`) }))]}
                          selected={acpSandbox ?? "inherit"} onSelect={(v) => { if (!locked) { setAcpSandbox(v === "inherit" ? null : v); setLastPermission("acp"); } }} />
                      )}
                      {acpFields.sandboxes.length === 0 && <span className="launch-inline-control text-subtle" title={t("agent-config.newAgent.noWorkspaceSandboxHint")} data-acp-no-sandbox="">{t("agent-config.newAgent.noWorkspaceSandbox")}</span>}
                      {geminiApproval ? (
                        <Menu<AcpApproval> title={t("launch.approval")} onOpen={() => setPanel(null)}
                          trigger={<LaunchValue label={t("launch.approval")} value={createApproval === "on-request" && !acpApproval ? t("agent-config.newAgent.geminiApprovalDefault") : approvalLabel(createApproval ?? "on-request")} />}
                          items={ACP_APPROVALS.map((v) => ({ value: v, label: v === "on-request" ? t("agent-config.newAgent.geminiApprovalDefault") : approvalLabel(v) }))}
                          selected={createApproval} onSelect={(v) => !locked && setAcpApproval(v)} />
                      ) : (
                      <Menu<AcpApproval | "inherit"> title={t("launch.approval")} onOpen={() => setPanel(null)}
                        trigger={<LaunchValue label={t("launch.approval")} value={acpApproval ? approvalLabel(acpApproval) : t("agent-config.newAgent.inheritDefault", { value: approvalLabel(defaults.approvalPolicy) })} />}
                        items={[{ value: "inherit" as const, label: t("agent-config.newAgent.inheritDefault", { value: approvalLabel(defaults.approvalPolicy) }) }, ...ACP_APPROVALS.map((v) => ({ value: v, label: approvalLabel(v) }))]}
                        selected={acpApproval ?? "inherit"} onSelect={(v) => !locked && setAcpApproval(v === "inherit" ? null : v)} />
                      )}
                    </div>
                  )}
                  {!dsh && (claude ? (
                    <div className="launch-setting-row" title={t("agent-config.newAgent.claudeRulesHint")}>
                      <div className="launch-inline-control">
                        <span className="text-subtle">{t("agent-config.newAgent.ruleSource")}</span>
                        <span>{t("agent-config.newAgent.profile")}</span>
                      </div>
                      <div className="launch-inline-control">
                        <span className="text-subtle">{t("agent-config.profile.claudeWrite")}</span>
                        <span>{t(chosen?.claudeAllowWrite === false ? "agent-config.profile.off" : "agent-config.profile.on")}</span>
                      </div>
                      <div className="launch-inline-control">
                        <span className="text-subtle">{t("agent-config.profile.claudeExec")}</span>
                        <span>{t(chosen?.claudeAllowExec === false ? "agent-config.profile.off" : "agent-config.profile.on")}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="launch-setting-row">
                      <Menu title={t("launch.sandbox")} onOpen={() => setPanel(null)}
                        trigger={<LaunchValue label={t("launch.sandbox")} value={t(`launch.sandbox.${launch.sandbox}`)} />}
                        items={SANDBOX_MODES.map((v) => ({ value: v, label: t(`launch.sandbox.${v}`) }))}
                        selected={launch.sandbox} onSelect={(sandbox) => patchLaunch({ sandbox })} />
                      <div className="launch-inline-control">
                        <span className="shrink-0 text-subtle">{t("launch.approval")}</span>
                        <Segmented label={t("launch.approval")} value={launch.approvalPolicy}
                          options={[{ value: "never", label: t("agent-config.newAgent.approvalNever") }, { value: "on-request", label: t("agent-config.newAgent.approvalAsk") }]}
                          onChange={(approvalPolicy) => { setPanel(null); patchLaunch({ approvalPolicy }); }} />
                      </div>
                      <div className="launch-inline-control" title={workspace ? undefined : t("launch.workspaceOnly")}>
                        <span className="shrink-0 text-subtle">{t("launch.network")}</span>
                        <Toggle label={t("launch.network")} checked={network} disabled={!workspace}
                          onChange={(networkAccess) => { setPanel(null); patchLaunch({ networkAccess }); }} />
                      </div>
                    </div>
                  ))}
                  {workspace && (
                    <div className="launch-setting-row launch-setting-single">
                      <Popover width="w-full" triggerTitle={t("launch.writableRoots")} onOpen={() => setPanel(null)}
                        trigger={<LaunchValue label={t("launch.writableRoots")} value={launch.writableRoots.length ? launch.writableRoots.map(shortenHome).join(" · ") : t("launch.noRoots")} />}>
                        {() => <div className="p-2"><div className="mb-2 text-xs text-subtle">{t("launch.writableRootsHint")}</div><WritableRootsEditor roots={launch.writableRoots} onChange={(writableRoots) => patchLaunch({ writableRoots })} /></div>}
                      </Popover>
                    </div>
                  )}
                </div>
              </details>
            )}
            <ProjectKindChoice value={kind} onChange={(next) => { if (!locked) { setPanel(null); pickKind(next); } }} scratchOk={scratchOk} disabled={locked}
              reasons={{ new: optional ? null : t("agent-config.newAgent.kind.newUnsupported"), existing: projects.length ? null : t("agent-config.newAgent.kind.noProjects") }} />
            {kind === "existing" && (
              <div className="launch-project-fields" data-launch-project-fields="existing">
                <label className="flex min-w-0 items-center gap-2">
                  <span className="shrink-0">{t("agent-config.newAgent.kind.pick")}</span>
                  <span className="min-w-0 flex-1"><Select width="w-full" value={project} label={t("agent-config.newAgent.kind.pick")} options={projects.map((p) => {
                    const label = withHost(projects.some((q) => q !== p && q.presentation.display_name === p.presentation.display_name) ? `${p.presentation.display_name} (${p.project_id})` : p.presentation.display_name || p.project_id);
                    return { value: p.project_id, label: p.workspace_root ? label : `${label} · ${t("agent-config.newAgent.projectNoRootTag")}`, entity: projectEntity(hostId, p) };
                  })} onChange={(value) => { setProject(value); setCwdTouched(false); }} /></span>
                </label>
                {rootless && <ProjectRootPrompt hostId={hostId} project={rootless} remote={remote} openSignal={rootSignal} />}
              </div>
            )}
            {kind === "new" && (
              <div className="launch-project-fields" data-launch-project-fields="new">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="w-14 shrink-0">{t("agent-config.newAgent.projectName")}</span>
                  <ProjectIconPicker hostId={hostId} canSyncPicture={features.has("project-icon-pictures")} value={projectIconChoice} onIcon={setProjectIconChoice} badge={projectBadge.trim() || autoBadge(projectName, projectBadgeWidth(features)) || "?"} color={projectColorName} onColor={setProjectColorName} colorHex={features.has(PROJECT_COLOR_HEX_FEATURE)} />
                  <input ref={projectNameInput} value={projectName} onChange={(e) => setProjectName(e.target.value)} aria-label={t("agent-config.newAgent.projectName")} placeholder={t("agent-config.newAgent.kind.namePlaceholder")} />
                </div>
                {named && <ProjectNameHint hostId={hostId} match={named.match} id={named.id} form="agent" onError={setError}
                  onOpen={(id) => { setProject(id); setCwdTouched(false); }} onRestored={(id) => { setProject(id); setCwdTouched(false); }} />}
                <div className="flex min-w-0 items-center gap-2">
                  <span className="w-14 shrink-0">{t("projects.directory")}</span>
                  <input ref={projectDirInput} className="font-mono" value={cwd} onChange={(e) => { setCwd(e.target.value); setCwdTouched(true); }} aria-label={t("projects.directory")} placeholder={t(remote ? "agent-config.newAgent.cwdRequiredRemote" : "agent-config.newAgent.cwdRequired")} />
                  <button type="button" disabled={pickBlocked} title={pickBlocked ? t("remote.noDirBrowse") : t("agent-config.newAgent.pickFolder")} aria-label={t("agent-config.newAgent.pickFolder")} onClick={() => void pick()} className="shrink-0 rounded-md p-1 text-muted hover:bg-surface-2 disabled:opacity-40"><Icon name="folderOpen" size="md" /></button>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-subtle">
                  {createRootOk && (
                    <label className="flex items-center gap-1.5" data-launch-create-missing="">
                      <Toggle size="sm" checked={createMissing} label={t("projects.createMissing")} onChange={setCreateMissing} />
                      {t("projects.createMissing")}
                    </label>
                  )}
                  <span className="min-w-0">{t(!cwdTouched && suggestedDir ? "agent-config.newAgent.kind.dirSuggested" : "agent-config.newAgent.kind.dirLine")}</span>
                </div>
              </div>
            )}
            <div className={project ? "launch-setting-row launch-setting-project" : "launch-setting-row launch-setting-single"}>
              <div className="relative launch-project-anchor">
              <button type="button" data-launch-option="project" aria-expanded={panel === "project"}
                aria-controls={panel === "project" ? "agent-launch-options" : undefined} title={panelTitles.project}
                onClick={() => setPanel((current) => current === "project" ? null : "project")}>
                <LaunchValue label={t("agent-config.newAgent.workspace")} value={cwd.trim() ? shortenHome(cwd.trim()) : root ? shortenHome(root) : t(scratchOk && kind === "scratch" ? "agent-config.newAgent.scratchShort" : "agent-config.newAgent.cwdNone")} icon={kind === "scratch" ? undefined : projectChip} />
              </button>
                {panel === "project" && detailsPanel}
              </div>
              {/* One hint at a time: the switch explains why it is locked (its reason tip); otherwise the row's title says what it does. */}
              {project && <label title={directorReason ? undefined : t("agent-config.newAgent.asDirectorHint")} className="launch-director">
                <span className={`min-w-0 truncate ${!canDirect ? "opacity-50" : ""}`}>{t("agent-config.newAgent.asDirector")}{directorReason && <span className="text-subtle"> · {directorReason}</span>}</span>
                <Toggle size="sm" checked={canDirect && asDirector} reason={!canDirect ? directorReason ?? undefined : undefined} label={t("agent-config.newAgent.asDirector")} onChange={(on) => chooseDirector(project, on)} />
              </label>}
            </div>
            <div className="launch-name-row">
              <label className="launch-name">
                <span className="shrink-0 text-xs text-subtle">{t("agent-config.newAgent.name")}</span>
                <input ref={nameInput} value={name} maxLength={128} onChange={(e) => setName(e.target.value)} placeholder={t("agent-config.newAgent.namePlaceholder")}
                  className="min-w-0 w-full bg-transparent text-sm outline-none placeholder:text-subtle" />
              </label>
              <AgentAvatarPicker key={hostId} name={name} color={chosen ? profileColor(chosen) : null} value={avatar} picture={picture} director={canDirect && asDirector} family={chosen ? modelFamily(chosen) : null}
                hint={{ hostId, projectId: project || null, model: chosen?.model ?? null, cliKind: chosen?.cliKind ?? null }} combine={features.has(AVATAR_COLOR_FEATURE)}
                follow={features.has(HUMAN_AGENT_AVATAR_MODE_FEATURE) ? { on: avatarFollow, onChange: (on) => { if (!locked) setAvatarFollow(on); } } : null}
                onOpen={() => setPanel(null)} onChange={(value, nextPicture) => { if (!locked) { setAvatar(value); setPicture(nextPicture ?? null); setAvatarFollow(false); } }} />
            </div>
          </fieldset>

        <LaunchComposer
          dragOver={dragOver}
          dragEvents={{
            onDragOver: (e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); if (!locked) setDragOver(true); } },
            onDragLeave: () => setDragOver(false),
            onDrop: (e) => { setDragOver(false); if (e.dataTransfer.files.length) { e.preventDefault(); void addImages([...e.dataTransfer.files]); } },
          }}
          attachments={<LaunchAttachments images={images} hostId={hostId} disabled={locked} onRemove={(id) => setImages((previous) => previous.filter((image) => image.id !== id))} />}
          status={<>
            {imageLoading && <div role="status" className="mb-1 flex items-center gap-1 text-xs text-subtle"><Icon name="loading" size="xs" className="animate-spin" />{t("common.loading")}</div>}
            {imageError && <p role="alert" className="mb-1 text-xs text-danger">{imageError}</p>}
            {accountIssue && (
              <p role="alert" className="mb-1 break-words text-xs text-warn-text">
                {chosen?.name} · {accountIssue}{" "}
                <button ref={configureAccount} type="button" disabled={locked} className="underline underline-offset-2"
                  onClick={() => toProfiles(false)}>{t("agent-config.newAgent.manageProfiles")}</button>
              </p>
            )}
            {canLaunch && previousPermission && (
              <p role="alert" data-permission-change="" className="mb-1 text-xs text-warn-text">
                {t("agent-config.newAgent.permissionChange", { previous: previousPermission })}{" "}
                {permissionMenu && <button type="button" disabled={locked} className="underline underline-offset-2"
                  onClick={() => setPermissionSignal(1)}>{t("composer.permissionTitle")} · {permissionMenu}</button>}
              </p>
            )}
            {modelUnavailable && <p role="alert" className="mb-1 text-xs text-warn">{t("composer.model.unlisted")} <button type="button" className="underline underline-offset-2" onClick={() => { setPanel(null); setModelSignal(n => n + 1); }}>{t("composer.model.chooseAvailable")}</button></p>}
          </>}
          textarea={{
            ref: textareaRef, autoFocus: true, value: task, readOnly: locked,
            "aria-label": t("agent-config.newAgent.task"), placeholder: t("agent-config.newAgent.taskPlaceholder"),
            onFocus: () => setPanel(null), onChange: (e) => setTask(e.target.value),
            onPaste: (e) => { const files = [...e.clipboardData.files]; if (files.some((file) => file.type.startsWith("image/"))) { e.preventDefault(); void addImages(files); } },
            onKeyDown: (e) => {
              if (isImeComposing(e) || e.key !== "Enter" || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
              e.preventDefault();
              if (!disabled) void create();
            },
          }}
          hint={missing ?? t(hasTask ? "agent-config.newAgent.sendHint" : "agent-config.newAgent.emptyHint")}
          label={actionLabel} disabled={disabled} reason={sendReason} onBlocked={leadToFix} busy={busy} onSubmit={() => void create()} />
        <fieldset disabled={locked} className="launch-toolbar">
          <HostPicker value={hostId} onChange={target.setHostId} mode={target.mode} title={t("hostPicker.createTitle")} up />
          {locked ? <button type="button" disabled title={t("composer.attach")} className="px-1.5 py-0.5 text-muted"><Icon name="add" size="md" /></button> : <ComposerTools key={`${hostId}:${claude}`}
            canImages={canImages} imagePickBlocked={imageLoading ? t("common.loading") : imagePickBlocked ? t("remote.noAttachments") : null}
            canFiles={false} filesDisabledReason={t("chat.draft.afterCreate")} onMention={() => {}}
            onPickImages={() => void addImages()} skills={allSkills} skillsError={skillsError} onLoadSkills={loadSkills}
            skillRefDisabledReason={claude || dsh ? t("chat.draft.afterCreate") : null}
            onInsertSkill={(skill) => { setPickedSkills((previous) => [...previous, { name: skill.name, path: skill.path }]); setTask((previous) => appendToken(previous, `$${skill.name} `)); textareaRef.current?.focus(); }}
            plan={{ available: !dsh, on: false, disabledReason: t("chat.draft.afterCreate"), set: () => {} }}
            goal={dsh ? undefined : { label: t("composer.tools.goal.unset"), disabledReason: t("chat.draft.afterCreate"), onClick: () => {} }}
            onManage={(tab) => useApp.getState().openSettings(tab)} />}
          {canLaunch && !dsh && <>
            {claude && claudeModes && shownMode ? (
              <Menu<ClaudeLaunchMode | "inherit"> title={t("composer.permissionTitle")} openSignal={permissionSignal} onOpen={onPermissionOpen}
                trigger={<span className={`trim-cap whitespace-nowrap ${(useInherited ? inheritedMode === "full" : shownMode === "bypassPermissions") ? "text-warn" : ""}`}
                  data-testid="new-agent-claude-mode" data-claude-inherit={useInherited ? "" : undefined}>{claudeLabel}</span>}
                items={[...(claudeInherits ? [{ value: "inherit" as const, label: inheritedLabel, description: t("agent-config.newAgent.claudeInheritHint") }] : []), ...claudeModes.map((m) => ({ value: m, label: claudeModeLabel(m), description: t(`composer.claudeModeHint.${m}` as MessageKey) }))]}
                selected={useInherited ? "inherit" : shownMode} onSelect={(m) => {
                  if (locked) return;
                  setClaudeMode(m === "inherit" ? null : m);
                  setLastPermission("claude");
                }}
                footer={<p className="px-2.5 py-1.5 text-caption/[inherit] text-subtle">{t("composer.claudeLaunch.footer")}</p>} />
            ) : claude ? <span className="px-1.5 py-0.5 text-xs text-muted">{t("agent-config.newAgent.claudeRules")}</span> : (
              <Menu title={t("composer.permissionTitle")} openSignal={permissionSignal} onOpen={onPermissionOpen}
                trigger={modeFromHost
                  ? <span className="trim-cap whitespace-nowrap" data-testid="new-agent-mode" data-defaults={defaultsStatus} title={t(defaultsStatus === "failed" ? "agent-config.newAgent.hostDefaultsFailed" : "agent-config.newAgent.hostDefaultsLoading")}>{t("agent-config.newAgent.hostDefaultMode")}</span>
                  : <span className={`trim-cap whitespace-nowrap ${mode === "full" ? "text-warn" : ""}`} data-testid="new-agent-mode">{codexLabel}</span>}
                items={PERMISSION_MODES.map((m) => ({ value: m, label: codexModeLabel(m), description: t(`composer.modeHint.${m}` as MessageKey) }))}
                selected={modeFromHost ? null : mode} onSelect={(m) => m !== "custom" && patchLaunch(LAUNCH_FOR_MODE[m])} />
            )}
          </>}
          <div className="launch-profile-bar ml-auto flex min-w-0 items-center [&>div>button]:px-1 [&>span:not([aria-hidden])]:px-1" onClick={() => setPanel(null)}>
            {chosen ? <ProfileQuota profile={chosen.name} rateLimits={null} rateLimitsAt={null} sessionId={null} busy={busy} switcher={profileList} /> : (
              <Popover align="right" width="w-72" trigger={<><Icon name="member" /><span>{unspecified}</span></>} triggerTitle={t("agent-config.newAgent.profile")}>
                {profileList}
              </Popover>
            )}
            <ChipDivider />
            {canLaunch && models.length > 0 ? (
              <ModelPicker profile={chosen?.name ?? null}
                models={isClaudeCatalog(catalog)
                  ? claudeCatalogChoices(models, model, t).map((c) => ({ model: c.id, displayName: c.name, description: [c.id === defaultModel ? t("quick-chats.defaultProfile") : "", c.description].filter(Boolean).join(" · "), primary: c.primary, tag: c.tag }))
                  : models.map((m) => ({ model: m.id, displayName: m.displayName ?? m.id, description: m.id === defaultModel ? t("quick-chats.defaultProfile") : "" }))}
                current={model} label={shownModel} unavailable={modelUnavailable} openSignal={modelSignal} trigger={<span className="trim-cap max-w-40 truncate">{shownModel}</span>}
                triggerTitle={modelControlTitle(t("composer.modelTitle"), model, shownModel)} onOpen={() => setPanel(null)}
                note={goneDefault ? t("models.defaultGone", { model: goneDefault }) : undefined}
                onSelect={(value) => patchLaunch({ model: value, reasoningEffort: "" })} />
            ) : <button type="button" disabled={!canLaunch} data-launch-option="model" title={modelControlTitle(t("composer.modelTitle"), model, shownModel)}
              onClick={(e) => { e.stopPropagation(); setPanel((current) => current === "model" ? null : "model"); }}
              className="max-w-40 truncate rounded-md px-1 py-0.5 text-xs text-muted hover:bg-surface-2">{shownModel}</button>}
            {canLaunch && efforts.length > 0 && effort ? <EffortPicker claude={claude} effort={effort} skipped={effortView.skipped} efforts={efforts} onChange={(value) => patchLaunch({ reasoningEffort: value })} /> : (
              <button type="button" disabled={!canLaunch} title={[t("composer.effortTitle"), effortHover].filter(Boolean).join("\n")} data-effort-none={effortView.none ?? undefined}
                onClick={(e) => { e.stopPropagation(); setPanel((current) => current === "model" ? null : "model"); }}
                className="whitespace-nowrap rounded-md px-1 py-0.5 text-xs text-muted hover:bg-surface-2">{effortLabel}</button>
            )}
          </div>
        </fieldset>
        </div>
      </LaunchDock>
    </LaunchPage>
  );
}

/** A Profile choice's name after its face (owner 2026-11-24: Profiles show their icon wherever they are named). */
function ProfileChoiceName({ profile, hostId, children }: { profile: ProfileItem | null; hostId: string; children: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      {profile ? <EntityIcon entity={{ kind: "profile", profile, hostId }} /> : <span className="w-4 shrink-0" aria-hidden />}
      <span className="min-w-0">{children}</span>
    </span>
  );
}

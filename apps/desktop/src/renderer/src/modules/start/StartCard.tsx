// Empty conversations use FirstChat. The three-step guide remains available from Help.
import { showFolderResult } from "../../lib/openFolder";
import { FirstChat } from "./FirstChat";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { api, apiFor, bridge } from "../../bridge";
import { Button, Select, TextArea, TextInput } from "../../components/settings/Form";
import { AddHostForm } from "../../components/settings/ConnectionSettings";
import { OnboardingClaudeRuntime } from "../../components/OnboardingClaudeRuntime";
import { TokenImportForm } from "../../components/settings/HostTokenImport";
import { useI18n, type MessageKey } from "../../i18n";
import { rawIdTitle, useModelName } from "../../lib/modelDisplay";
import { INSTALL_GUIDE_URL } from "../../lib/firstRun";
import { hasLocalHost, hasNoHost } from "../../lib/hosts";
import { FirstAgentNotice } from "../../components/FirstAgentNotice";
import { canRetryRetained, expireRecovery, firstAgent, firstAgentIssue, unresolvedFor, useRetainedCreate, useUnresolvedCreate, wizardIdentity, type Wizard, type FirstAgentIssue } from "../../lib/firstAgent";
import { NO_PROGRESS } from "../../lib/newAgentSteps";
import { cachedProfileList, loadProfileList, onProfileListChange } from "../../lib/profileSnapshot";
import { useProfileModels } from "../../lib/profileStartModel";
import { leaveSettings } from "../../lib/openSettings";
import { useSettingsShelf } from "../../lib/settingsShelf";
import { ConceptsFold } from "./Concepts";
import type { NewProfileStart } from "../../lib/newProfileModel";
import { setViewScope } from "../../lib/useHostScope";
import { featuresOf, sidebarOf, useApp } from "../../store";
import { btn } from "../../components/Button";
import { ChoiceCard, ChoiceGroup } from "../../components/ChoiceCard";
import { DesktopInstallPanel } from "../DesktopInstallPanel";
import { canSend, checklist, chosenProfile, firstAgentName, hostStage, isNameConflict, mayRenameFirstAgent, modelProblem, profileSettled, profileStage, rawErrorCode, startModelOf, startStep, teamProjectOf, type HostStage, type ModelProblem, type ProfileStage, type StartStep } from "./model";
import { noteFirstAgent, noteFreshStart, useStartState } from "./state";
import { TryNextCard } from "./TryNext";
import { SetupChoices } from "./SetupChoices";
import { RUNTIME_SETUP_FEATURE } from "../../../../shared/runtimeSetup";
import type { PageParams } from "../slots";

/** The 新建 form of the 项目 page (modules/projects: `project: "__new__"`). */
const NEW_PROJECT = "__new__";

/** 自定义桌面 (step 4): loaded when unfolded. */
const CustomizePanel = lazy(() => import("./CustomizePanel").then((m) => ({ default: m.CustomizePanel })));

/** cutex gives a cwd-less agent a scratch workspace (as 新建智能体: HUMAN_AGENT_SCRATCH_FEATURE). */
const SCRATCH_FEATURE = "human-agent-scratch-cwd";

type HostChoice = "local" | "ssh" | "token";

function Dot({ state, n }: { state: "done" | "open" | "todo"; n: number }) {
  if (state === "done") return <span aria-hidden data-start-dot="done" className="mt-0.5 flex size-5 shrink-0 items-center justify-center text-ok"><Icon name="ok" size="lg" /></span>;
  return <span aria-hidden className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-[1.5px] text-meta font-bold ${state === "open" ? "border-accent text-accent" : "border-border text-subtle"}`}>{n}</span>;
}

function Step({ n, state, title, detail, onChange, children }: { n: number; state: "done" | "open" | "todo"; title: ReactNode; detail?: ReactNode; onChange?: () => void; children?: ReactNode }) {
  const { t } = useI18n();
  return (
    <li data-start-step={n} data-state={state} className="flex gap-2.5 border-t border-border py-2.5 first:border-t-0">
      <Dot state={state} n={n} />
      <div className="min-w-0 flex-1">
        <div className={state === "open" ? "font-semibold text-foreground" : state === "done" ? "text-muted" : "text-subtle"}>{title}</div>
        {(detail || (state === "done" && onChange)) && (
          <div className="text-meta text-subtle">
            {detail}
            {state === "done" && onChange && <button type="button" onClick={onChange} className="ml-1.5 text-accent hover:underline">{t("start.card.change")}</button>}
          </div>
        )}
        {state === "open" && children}
      </div>
    </li>
  );
}

/**
 * The focus host's Profiles: its cached list (kept current by Settings → Profile and cutex's profile events, and told
 * to listeners: lib/profileSnapshot onProfileListChange), read again on another host and whenever Settings closes
 * (a Profile made or signed in there moves the card on).
 */
function useProfiles(hostId: string, connected: boolean): ProfileStage {
  const list = useSyncExternalStore(onProfileListChange, () => cachedProfileList(hostId));
  const settingsOpen = useSettingsShelf((st) => st.open);
  useEffect(() => {
    if (connected && !settingsOpen) void loadProfileList(hostId).catch(() => {});
  }, [hostId, connected, settingsOpen]);
  return useMemo(() => profileStage(connected ? list : null), [connected, list]);
}

function HostStep({ stage, label, open, onChange }: { stage: HostStage; label: string; open: boolean; onChange(): void }) {
  const { t } = useI18n();
  const hosts = useApp((s) => s.hosts);
  const daemon = useApp((s) => s.daemon);
  const openSettings = useApp((s) => s.openSettings);
  const local = hasLocalHost(hosts) && (hosts?.active ?? "local") === "local";
  const [choice, setChoice] = useState<HostChoice>(() => (hasLocalHost(hosts) ? "local" : "ssh"));
  // A host added here becomes the focus (the card follows it).
  const known = useRef(new Set(hosts?.hosts.map((h) => h.id) ?? []));
  const added = () => {
    const now = useApp.getState().hosts;
    const fresh = now?.hosts.find((h) => !known.current.has(h.id));
    if (fresh) void setViewScope({ kind: "host", id: fresh.id });
  };
  const localState: MessageKey = !hasLocalHost(hosts) ? "start.host.local.none" : !local ? "start.host.local.running" : stage === "connected" ? "start.host.local.running" : stage === "notInstalled" ? "start.host.local.notInstalled" : stage === "notRunning" ? "start.host.local.notRunning" : stage === "unauthorized" ? "start.host.local.unauthorized" : stage === "connecting" ? "start.host.local.connecting" : "start.host.local.unreachable";
  const guide = (
    <Button onClick={() => void api.openExternal(INSTALL_GUIDE_URL)} title={INSTALL_GUIDE_URL}>
      <Icon name="toolNotebook" className="mr-1 inline-block align-[-2px]" />
      {t("firstRun.installGuide")}
    </Button>
  );
  const done = stage === "connected" && !open;
  return (
    <Step n={1} state={done ? "done" : "open"} title={done ? t("start.host.done", { host: label }) : t("start.host.title")} detail={done ? t(local ? "start.host.local.running" : "start.host.ssh") : undefined} onChange={onChange}>
      <p className="mt-1 text-meta text-muted">{t("start.host.lead")}</p>
      <ChoiceGroup label={t("start.host.title")} className="mt-2 grid grid-cols-3 gap-1.5">
        {([
          ["local", "start.host.local", localState, !hasLocalHost(hosts)],
          ["ssh", "start.host.ssh", "start.host.ssh.hint", false],
          ["token", "start.host.token", "start.host.token.hint", false],
        ] as const).map(([id, title, hint, blocked]) => (
          // No local host: the card says so (its hint) and why it cannot be picked (the tip).
          <ChoiceCard key={id} checked={choice === id} reason={blocked ? t(hint) : null} data-start-host={id} onClick={() => setChoice(id)} label={t(title)} hint={t(hint)} />
        ))}
      </ChoiceGroup>
      <div className="mt-2" data-start-host-panel={choice}>
        {choice === "local" && local && (stage === "notInstalled" || stage === "notRunning") && (
          <div className="rounded-lg border border-border bg-background p-2.5 text-meta text-muted">
            {stage === "notInstalled" ? (
              <ol className="list-decimal space-y-0.5 pl-5">
                <li>{t("firstRun.notInstalled.step1")}</li>
                <li>{t("firstRun.notInstalled.step2")}</li>
                <li>{t("firstRun.notInstalled.step3")}</li>
              </ol>
            ) : (
              <p className="whitespace-pre-line">{t("firstRun.notRunning.body", { url: daemon.baseUrl })}</p>
            )}
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Button primary onClick={() => void api.reconnectHost()}>{t("firstRun.retry")}</Button>
              {guide}
              {bridge.shell && <Button onClick={() => showFolderResult(bridge.shell?.openLogs())}>{t("firstRun.openLogs")}</Button>}
            </div>
          </div>
        )}
        {choice === "local" && local && stage === "unauthorized" && (
          // Onboarding 2026-12-09: cutex runs but refused the token (a new user saw only the raw banner): what it means,
          // reconnecting (reads the token again), the host settings and the logs; the raw reply stays visible.
          <div className="rounded-lg border border-border bg-background p-2.5 text-meta text-muted" data-start-unauthorized="">
            <p>{t("start.host.unauthorized.body")}</p>
            <p className="mt-1 font-mono text-subtle">{t("start.host.unauthorized.code", { code: `401 ${daemon.kind === "error" ? daemon.message.split(":")[0] : ""}`.trim() })}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Button primary onClick={() => void api.reconnectHost()}>{t("start.host.reconnect")}</Button>
              <Button onClick={() => openSettings("hosts")}>{t("firstRun.hostSettings")}</Button>
              {bridge.shell && <Button onClick={() => showFolderResult(bridge.shell?.openLogs())}>{t("firstRun.openLogs")}</Button>}
            </div>
          </div>
        )}
        {choice === "local" && local && (stage === "connecting" || stage === "unreachable") && (
          <div className="flex flex-wrap items-center gap-1.5 text-meta text-muted">
            {t(stage === "connecting" ? "start.host.connecting" : "start.host.problem", { host: label })}
            {stage === "unreachable" && <Button onClick={() => void api.reconnectHost()}>{t("start.host.reconnect")}</Button>}
            <Button onClick={() => openSettings("hosts")}>{t("firstRun.hostSettings")}</Button>
          </div>
        )}
        {choice === "local" && !local && hasLocalHost(hosts) && (
          <Button onClick={() => void setViewScope({ kind: "host", id: "local" })}>{t("start.profile.continue")}</Button>
        )}
        {choice === "local" && !local && !hasLocalHost(hosts) && stage !== "connected" && stage !== "noHost" && (
          <div className="flex flex-wrap items-center gap-1.5 text-meta text-muted">
            {t(stage === "connecting" ? "start.host.connecting" : "start.host.problem", { host: label })}
            {(stage === "unreachable" || stage === "unauthorized") && <Button onClick={() => void api.reconnectHost()}>{t("start.host.reconnect")}</Button>}
          </div>
        )}
        {choice === "ssh" && <AddHostForm onDone={added} />}
        {choice === "token" && <TokenImportForm onDone={added} />}
      </div>
    </Step>
  );
}

function ProfileStep({ state, profiles, hostId, picked, onPick, onConfirm, onChange }: { state: "done" | "open" | "todo"; profiles: ProfileStage; hostId: string; picked: string | null; onPick(name: string): void; onConfirm(): void; onChange(): void }) {
  const { t } = useI18n();
  const modelName = useModelName();
  const openSettings = useApp((s) => s.openSettings);
  const [kind, setKind] = useState<NewProfileStart>("chatgpt");
  const chosen = chosenProfile(profiles, picked);
  // cutex runtime-setup-v1: 「你想用什么」 with what each way still needs (./SetupChoices); older hosts: the three tiles.
  const setupOn = useApp((s) => s.features.has(RUNTIME_SETUP_FEATURE));
  if (state !== "open") {
    return <Step n={2} state={state} title={state === "done" && chosen ? t("start.profile.done", { name: chosen.name }) : t("start.profile.title")} onChange={onChange} />;
  }
  const some = profiles.kind === "some";
  return (
    <Step n={2} state="open" title={t(some && profiles.ready.length ? "start.profile.pickTitle" : profiles.kind === "none" && setupOn ? "start.setup.title" : "start.profile.title")}>
      <DesktopInstallPanel />
      {profiles.kind === "unknown" && <p className="mt-1 text-meta text-subtle">{t("start.profile.loading")}</p>}
      {profiles.kind === "none" && setupOn && <SetupChoices hostId={hostId} />}
      {profiles.kind === "none" && !setupOn && (
        <>
          <p className="mt-1 text-meta text-muted">{t("start.profile.lead")}</p>
          <ChoiceGroup label={t("start.profile.title")} className="mt-2 grid grid-cols-3 gap-1.5">
            {(["chatgpt", "claude", "apiKey"] as const).map((k) => (
              <ChoiceCard key={k} checked={kind === k} data-start-profile-kind={k} onClick={() => setKind(k)} label={t(`start.profile.${k}`)} hint={t(`start.profile.${k}.hint`)} />
            ))}
          </ChoiceGroup>
          {/* Claude: whether its CLI and sign-in are there (read only once Claude is picked). */}
          {kind === "claude" && <OnboardingClaudeRuntime />}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {/* The pick opens the 添加 form on it (lib/newProfileModel choiceForStart). */}
            <Button primary onClick={() => openSettings("profiles", { create: true, createKind: kind, simple: true })}>{t("start.profile.continue")}</Button>
            <span className="text-meta text-subtle">{t("start.profile.waiting")}</span>
          </div>
        </>
      )}
      {some && (
        <>
          {profiles.ready.length > 0 && <p className="mt-1 text-meta text-muted">{t("start.profile.have")}</p>}
          <ChoiceGroup label={t("start.profile.pickTitle")} className="mt-1.5 grid grid-cols-2 gap-1.5">
            {profiles.ready.map((p) => (
              <ChoiceCard key={p.id} checked={chosen?.name === p.name} data-start-profile={p.name} onClick={() => onPick(p.name)} label={p.name} hint={<span className="text-ok-text">{t("start.profile.ready")}</span>}>
                {p.model && <span className="block truncate" data-tip={rawIdTitle(p.model, modelName(p.model, null, p.id) || p.model)}>{modelName(p.model, null, p.id) || p.model}</span>}
              </ChoiceCard>
            ))}
          </ChoiceGroup>
          {profiles.unready.map(({ profile, needs }) => (
            <div key={profile.id} className="mt-1.5 flex flex-wrap items-center gap-2 text-meta text-muted" data-start-profile-needs={needs}>
              {t(needs === "login" ? "start.profile.needsLogin" : "start.profile.needsKey", { name: profile.name })}
              <Button onClick={() => openSettings("profiles", { profile: profile.name, anchor: "account" })}>{t(needs === "login" ? "start.profile.login" : "start.profile.addKey")}</Button>
            </div>
          ))}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {chosen && <Button primary onClick={onConfirm}>{t("start.profile.use", { name: chosen.name })}</Button>}
            <button type="button" onClick={() => openSettings("profiles", { create: true, simple: true })} className="text-meta text-accent hover:underline">{t("start.profile.another")}</button>
          </div>
        </>
      )}
    </Step>
  );
}

interface FirstMessageProps {
  profiles: ProfileStage;
  picked: string | null;
  hostId: string;
}

interface CreateAttempt {
  name: string;
  requestId: string;
  renamed: boolean;
}

function MessageStep({ profiles, picked, hostId, paused }: FirstMessageProps & { paused: boolean }) {
  const profile = chosenProfile(profiles, picked);
  const sidebar = useApp((s) => sidebarOf(s, hostId));
  const [attempt, setAttempt] = useState<CreateAttempt | null>(null);
  const { t } = useI18n();
  const features = useApp((s) => featuresOf(s, hostId));
  const openAgent = useApp((s) => s.openAgent);
  const openPage = useApp((s) => s.openPage);
  const openSettings = useApp((s) => s.openSettings);
  const scratchOk = features.has(SCRATCH_FEATURE);
  const unresolved = useUnresolvedCreate(unresolvedFor(hostId, ""));
  const [folder, setFolder] = useState(unresolved?.draft?.folder ?? "");
  const [text, setText] = useState(() => unresolved?.draft?.message ?? "");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [failure, setError] = useState<{ problem: ModelProblem | null; issue: FirstAgentIssue; line?: MessageKey; folder: string } | null>(null);
  const error = unresolved ? { problem: null, issue: unresolved, line: undefined } : failure;
  const [messageId] = useState(() => crypto.randomUUID());
  const progress = useRef(NO_PROGRESS);
  const profileName = profile?.name ?? null;
  const profileId = profile?.id ?? null;
  // Owner 2026-12-09 (a new user's 「effective selected model missing」): a Profile without a model gets the choice here,
  // for this agent only; a refusal about the model (profile_model_unset / unsupported_profile) asks for it too.
  const original = unresolved?.draft;
  const form = original?.form;
  const defaultModel = profile ? startModelOf(profile) : null;
  const [model, setModel] = useState(() => form?.profileId === profileId ? form?.model ?? "" : "");
  const needModel = !!profile && (!defaultModel || error?.problem != null || !!form?.model || !!model);
  const models = useProfileModels(hostId, profile, needModel);
  // Keep edits made while the initial request is still pending.
  const previousProfile = useRef(profileId);
  useEffect(() => {
    if (previousProfile.current !== profileId) {
      previousProfile.current = profileId;
      setModel(form?.profileId === profileId ? form?.model ?? "" : "");
    }
  }, [profileId, form]);
  useEffect(() => {
    if (!unresolved?.expiresAt || !unresolved.resume || unresolved.busy) return;
    const timer = setTimeout(() => expireRecovery(hostId, unresolved), Math.max(0, unresolved.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [hostId, unresolved]);
  useEffect(() => {
    if (models?.length && !model) setModel(models[0]!);
  }, [models, model]);
  const chosenModel = needModel ? model.trim() : "";
  const identity = wizardIdentity(hostId, "message", profileName, folder, chosenModel);
  const retained = useRetainedCreate(s => s[identity]);
  // Keep this draft and its operation IDs mounted through a temporary loss of connection.
  if (paused) return <Step n={3} state="todo" title={t("start.message.title")} />;
  const name = unresolved?.draft?.name ?? retained?.name ?? attempt?.name ?? firstAgentName(profiles, sidebar);
  const check = canSend(text, folder, scratchOk);
  const modelMissing = needModel && !model.trim();
  const changed = !!(unresolved?.unknown && !unresolved.saved && original && form &&
    (original.folder.trim() !== folder.trim() || form.model !== chosenModel || form.defaultModel !== defaultModel ||
      form.profileId !== profileId || form.profileName !== profileName || original.message.trim() !== text.trim()));
  // Scratch-capable human creation documents requestId replay. Only this exact
  // copy of the submitted form can map Send to that retained callback.
  const supported = features.has("human-create-agent");
  const idempotent = scratchOk && supported;
  const resend = !changed && idempotent && unresolved?.unknown && !unresolved.saved && !unresolved.busy &&
    unresolved.expiresAt && Date.now() < unresolved.expiresAt ? unresolved.resume : undefined;
  const blocked = !!progress.current.agent || !!unresolved;
  const unchanged = failure?.folder === folder && (failure.issue.name || failure.issue.d.retryable === false) && !failure.problem;
  const unsafeRetry = retained && (!supported || !canRetryRetained(retained));
  const reason = blocked ? (resend ? null : t(progress.current.agent ? "firstAgent.ready" : unresolved?.saved ? "firstAgent.saved" : "firstAgent.pending"))
    : unsafeRetry ? t("firstAgent.noReplay")
    : unchanged ? t(failure.line ?? "firstAgent.check")
    : check === "text" ? t("start.message.needsText")
    : check === "folder" ? t("start.message.needsFolder")
    : modelMissing ? t("start.message.needsModel", { name: profileName ?? "" })
    : !supported ? t("firstChat.upgrade") : null;
  const send = async () => {
    if (reason || busy || pending.current || progress.current.agent) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      // Never enter creation/name selection again while there is an unresolved operation.
      if (unresolved) return await resend?.();
      const host = apiFor(hostId);
      const snapshot = { profileId, profileName, model: chosenModel, defaultModel, requestId: undefined as string | undefined };
      const wizard: Wizard = { folder, form: snapshot, identity, requestId: retained?.requestId,
        canReplay: () => supported && featuresOf(useApp.getState(), hostId).has("human-create-agent") };
      const plan = { name, wizard, start: true, director: false, message: text, extra: [] };
      await firstAgent(hostId,
        {
          create: async (start) => {
            const cwd = folder.trim() || undefined;
            const profile = profileName ?? undefined;
            // Pin the name as well as the ID: a new sidebar snapshot must not change the replay.
            let current: CreateAttempt = retained ? { name, requestId: retained.requestId, renamed: true }
              : attempt ?? { name, requestId: crypto.randomUUID(), renamed: false };
            for (;;) {
              setAttempt(current);
              plan.name = current.name;
              const request = { requestId: current.requestId, name: current.name, cwd, profile, start, ...(chosenModel ? { launch: { model: chosenModel } } : {}) };
              snapshot.requestId = idempotent ? request.requestId : undefined;
              wizard.requestId = request.requestId;
              plan.wizard.replay = async () => {
                const id = (await host.createAgent(request)).cutexSessionId;
                if (!id?.trim()) throw new Error("request_outcome_unknown");
                return id;
              };
              try {
                return await plan.wizard.replay();
              } catch (e) {
                const code = rawErrorCode(e);
                if (!current.renamed && mayRenameFirstAgent(code) && firstAgentIssue(e).name) {
                  const next = firstAgentName(profiles, sidebarOf(useApp.getState(), hostId), [current.name]);
                  current = { name: next, requestId: crypto.randomUUID(), renamed: true };
                  continue;
                }
                throw e;
              }
            }
          },
          refresh: async () => {
            await useApp.getState().refreshHostSidebar(hostId);
          },
          assignDirector: async () => {},
          start: async (id) => {
            await useApp.getState().sessionAction(id, "cutex/runtime/online", { openVisibleTerminal: false }, hostId);
          },
          submit: async (id, message, extra) => {
            await host.submit(id, message, "auto", false, { clientUserMessageId: messageId, extra });
          },
        },
        plan, progress.current, p => { progress.current = p; },
        openAgent, sessionId => noteFirstAgent({ hostId, sessionId }),
      );
    } catch (e) {
      const issue = firstAgentIssue(e);
      if (!issue.retry && !issue.unknown && !issue.saved) setAttempt(previous => previous && { ...previous, requestId: crypto.randomUUID() });
      const problem = issue.unknown || issue.saved ? null : modelProblem(e);
      const line = issue.saved || issue.unknown ? undefined : isNameConflict(issue.d.code) ? "start.message.error.nameTaken"
        : issue.d.code === "cwd_not_found" ? "start.message.error.folder" : undefined;
      setError(unresolvedFor(hostId, "")(useUnresolvedCreate.getState()) ? null : { problem, issue, line, folder });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <Step n={3} state="open" title={t("start.message.title")}>
      {needModel && (
        <div className="mt-1.5 block text-meta text-subtle" data-start-model="">
          <span>{t("start.message.model")}</span>
          <div className="mt-0.5">
            {models === null ? (
              <span className="text-subtle">{t("start.message.model.loading")}</span>
            ) : models.length ? (
              <Select value={model || models[0]!} width="w-64" label={t("start.message.model")} options={models.map((m) => ({ value: m, label: m }))} onChange={setModel} />
            ) : (
              <TextInput value={model} onChange={setModel} width="w-64" mono placeholder={t("start.message.model.placeholder")} label={t("start.message.model")} />
            )}
          </div>
          <span className="text-meta text-warn-text">{t(models !== null && !models.length ? "start.message.model.typeHint" : "start.message.model.needed", { name: profileName ?? "" })}</span>
          <span className="block text-meta">
            {t("start.message.model.onlyThis")}{" "}
            <button type="button" onClick={() => openSettings("profiles", { profile: profileName ?? undefined, anchor: "models" })} className="text-accent hover:underline">{t("start.message.model.openProfile")}</button>
          </span>
        </div>
      )}
      <label className="mt-1.5 block text-meta text-subtle">
        {t("start.message.folder")}
        <div className="mt-0.5"><TextInput value={folder} onChange={setFolder} width="w-full" mono placeholder={scratchOk ? t("start.message.folder.scratchPlaceholder") : "D:\\code\\my-app"} label={t("start.message.folder")} /></div>
        <span className="text-meta">{t(scratchOk ? "start.message.folder.scratch" : "start.message.folder.required")}</span>
      </label>
      <label className="mt-1.5 block text-meta text-subtle">
        {t("start.message.text")}
        <div className="mt-0.5"><TextArea value={text} onChange={setText} width="w-full" rows={2} label={t("start.message.text")} /></div>
      </label>
      <p className="mt-1 text-meta text-muted">{t("start.message.note", { name })}</p>
      {retained && !unsafeRetry && !error && <p role="status" className="mt-1 text-meta text-subtle">{t("firstAgent.abandoned")}</p>}
      {error && (
        <div role="alert" className="mt-1 text-meta" data-start-error={error.problem ?? "other"}>
          {error.problem ? <>
            <p className="text-danger">{t(error.problem === "unset" ? "start.message.error.modelUnset" : "start.message.error.modelUnavailable", { name: profileName ?? "" })}</p>
            {error.issue.d.code && <p className="font-mono text-subtle">{t("start.message.error.code", { code: error.issue.d.code })}</p>}
          </> : <FirstAgentNotice issue={error.issue} host={hostId} busy={busy || unresolved?.busy}
            heading={changed ? "firstAgent.createUnknownChanged" : error.line} sendLabel={resend && t("start.message.send")}
            abandon={unresolved?.abandon && (() => { setAttempt(null); setError(null); unresolved.abandon?.(); })}
            resume={!supported || changed || resend ? undefined : unresolved?.resume} useName={value => {
              setAttempt({ name: value, requestId: crypto.randomUUID(), renamed: true });
              setError(null);
            }} />}
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {/* Greyed with its reason on hover / focus (owner 2026-12-09), still focusable: aria-disabled, not disabled. */}
        <button type="button" data-start-send="" aria-disabled={!!reason || busy || undefined} data-tip={reason ?? undefined} onClick={() => void send()} className={`${btn({ variant: "primary" })} ${reason || busy ? "cursor-not-allowed" : ""}`}>
          {t(busy ? "start.message.sending" : error?.issue.retry ? "firstAgent.retry" : retained && !unsafeRetry && !error ? "firstAgent.recover" : "start.message.send")}
        </button>
        <button type="button" disabled={busy || blocked} onClick={(e) => leaveSettings(
          () => openPage("agent-config.newAgent", { host: hostId, ...(profileId ? { profile: profileId } : {}) }), e.currentTarget,
        )} className="text-meta text-accent hover:underline">{t("start.message.more")}</button>
      </div>
      {reason && <p className="mt-1 text-meta text-subtle" data-start-send-reason="">{reason}</p>}
    </Step>
  );
}

/** Help goes straight to the message, retaining the recovery notice even after an agent appeared. */
function BeginStep({ state, ...message }: FirstMessageProps & { state: "done" | "open" | "todo" }) {
  const { t } = useI18n();
  const pending = useUnresolvedCreate(unresolvedFor(message.hostId, ""));
  const supported = useApp(s => featuresOf(s, message.hostId).has("human-create-agent"));
  if (state === "done" && pending) return (
    <Step n={3} state="open" title={t("start.message.title")}>
      <FirstAgentNotice host={message.hostId} issue={pending} draft={pending.draft?.message} busy={pending.busy} resume={supported ? pending.resume : undefined} abandon={pending.abandon} />
    </Step>
  );
  if (state === "done") return <Step n={3} state="done" title={t("start.begin.done")} />;
  return <MessageStep {...message} paused={state === "todo"} />;
}

/** Step 4: a project with a Director (done from the host's projects). */
function TeamStep({ state, team }: { state: "done" | "open" | "todo"; team: string | null }) {
  const { t } = useI18n();
  const openPage = useApp((s) => s.openPage);
  if (state === "done") return <Step n={4} state="done" title={t("start.team.done", { name: team ?? "" })} />;
  return (
    <Step n={4} state={state} title={t("start.team.title")} detail={state === "todo" ? t("start.team.hint") : undefined}>
      <p className="mt-1 text-meta text-muted">{t("start.team.hint")}</p>
      <div className="mt-2"><Button primary onClick={() => openPage("projects.page", { project: NEW_PROJECT, from: "start" })}>{t("start.team.action")}</Button></div>
    </Step>
  );
}

/**
 * Step 5, optional (owner 2026-11-26: 自定义桌面 is part of the guide, not a Settings page): the look choices, folded
 * until asked for; open at any time, not only after the first message.
 */
function CustomizeStep({ open, onToggle }: { open: boolean; onToggle(): void }) {
  const { t } = useI18n();
  return (
    <li data-start-step={5} data-state={open ? "open" : "todo"} className="flex gap-2.5 border-t border-border py-2.5">
      <Dot state={open ? "open" : "todo"} n={5} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className={open ? "font-semibold text-foreground" : "text-muted"}>{t("start.customize.title")}</span>
          <span className="text-meta text-subtle">{t("start.customize.optional")}</span>
          <button type="button" data-start-customize-toggle="" aria-expanded={open} onClick={onToggle} className="ml-auto text-meta text-accent hover:underline">
            {t(open ? "start.customize.fold" : "start.customize.unfold")}
          </button>
        </div>
        <div className="text-meta text-subtle">{t("start.customize.hint")}</div>
        {open && (
          <div className="mt-2.5">
            <Suspense fallback={null}><CustomizePanel /></Suspense>
          </div>
        )}
      </div>
    </li>
  );
}

/**
 * `onClose`: shown as a page (帮助 → 开始使用, the sidebar bubble), with a way out; the empty main area's card has none.
 * `customize`: open with step 5 unfolded (帮助 → 自定义桌面). `embedded`: the empty main area on a first run.
 */
export function StartCard({ onClose, customize = false, embedded = false }: { onClose?: () => void; customize?: boolean; embedded?: boolean }) {
  const { t } = useI18n();
  const daemon = useApp((s) => s.daemon);
  const hosts = useApp((s) => s.hosts);
  const agentCount = useApp((s) => (s.sidebar?.active.length ?? 0) + (s.sidebar?.retired?.length ?? 0));
  const projects = useApp((s) => s.sidebar?.projects?.projects ?? null);
  const hostId = hosts?.active ?? "local";
  const { agent, replied } = useStartState();
  const first = useApp((s) => !embedded && replied && agent?.hostId === hostId
    ? s.sidebar?.active.find((row) => row.cutexSessionId === agent.sessionId) : null);
  const label = hosts?.hosts.find((h) => h.id === hostId)?.label ?? hostId;
  const stage = hostStage(daemon, hasNoHost(hosts));
  // Shown in the empty main area of a host without agents: this device may get the sidebar bubble later (people who
  // already had agents never see this card, so they are not prompted; owner 2026-12-09).
  // Only on a connected host whose list has been read (a refused token or a host still loading says nothing).
  const listed = useApp((s) => !!s.sidebar);
  useEffect(() => {
    if (embedded && listed && stage === "connected" && agentCount === 0) noteFreshStart();
  }, [embedded, listed, stage, agentCount]);
  const [customizeOpen, setCustomizeOpen] = useState(customize);
  useEffect(() => {
    if (customize) setCustomizeOpen(true);
  }, [customize]);
  const [hostOpen, setHostOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  // A new focus host starts the later steps over.
  useEffect(() => {
    setPicked(null);
    setConfirmed(false);
    setProfileOpen(false);
  }, [hostId]);
  const connected = stage === "connected";
  const profilesProbe = useProfiles(hostId, connected);
  const settled = profileSettled(profilesProbe);
  const team = teamProjectOf(projects);
  const list = checklist({ connected, profileReady: profilesProbe.kind === "some" && profilesProbe.ready.length > 0, agents: agentCount, team });
  // With agents already there, the Profile counts as chosen (steps 3 and 4 are about agents and projects).
  const step: StartStep = hostOpen ? "host" : profileOpen ? "profile" : startStep(stage, profilesProbe, confirmed || settled || list.done.agent);
  const hostDone = connected && step !== "host";
  const beginState = list.done.agent ? "done" : step === "message" ? "open" : "todo";
  const teamState = list.done.team ? "done" : list.done.agent && step === "message" ? "open" : "todo";
  return (
    <div className="flex flex-1 items-start justify-center overflow-auto p-6" data-start-card="" data-start-at={step} data-start-count={list.count}>
      <div className="my-auto w-full min-w-0 max-w-[34rem] rounded-xl border border-border bg-surface px-5 py-4 text-ui">
        <div className="flex items-start gap-2">
          <h2 className="flex-1 text-title font-semibold text-foreground">
            {t("start.card.title")}
            <span className="ml-2 text-meta font-normal text-subtle tabular-nums" data-start-progress="">{t("start.card.progress", { n: list.count, total: list.total })}</span>
          </h2>
          {onClose && <button type="button" onClick={onClose} className="text-meta text-subtle hover:text-foreground">{t("start.card.close")}</button>}
        </div>
        <p className="mb-2 text-meta text-muted">{t("start.card.lead")}</p>
        <ol className="m-0 list-none p-0">
          <HostStep stage={stage} label={label} open={!hostDone} onChange={() => setHostOpen(true)} />
          <ProfileStep
            state={step === "profile" ? "open" : step === "message" ? "done" : "todo"}
            profiles={profilesProbe}
            hostId={hostId}
            picked={picked}
            onPick={setPicked}
            onConfirm={() => {
              setConfirmed(true);
              setProfileOpen(false);
            }}
            onChange={() => setProfileOpen(true)}
          />
          {step === "message" && <li className="pl-7"><DesktopInstallPanel /></li>}
          <BeginStep key={hostId} state={beginState} profiles={profilesProbe} picked={picked} hostId={hostId} />
          <TeamStep state={teamState} team={team} />
          <CustomizeStep open={customizeOpen} onToggle={() => setCustomizeOpen((v) => !v)} />
        </ol>
        {first && <TryNextCard hostId={hostId} sessionId={first.cutexSessionId} name={first.displayName} />}
        <ConceptsFold />
        {hostOpen && connected && (
          <div className="mt-1"><Button onClick={() => setHostOpen(false)}>{t("start.next.back")}</Button></div>
        )}
      </div>
    </div>
  );
}

/**
 * The 开始使用 page (main.page): the card with a way back to what was open. `params.embedded`: the empty main area on a
 * first run (components/Conversation), without a close button.
 */
export function StartPage({ params }: { params: PageParams }) {
  const close = () => {
    const app = useApp.getState();
    const first = app.sidebar?.active[0];
    if (first) void app.openAgent(first.cutexSessionId, app.hosts?.active ?? "local");
  };
  return params.embedded ? <FirstChat /> : <StartCard onClose={close} customize={params.customize === "1"} />;
}

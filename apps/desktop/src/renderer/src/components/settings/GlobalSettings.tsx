// Settings pages over cutex global settings (`/v2/settings`) and the shared user-level AGENTS.md
// (`/v2/user-instructions`): 新建默认 (new agent + quick-start defaults with their auto
// titles), 指令 (AGENTS.md, 运行环境说明 = cutex agent-harness); plus the 协作 page's agent 间消息格式 (消息总线 lives in modules/agent-bus/BusSettings.tsx).
import { useEffect, useState } from "react";
import type { AgentHarnessPreview, AgentHarnessSectionId, GlobalSettings, ProfileItem, UserInstructions } from "../../../../shared/ipc";
import { useI18n, type MessageKey } from "../../i18n";
import { AGENT_HARNESS_FEATURE, PROMPT_CACHE_KEY_FEATURE, useGlobalSettings } from "../../lib/globalSettings";
import { useSettingsDraft } from "../../lib/settingsDrafts";
import { pickHarnessAgent } from "../../lib/harnessPreview";
import { settingsAnchorId } from "../../lib/settingsNav";
import { AUTO_TITLES_FEATURE, QUICK_CHAT_PROFILE_FEATURE } from "../../lib/profileCreate";
import { useThreadDefaults } from "../../lib/threadDefaults";
import { useApp } from "../../store";
import { FIELD_W } from "../../lib/fieldWidths";
import { Button, EmptyState, ErrorNote, LinkRow, Loading, Notice, Section, Select, SettingRow, TextField, Toggle, SettingsGroup } from "./Form";
import { ThreadDefaultRows } from "./ThreadDefaults";
import { QuotaContinueGlobalSection } from "./QuotaContinueDefaults";
import { useTargetApi, useTargetFeatures, useTargetHostId, useTargetSidebar, useTargetIsFocus } from "../../lib/targetHost";
import { useOrderedProfiles } from "../../lib/profileOrder";
import { useHostPlatform } from "../../lib/codeBlockActions";
import { WINDOWS_SANDBOX_FEATURE } from "../../../../shared/windowsSandbox";
import { WindowsSandboxSection } from "../WindowsSandboxNotice";
import { ACP_RUNTIME_INFO, isAcpRuntime } from "../../lib/acpRuntimes";
import { useOwnerWindow } from "../../lib/ownerContext";
import { SearchableSelect } from "../SearchablePicker";
import { useAgentPicker } from "../../lib/useAgentPicker";
import type { EntityRef, EntitySelectOption } from "../../lib/entityIcon";
import { safeActionCode } from "../../lib/actionFailure";
import { readIssue } from "../../lib/transientError";
import { withCode } from "../../lib/unknownCode";

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

type ProfileResult =
  | { status: "loading" | "unavailable" }
  | { status: "failed"; code: string | null }
  | { status: "empty" | "ready"; profiles: ProfileItem[] };

function useProfiles(hostId: string) {
  const api = useTargetApi();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ProfileResult>({ status: "loading" });
  useEffect(() => {
    let current = true;
    api.listProfiles().then(
      (reply) => {
        if (!current) return;
        const profiles = reply?.profiles;
        setResult(profiles ? { status: profiles.length ? "ready" : "empty", profiles } : { status: "unavailable" });
      },
      (error) => {
        // The host detail may contain private text. Keep only the validated code for this row and its tip.
        if (current) setResult({ status: "failed", code: safeActionCode(readIssue(error).code) });
      },
    );
    return () => { current = false; };
  }, [api, hostId, attempt]);
  const retry = () => {
    setResult({ status: "loading" });
    setAttempt((n) => n + 1);
  };
  const profiles = useOrderedProfiles("profiles" in result ? result.profiles : null, hostId);
  return { profiles, status: result.status, code: result.status === "failed" ? result.code : null, retry };
}

/**
 * Settings → 新建默认. 新建 agent (default profile, ask-or-not, permission
 * defaults) and 快速启动 (its own profile + permission defaults; no scratch-folder row: cutex does not report the path), auto titles. The default model is
 * per profile (edited on the profile page).
 */
export function DefaultsPage() {
  // Keep the saved values and their account choices on the same host, even during a focus switch.
  const targetHost = useTargetHostId();
  return <HostDefaults key={targetHost} targetHost={targetHost} />;
}

function HostDefaults({ targetHost }: { targetHost: string }) {
  const win = useOwnerWindow();
  const { t } = useI18n();
  const { settings, error, patch } = useGlobalSettings();
  const threads = useThreadDefaults();
  const { profiles, status, code, retry } = useProfiles(targetHost);
  const focus = useApp((s) => s.settingsFocus);
  const windowsHost = useHostPlatform(targetHost) === "windows";
  const windowsSandbox = useTargetFeatures().has(WINDOWS_SANDBOX_FEATURE);
  // openSettings("defaults", { anchor: "quickWork" }) scrolls to the 快速启动 section.
  useEffect(() => {
    if (!focus?.anchor || !settings) return;
    win.document.getElementById(settingsAnchorId(focus.anchor))?.scrollIntoView({ block: "start" });
    useApp.setState({ settingsFocus: null });
  }, [focus, settings]);
  if (error && !settings) return <ErrorNote>{error}</ErrorNote>;
  if (!settings)
    return (
      <Section>
        <Loading rows={4} />
      </Section>
    );
  const names = (profiles ?? []).map((p) => p.name);
  const current = settings.defaultProfile ?? "";
  const reason = status === "loading" ? t("common.loading")
    : status === "failed" ? (code ? withCode(t, t("agent-config.profiles.loadFailed"), code) : t("agent-config.profiles.loadFailed"))
    : status === "unavailable" ? t("agent-config.defaults.noProfileList")
    : status === "empty" ? t("agent-config.profiles.none") : null;
  const profileEntity = (name: string): EntityRef => ({ kind: "profile", ref: name, hostId: targetHost, profile: profiles?.find((p) => p.name === name) });
  // A saved account may also be absent from a successful response. Never imply another was selected.
  const options: EntitySelectOption[] = names.map((name) => ({ value: name, label: name, entity: profileEntity(name) }));
  // EntitySelect takes the selected option's title. The native select (no saved value) uses data-tip.
  if (!names.includes(current)) options.unshift({
    value: current, label: current || t("agent-config.profile.unset"), entity: current ? profileEntity(current) : null,
    disabled: true, title: reason ?? undefined,
  });
  return (
    <>
      {(error || threads.error) && <ErrorNote>{error ?? threads.error}</ErrorNote>}
      {!threads.supported && <Notice>{t("agent-config.threadDefaults.unsupported")}</Notice>}
      <Section id={settingsAnchorId("newAgent")} title={t("agent-config.defaults.newAgent")} hint={t("agent-config.defaults.newAgentHint")}>
        <SettingRow agents="newAgents" source="host" label={t("agent-config.defaults.profile")} hint={reason && <span role="status">{reason}</span>}>
          <Select value={current} options={options} disabled={status !== "ready"} data-tip={reason ?? undefined} onChange={(v) => {
            if (names.includes(v)) void patch({ defaultProfile: v });
          }} />
          {status !== "loading" && status !== "ready" && <Button size="sm" onClick={retry}>{t("settings.cardRetry")}</Button>}
        </SettingRow>
        <SettingRow agents="newAgents" source="host" label={t("agent-config.defaults.directLaunch")} hint={t("agent-config.defaults.directLaunchHint")}>
          <Toggle checked={settings.defaultProfileDirectLaunch} onChange={(v) => void patch({ defaultProfileDirectLaunch: v })} />
        </SettingRow>
        {threads.state && <ThreadDefaultRows kind="agent" current={threads.state.current.agent} builtin={threads.state.builtin.agent} onPatch={(f) => void threads.patch("agent", f)} />}
      </Section>
      {windowsHost && <WindowsSandboxSection supported={windowsSandbox} />}
      <QuickWorkSection profiles={names} quickChatDefaultProfile={settings.quickChatDefaultProfile ?? null} onProfile={(v) => void patch({ quickChatDefaultProfile: v })} threads={threads} />
      <PromptCacheKeySection />
      <QuotaContinueGlobalSection />
    </>
  );
}

function QuickWorkSection({ profiles, quickChatDefaultProfile, onProfile, threads }: { profiles: string[]; quickChatDefaultProfile: string | null; onProfile(v: string | null): void; threads: ReturnType<typeof useThreadDefaults> }) {
  const { t } = useI18n();
  const hasProfile = useTargetFeatures().has(QUICK_CHAT_PROFILE_FEATURE);
  const current = quickChatDefaultProfile ?? "";
  // "" = follow the 新建 agent default; a profile that no longer exists still shows (cutex reports it).
  const hostId = useTargetHostId();
  const options = [{ value: "", label: t("agent-config.quickChats.profileGlobal") }, ...[...new Set([...profiles, ...(current ? [current] : [])])].map((n) => ({ value: n, label: n, entity: { kind: "profile" as const, ref: n, hostId } }))];
  return (
    <Section id={settingsAnchorId("quickWork")} title={t("agent-config.quickChats")} hint={t("agent-config.quickChats.hint")}>
      <SettingRow agents="newAgents" source="host" label={t("agent-config.quickChats.profile")} hint={hasProfile ? t("agent-config.quickChats.profileHintOn") : t("agent-config.quickChats.profileHint")}>
        <Select disabled={!hasProfile} options={hasProfile ? options : options.slice(0, 1)} value={hasProfile ? current : ""} onChange={(v) => onProfile(v || null)} />
      </SettingRow>
      {threads.state && <ThreadDefaultRows kind="quickChat" current={threads.state.current.quickChat} builtin={threads.state.builtin.quickChat} onPatch={(f) => void threads.patch("quickChat", f)} />}
      <ThreadTitleRows />
    </Section>
  );
}

/**
 * 自动标题: `autoThreadTitles` / `threadTitleModel` (cutex auto-thread-titles), rows of 快速启动. cutex names only quick
 * chats (cli_app/thread_titles.rs: an owned session without a name; Claude sessions skipped; agents keep their own
 * names), so it sits with the quick-chat defaults (owner 2026-11-24: it read as an agent setting). Unlike them it is
 * not limited to new creations: cutex re-reads the toggle and the model on every user message, so an existing unnamed
 * quick chat is named after its next one. Hence `chatsNow` (快速会话 · 立即生效, a chat glyph, no agent glyph); the
 * section turns mixed and each row shows its own marker instead of the header's 仅新建时.
 * `titles` stays an anchor (settings search, openSettings("defaults", { anchor: "titles" })).
 */
function ThreadTitleRows() {
  const { t } = useI18n();
  const supported = useTargetFeatures().has(AUTO_TITLES_FEATURE);
  const { settings, error, patch } = useGlobalSettings();
  if (!supported) return null;
  const enabled = settings?.autoThreadTitles ?? true;
  return (
    <div id={settingsAnchorId("titles")} data-settings-titles="" className="scroll-mt-4">
      {error && <ErrorNote>{error}</ErrorNote>}
      <SettingRow agents="chatsNow" source="host" label={t("agent-config.quickChats.titles.auto")} hint={t("agent-config.quickChats.titles.hint")}>
        <Toggle disabled={!settings} checked={enabled} onChange={(v) => void patch({ autoThreadTitles: v })} />
      </SettingRow>
      <SettingRow agents="chatsNow" source="host" label={t("agent-config.quickChats.titles.model")} info={t("agent-config.quickChats.titles.modelHint")}>
        <TextField mono maxLength={200} disabled={!settings || !enabled} placeholder={t("agent-config.quickChats.titles.modelAuto")} value={settings?.threadTitleModel ?? ""} onCommit={(v) => patch({ threadTitleModel: v.trim() || null })} />
      </SettingRow>
    </div>
  );
}

/** 新建默认 → 提示缓存 (cutex `prompt-cache-key`, design 034): opt-in; one stable Responses
 *  prompt cache key per host + workspace for native launches. Hidden without the capability, and
 *  while / where the host's settings do not carry the field (older cutex). */
export function PromptCacheKeySection() {
  const { t } = useI18n();
  const api = useTargetApi();
  const { settings, error, replace } = useGlobalSettings();
  // `{ promptCacheKey: { enabled } }` is the whole PATCH; an older cutex answers 400 "unsupported field": say so, the switch stays.
  const [failure, setFailure] = useState<string | null>(null);
  const toggle = async (enabled: boolean) => {
    setFailure(null);
    try {
      replace(await api.patchSettings({ promptCacheKey: { enabled } }));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setFailure(/unsupported field/i.test(msg) ? t("agent-config.promptCache.needNew") : msg);
    }
  };
  if (!useTargetFeatures().has(PROMPT_CACHE_KEY_FEATURE) || settings?.promptCacheKey === undefined) return null;
  const status = settings.promptCacheKeyStatus;
  const statusKey = status === "pending" ? "pending" : status === "active" ? "active" : status === "unsupported" ? "unsupported" : status === "probe_failed" ? "probeFailed" : null;
  return (
    <Section id={settingsAnchorId("promptCache")} title={t("agent-config.promptCache.title")} hint={t("agent-config.promptCache.hint")}>
      {(error || failure) && <ErrorNote>{failure ?? error}</ErrorNote>}
      <SettingRow agents="next" source="host" label={t("agent-config.promptCache.share")} hint={t("agent-config.promptCache.shareHint")}>
        <Toggle checked={settings.promptCacheKey.enabled} onChange={(v) => void toggle(v)} />
      </SettingRow>
      {statusKey && settings.promptCacheKey.enabled && (
        <p data-prompt-cache-status={status} className="px-1 pt-1 text-xs text-subtle">
          {t(`agent-config.promptCache.status.${statusKey}` as MessageKey)}
        </p>
      )}
    </Section>
  );
}

export function InstructionsPage() {
  const api = useTargetApi();
  const { t } = useI18n();
  const [doc, setDoc] = useState<UserInstructions | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const harness = useTargetFeatures().has(AGENT_HARNESS_FEATURE);
  useEffect(() => {
    api.userInstructions().then(
      (d) => {
        setDoc(d);
        setText(d.content);
      },
      (e: unknown) => setError(errorText(e)),
    );
  }, []);
  const save = async (): Promise<boolean> => {
    if (!doc) return false;
    setError(null);
    try {
      const next = await api.putUserInstructions(text, doc.revision);
      setDoc(next);
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };
  // Unsaved text, for a window-bar entry that would close a covering Settings (lib/settingsDrafts).
  useSettingsDraft({ dirty: !!doc && text !== doc.content, save, discard: () => doc && setText(doc.content) });
  return (
    <div className="contents" data-settings-draft="">
      <Section pin
        id={settingsAnchorId("user")}
        title={t("agent-config.instructions.user")}
        hint={doc ? t(harness ? "agent-config.instructions.userHintBoth" : "agent-config.instructions.userHint", { path: doc.path }) : undefined}
        actions={
          <>
            {saved && <span className="text-xs text-subtle">{t("settings.saved")}</span>}
            <SettingsGroup agents="next" source="codex"><Button primary disabled={!doc || text === doc.content} onClick={() => void save()}>
              {t("settings.save")}
            </Button></SettingsGroup>
          </>
        }
      >
        {doc?.overrideActive && <Notice>{t("agent-config.instructions.override", { path: doc.overridePath })}</Notice>}
        {error && <ErrorNote>{error}</ErrorNote>}
        <SettingsGroup agents="next" source="codex"><textarea
          aria-label={t("agent-config.instructions.user")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          className="my-2 h-80 w-full resize-y rounded-lg border border-border bg-background p-3 font-mono text-xs outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/30"
        /></SettingsGroup>
      </Section>
      {harness && <HarnessSection />}
    </div>
  );
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  return `${(n / 1024).toFixed(1)} KB`;
}

/**
 * 指令 → 运行环境说明 (cutex `agent-harness`): the `agentHarness.enabled` toggle (new runtimes only)
 * and a read-only preview of what cutex adds at launch for one agent (`GET /v2/sessions/{id}/harness`).
 */
function HarnessSection() {
  const api = useTargetApi();
  const { t } = useI18n();
  const { settings, error, patch } = useGlobalSettings();
  const agents = useTargetSidebar()?.active ?? [];
  // The selected agent is the focus host's (another host's settings start from its first agent).
  const isFocus = useTargetIsFocus();
  const focusSelected = useApp((s) => s.selectedId);
  const selectedId = isFocus ? focusSelected : null;
  const [picked, setPicked] = useState<string | null>(null);
  const agentId = pickHarnessAgent(
    picked,
    selectedId,
    agents.map((a) => a.cutexSessionId),
  );
  const agentName = agents.find((a) => a.cutexSessionId === agentId)?.displayName ?? null;
  const picker = useAgentPicker(useTargetHostId(), useTargetSidebar(), { context: "harness", current: selectedId });
  const enabled = settings?.agentHarness?.enabled ?? settings?.agentHarnessDefault?.enabled ?? true;
  const [preview, setPreview] = useState<AgentHarnessPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [part, setPart] = useState("all");
  useEffect(() => {
    if (!agentId) return;
    let live = true;
    setPreviewError(null);
    api.agentHarness(agentId).then(
      (p) => live && setPreview(p),
      (e: unknown) => {
        if (!live) return;
        setPreview(null);
        setPreviewError(errorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [agentId, enabled]);
  const shown = preview && preview.cutexSessionId === agentId ? preview : null;
  const sectionTitle = (id: string) => (HARNESS_SECTIONS.includes(id) ? t(`agent-config.harness.section.${id as AgentHarnessSectionId}`) : id);
  const current = shown?.sections.find((s) => s.id === part) ?? null;
  const body = current ? current.text : (shown?.text ?? "");
  return (
    <Section id={settingsAnchorId("harness")} title={t("agent-config.harness")} hint={t("agent-config.harness.hint")}>
      {error && <ErrorNote>{error}</ErrorNote>}
      <SettingRow agents="next" source="host" label={t("agent-config.harness.enabled")}>
        <Toggle disabled={!settings} checked={enabled} onChange={(v) => void patch({ agentHarness: { enabled: v } })} />
      </SettingRow>
      <SettingRow agents="none" source="local" navigation label={agentName ? t("agent-config.harness.previewFor", { name: agentName }) : t("agent-config.harness.preview")} hint={t("agent-config.harness.previewHint")}>
        {agents.length > 0 && (
          <SearchableSelect
            label={t("agent-config.harness.agent")}
            value={agentId ?? ""}
            options={picker.options}
            placeholder={picker.labels.search}
            emptyLabel={picker.labels.empty} hiddenNote={picker.labels.hiddenNote}
            triggerText={t("agent-config.harness.pickPlaceholder")}
            onChange={(v) => {
              picker.remember(v);
              setPicked(v || null);
            }}
          />
        )}
      </SettingRow>
      {agents.length === 0 && <EmptyState>{t("agent-config.harness.noAgents")}</EmptyState>}
      {agents.length > 0 && !agentId && <EmptyState>{t("agent-config.harness.pick")}</EmptyState>}
      {previewError && <ErrorNote>{previewError}</ErrorNote>}
      {agentId && !shown && !previewError && <Loading rows={3} />}
      {shown && (
        <div className="space-y-2 py-2">
          {!shown.enabled && <Notice tone="info">{t("agent-config.harness.off")}</Notice>}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-subtle">
            <span className="font-medium text-foreground">{isAcpRuntime(shown.runtime) ? ACP_RUNTIME_INFO[shown.runtime].label : shown.runtime === "claude" ? "Claude" : "Codex"}</span>
            <span>·</span>
            <span>{t(`agent-config.harness.placement.${shown.placement}`)}</span>
            <span>·</span>
            <span>{t("agent-config.harness.total", { bytes: formatBytes(shown.bytes) })}</span>
          </div>
          {shown.runtime === "codex" && <div className="text-xs text-subtle">{t("agent-config.harness.codexNote")}</div>}
          {/* Up to six long section names: a select (a segmented row scrolled sideways). */}
          <div className="flex">
            <SettingsGroup agents="none" source="local"><Select
              label={t("agent-config.harness.preview")}
              width={FIELD_W.model}
              value={current ? part : "all"}
              options={[{ value: "all", label: t("agent-config.harness.all") }, ...shown.sections.map((s) => ({ value: s.id, label: sectionTitle(s.id) }))]}
              onChange={setPart}
            /></SettingsGroup>
          </div>
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="font-medium">{current ? sectionTitle(current.id) : t("agent-config.harness.all")}</span>
            <span className="font-mono text-subtle">{formatBytes(current ? current.bytes : shown.bytes)}</span>
          </div>
          <pre className="max-h-96 overflow-auto rounded-lg border border-border bg-background p-3 font-mono text-xs whitespace-pre-wrap break-words">{body}</pre>
        </div>
      )}
    </Section>
  );
}

const HARNESS_SECTIONS: readonly string[] = ["cutex", "agentsMdUser", "agentsMdProject", "fileReferences", "memory"] satisfies AgentHarnessSectionId[];

/** 协作 → agent 间消息格式: prefix / suffix around forwarded agent messages, saved on Enter / blur.
 *  Gone with cutex `agent-harness` (r218 drops the templates); shown while the settings carry them. */
export function MessageTemplatesSection() {
  const { t } = useI18n();
  const { settings, error, patch } = useGlobalSettings();
  const harness = useTargetFeatures().has(AGENT_HARNESS_FEATURE);
  if (harness || (settings && !("agentMessagePrefixTemplate" in settings) && !("agentMessageSuffixTemplate" in settings))) return null;
  return (
    <Section id={settingsAnchorId("templates")} title={t("agent-config.instructions.templates")} hint={t("agent-config.instructions.templatesHint")}>
      {error && <ErrorNote>{error}</ErrorNote>}
      {!settings && !error && <Loading rows={2} />}
      {settings && (
        <>
          <SettingRow agents="next" source="host" label={t("agent-config.instructions.prefix")}>
            <TextField mono value={settings.agentMessagePrefixTemplate ?? ""} onCommit={(v) => patch({ agentMessagePrefixTemplate: v || null })} />
          </SettingRow>
          <SettingRow agents="next" source="host" label={t("agent-config.instructions.suffix")}>
            <TextField mono value={settings.agentMessageSuffixTemplate ?? ""} onCommit={(v) => patch({ agentMessageSuffixTemplate: v || null })} />
          </SettingRow>
        </>
      )}
    </Section>
  );
}

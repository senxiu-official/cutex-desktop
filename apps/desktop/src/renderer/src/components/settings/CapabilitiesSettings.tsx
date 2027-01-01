// Settings → Agent capabilities: MCP servers, skills, hooks — cute-codex global config on the
// shared CODEX_HOME via cutex `POST /v2/codex/requests` (DESIGN §7 gap 21). Changes reach agents
// on their next launch / resume (the page header says so: source tag "Codex 设置 · host").
// Writes are `config/batchWrite` edits built in lib/codexTools.ts (secrets are never written back).
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import type { ConfigEdit, HookMetadata, HooksListResponse, ListMcpServerStatusResponse, McpServerConnectionStatus, McpServerStatus, SkillMetadata, SkillsListResponse } from "@cutex-desktop/protocol/codex/v2";
import type { DaemonApi, FsFile } from "../../../../shared/ipc";
import { useI18n, type MessageKey } from "../../i18n";
import { settingsAnchorId } from "../../lib/settingsNav";
import { deferWithUndo } from "../../lib/undoToast";
import {
  groupHooks,
  hookEnabledEdit,
  hookHandlerText,
  hookNeedsReview,
  hookRevokeEdits,
  hookTrustEdits,
  HOOK_TRUST_TONE,
  mcpServerEdits,
  quoteKey,
  skillMdPath,
  stripFrontMatter,
  type HookGroup,
  type McpServerConfig,
} from "../../lib/codexTools";
import { HOST_FILE_READ_FEATURE } from "../../lib/workspace";
import { Markdown } from "../Markdown";
import { AddButton, RemoveButton, Button, EmptyState, ErrorNote, IconButton, LinkRow, ListRow, Loading, RefreshButton, Section, SettingRow, TextArea, TextInput, Toggle, SettingsGroup } from "./Form";
import { McpServerForm } from "./McpServerForm";
import { useTargetApi, useTargetFeatures } from "../../lib/targetHost";
import { useApp } from "../../store";
import { SKILLS_ARCHIVE_FEATURE, type SkillArchiveRecord, type SkillArchiveResult } from "../../../../shared/skillsArchive";
import { ArchivedSkills, ArchiveSkillButton } from "./SkillsArchive";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
import { FollowSharedLink, FollowSharedSection } from "./FollowShared";
import { InPlaceList } from "./InPlaceList";

/** An MCP server's runtime state word (its row; the list's filter matches it too). */
const mcpStatusWord = (t: ReturnType<typeof useI18n>["t"], runtime: string): string => t(`codex-config.mcp.status.${runtime}` as MessageKey);
import { SKILL_ORIGINS, pluginShortName, skillArchivable, skillOrigin, type SkillOrigin } from "../../lib/skillOrigin";

type McpConfig = Record<string, McpServerConfig>;

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** `config/batchWrite` on the shared CODEX_HOME config.toml. */
async function writeCodexConfig(api: DaemonApi, edits: ConfigEdit[]): Promise<void> {
  if (edits.length) await api.codexRequest("config/batchWrite", { edits });
}

function useCodex<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Settles when the read is done, so a RefreshButton shows that it waits. */
  const reload = useCallback((): Promise<void> => {
    setError(null);
    return load().then(setData, (e: unknown) => setError(errorText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => void reload(), [reload]);
  return { data, error, reload, setError };
}

const STATUS_COLOR: Record<McpServerConnectionStatus, string> = {
  notStarted: "text-subtle",
  starting: "text-muted",
  connected: "text-accent",
  authenticationRequired: "text-warn",
  failed: "text-danger",
  cancelled: "text-subtle",
  disabled: "text-subtle",
};


function BuiltinMcp() {
  const api = useTargetApi();
  const { t } = useI18n();
  const managed = useCodex(() => api.managedMcp());
  const [open, setOpen] = useState<string | null>(null);
  const servers = managed.data?.servers ?? [
    { name: "cutex", approvalMode: "approve", toolsSource: "daemon", tools: null },
    { name: "cutex_job", approvalMode: "auto", toolsSource: "external", tools: null, configured: false },
  ];
  return (
    <Section id={settingsAnchorId("builtin")} title={t("codex-config.mcp.builtin")} hint={t("codex-config.mcp.builtinHint")}>
      {servers.map((s) => (
        <SettingsGroup agents="none" source="host" readOnly key={s.name}><ListRow
          key={s.name}
          title={s.name}
          detail={<span className="block whitespace-normal">{s.name === "cutex" ? t("codex-config.mcp.builtin.cutex") : t("codex-config.mcp.builtin.job")}</span>}
          actions={
            s.tools ? (
              <button aria-expanded={open === s.name} onClick={() => setOpen(open === s.name ? null : s.name)} className="flex items-center gap-0.5 rounded text-xs text-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none">
                {t("settings.mcp.tools", { n: s.tools.length })}
                {open === s.name ? <Icon name="expand" /> : <Icon name="collapsed" />}
              </button>
            ) : (
              <span className="text-xs text-subtle">{s.configured === false ? t(s.name === "cutex_job" ? "codex-config.mcp.jobNotInstalled" : "codex-config.mcp.notConfigured") : "—"}</span>
            )
          }
          below={
            open === s.name && s.tools ? (
              <div className="mt-2 mb-1 space-y-1 rounded-lg bg-surface-2 p-2">
                {s.tools.map((tool) => (
                  <div key={tool.name} className="text-xs">
                    <span className="font-mono text-foreground">{tool.name}</span> <span className="text-subtle">{tool.description}</span>
                  </div>
                ))}
              </div>
            ) : undefined
          }
        /></SettingsGroup>
      ))}
    </Section>
  );
}

const toolNamesOf = (st: McpServerStatus | undefined): string[] => (st ? Object.entries(st.tools).map(([key, tool]) => tool?.name ?? key) : []);

export function McpPage() {
  useScrollToSettingsAnchor();
  const api = useTargetApi();
  const { t } = useI18n();
  const config = useCodex(async () => {
    const r = (await api.codexRequest("config/read", {})) as { config: { mcp_servers?: McpConfig } };
    return r.config.mcp_servers ?? {};
  });
  const status = useCodex(async () => (await api.codexRequest("mcpServerStatus/list", { detail: "toolsAndAuthOnly" })) as ListMcpServerStatusResponse);
  /** The form at the top of the card: "" = add, a name = edit, null = closed. */
  const [form, setForm] = useState<string | null>(null);
  const reloadAll = () => {
    config.reload();
    status.reload();
  };
  /** Whether the write went through (a failure shows in the card). */
  const write = async (edits: ConfigEdit[]): Promise<boolean> => {
    try {
      await writeCodexConfig(api, edits);
      reloadAll();
      return true;
    } catch (e) {
      config.setError(errorText(e));
      return false;
    }
  };
  /** Rows deleted in the UI whose write waits for the undo toast to go. */
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const unhide = (name: string) => setHidden((h) => { const n = new Set(h); n.delete(name); return n; });
  /**
   * Hides the row; the delete is written only when the 撤销 toast goes, and 撤销 just shows the row again. Never an
   * inverse write: config/read hands back env/headers values as <redacted>, so writing the read config back would
   * replace the secrets with the placeholder (owner 2026-12-05: undo, not click-twice).
   */
  const remove = (name: string) => {
    setHidden((h) => new Set(h).add(name));
    // A failed write shows the row again (with the card's error); a done one stays hidden until the reload drops it.
    deferWithUndo(t("undoToast.deleted", { name }), async () => {
      if (!(await write([{ keyPath: serverPath(name), value: null, mergeStrategy: "replace" }]))) unhide(name);
    }, () => unhide(name));
  };
  // Forget hidden names the config no longer has, so a server added again under the same name shows.
  useEffect(() => {
    if (config.data) setHidden((h) => (h.size && [...h].some((n) => !(n in config.data!)) ? new Set([...h].filter((n) => n in config.data!)) : h));
  }, [config.data]);
  const login = async (name: string) => {
    try {
      const r = (await api.codexRequest("mcpServer/oauth/login", { name })) as { authorizationUrl: string };
      window.open(r.authorizationUrl, "_blank");
    } catch (e) {
      config.setError(errorText(e));
    }
  };
  const statusOf = (name: string): McpServerStatus | undefined => status.data?.data.find((s) => s.name === name);
  const names = Object.keys(config.data ?? {}).filter((name) => !hidden.has(name)).sort();
  const serverPath = (name: string) => `mcp_servers.${quoteKey(name)}`;
  // Long lists batch 2 (owner 2026-12-19): five by name and 「全部（M）›」, which lists every server in place with the filter
  // (the name, the command or URL, the state word and the tools error) and pages.
  const serverText = (name: string) => {
    const cfg = config.data?.[name];
    const st = statusOf(name);
    const runtime = st?.runtimeStatus;
    // The tool listing's error the row shows under it, too (review baad8760d).
    return [name, cfg?.url, cfg ? [cfg.command, ...(cfg.args ?? [])].filter(Boolean).join(" ") : null, runtime ? mcpStatusWord(t, runtime) : null, st?.toolsError];
  };
  return (
    <>
      <FollowSharedSection />
      <Section
        id={settingsAnchorId("configured")}
        title={t("codex-config.mcp.configured")}
        hint={t("codex-config.mcp.hostHint")}
        actions={
          <>
            <RefreshButton onClick={() => api.codexRequest("config/mcpServer/reload").then(reloadAll, (e: unknown) => config.setError(errorText(e)))} />
            <SettingsGroup agents="next" source="codex"><AddButton disabled={form !== null} onClick={() => setForm("")}>
              {t("codex-config.mcp.add")}
            </AddButton></SettingsGroup>
          </>
        }
      >
        {form !== null && config.data && (
          <McpServerForm
            key={form}
            name={form || null}
            original={form ? (config.data[form] ?? null) : null}
            tools={form ? toolNamesOf(statusOf(form)) : []}
            taken={Object.keys(config.data)}
            source="codex"
            note={t("codex-config.mcp.restartNote")}
            onSave={(name, draft) => writeCodexConfig(api, mcpServerEdits(name, form ? (config.data![form] ?? null) : null, draft))}
            onDone={(saved) => {
              setForm(null);
              if (saved) reloadAll();
            }}
          />
        )}
        {config.error && <ErrorNote>{config.error}</ErrorNote>}
        {!config.data && !config.error && <Loading />}
        {config.data && names.length === 0 && form === null && <EmptyState>{t("codex-config.mcp.none")}</EmptyState>}
        {config.data && names.length > 0 && <InPlaceList id="codex.mcp" items={names} text={serverText} basis={t("list.basis.name")} none={t("codex-config.mcp.none")}
          placeholder={t("codex-config.mcp.filter")} summary={t("codex-config.mcp.summary", { n: names.length })} row={(name) => {
          const cfg = config.data![name]!;
          const st = statusOf(name);
          const tools = st ? Object.keys(st.tools).length : null;
          const runtime = st?.runtimeStatus ?? null;
          return (
            <SettingsGroup agents="next" source="codex" key={name}><ListRow
              key={name}
              title={<span className="font-mono">{name}</span>}
              detail={[cfg.url ?? [cfg.command, ...(cfg.args ?? [])].filter(Boolean).join(" "), tools !== null ? t("settings.mcp.tools", { n: tools }) : null].filter(Boolean).join(" · ")}
              actions={
                <>
                  {runtime && <span className={`text-xs ${STATUS_COLOR[runtime] ?? "text-muted"}`}>{mcpStatusWord(t, runtime)}</span>}
                  {st && (st.authStatus === "notLoggedIn" || runtime === "authenticationRequired") && <Button onClick={() => void login(name)}>{t("codex-config.mcp.login")}</Button>}
                  <IconButton label={t("codex-config.mcp.edit", { name })} disabled={form !== null} onClick={() => setForm(name)}>
                    <Icon name="edit" />
                  </IconButton>
                  <Toggle label={name} checked={cfg.enabled !== false} onChange={(v) => void write([{ keyPath: `${serverPath(name)}.enabled`, value: v, mergeStrategy: "replace" }])} />
                  <RemoveButton title={t("codex-config.mcp.remove", { name })} onRemove={() => remove(name)} />
                </>
              }
              below={st?.toolsError ? <p className="pb-1 text-xs break-words whitespace-pre-wrap text-danger">{st.toolsError}</p> : undefined}
            /></SettingsGroup>
          );
        }} />}
      </Section>
      {/* 项目层 and 本智能体层 (batch 2, 2026-12-26): where they are edited; the order they override in is behind the ⓘ. */}
      <Section id={settingsAnchorId("layers")} title={t("codex-config.mcp.layers")} info={t("codex-config.mcp.layersInfo")}>
        <LinkRow agents="next" source="host" label={t("codex-config.mcp.projectLayer")} hint={t("codex-config.mcp.projectLayerHint")} link={t("codex-config.mcp.projectLayerLink")} onClick={() => useApp.getState().openPage("projects.page", {})} />
        <SettingRow readOnly agents="next" source="host" label={t("codex-config.mcp.agentLayer")} hint={t("codex-config.mcp.agentLayerHint")} />
      </Section>
      <BuiltinMcp />
    </>
  );
}

const SKILL_MAX_BYTES = 256 * 1024;

/** SKILL.md through cutex `GET /v2/fs/file` (host path), read-only. */
function SkillContent({ path }: { path: string }) {
  const api = useTargetApi();
  const { t } = useI18n();
  const [file, setFile] = useState<FsFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.hostFile(skillMdPath(path), SKILL_MAX_BYTES).then(setFile, (e: unknown) => setError(errorText(e)));
  }, [path]);
  return (
    <div className="mb-2 max-h-[28rem] overflow-y-auto rounded-lg bg-surface-2 px-3 py-2">
      <p className="mb-1 truncate font-mono text-caption/[inherit] text-subtle" title={skillMdPath(path)}>
        {skillMdPath(path)}
      </p>
      {!file && !error && <p className="text-xs text-subtle">{t("codex-config.skills.loading")}</p>}
      {error && <ErrorNote>{error}</ErrorNote>}
      {file && file.encoding === "utf8" && <Markdown text={stripFrontMatter(file.content)} compact />}
      {file?.truncated && <p className="pt-1 text-xs text-subtle">{t("codex-config.skills.truncated")}</p>}
    </div>
  );
}

/**
 * `copyTo`: 运行时配置 → 技能 puts 「复制到…」 into each row (before 默认启用) where the host can list runtime skills.
 * `onRescanned`: 刷新 made Codex scan the skill folders again; the list behind 「复制到…」 is read again too.
 */
export function SkillsPage({ copyTo, onRescanned }: { copyTo?: (skill: SkillMetadata) => ReactNode; onRescanned?(): void } = {}) {
  const api = useTargetApi();
  const { t } = useI18n();
  const features = useTargetFeatures();
  const canRead = features.has(HOST_FILE_READ_FEATURE);
  const canArchive = features.has(SKILLS_ARCHIVE_FEATURE);
  const skills = useCodex(async () => (await api.codexRequest("skills/list", { forceReload: false })) as SkillsListResponse);
  const archives = useCodex(async () => (await api.skillArchives())?.archives ?? []);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const refusalText = (r: Extract<SkillArchiveResult, { ok: false }>) =>
    r.error.code === "skill_name_taken" ? t("codex-config.skills.error.nameTaken") : r.error.code === "skill_not_archivable" ? t("codex-config.skills.error.notArchivable") : r.error.message;
  /**
   * 刷新: scan the skill folders again, then read the list. A plain read answers from the app-server's cache, and the
   * config app-server watches no skill folder (Native registers them per thread), so a skill just added stayed hidden.
   */
  const refresh = async () => {
    try {
      await api.codexRequest("skills/list", { forceReload: true });
    } catch (e) {
      skills.setError(errorText(e));
      return;
    }
    onRescanned?.();
    await skills.reload();
  };
  /** Archive / restore, then re-scan (cutex stops the warm config app-server; forceReload covers an older one). */
  const runArchive = async (key: string, call: () => Promise<SkillArchiveResult>) => {
    setBusy(key);
    setArchiveError(null);
    try {
      const r = await call();
      if (!r.ok) setArchiveError(refusalText(r));
      await api.codexRequest("skills/list", { forceReload: true }).catch(() => undefined);
      skills.reload();
      archives.reload();
    } catch (e) {
      setArchiveError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const archiveSkill = (skill: SkillMetadata) => runArchive(skill.path, () => api.archiveSkill(skill.path));
  const restoreSkill = (record: SkillArchiveRecord) => runArchive(record.id, () => api.restoreSkill(record.id));
  const toggle = async (skill: SkillMetadata, enabled: boolean) => {
    try {
      await api.codexRequest("skills/config/write", { path: skill.path, enabled });
      skills.reload();
    } catch (e) {
      skills.setError(errorText(e));
    }
  };
  const all = skills.data?.data.flatMap((entry) => entry.skills) ?? [];
  const errors = skills.data?.data.flatMap((entry) => entry.errors) ?? [];
  const byOrigin = new Map<SkillOrigin, SkillMetadata[]>();
  for (const s of all) byOrigin.set(skillOrigin(s), [...(byOrigin.get(skillOrigin(s)) ?? []), s]);
  const origins = [...byOrigin.keys()].sort((a, b) => SKILL_ORIGINS.indexOf(a) - SKILL_ORIGINS.indexOf(b));
  return (
    <>
      <FollowSharedLink />
      {skills.error && <ErrorNote>{skills.error}</ErrorNote>}
      {archiveError && <ErrorNote>{archiveError}</ErrorNote>}
      {!skills.data && !skills.error && (
        <Section>
          <Loading rows={3} />
        </Section>
      )}
      {skills.data && all.length === 0 && (
        <Section actions={<RefreshButton onClick={refresh} />}>
          <EmptyState>{t("codex-config.skills.none")}</EmptyState>
        </Section>
      )}
      {origins.map((origin, i) => (
        <Section key={origin} title={t(`codex-config.skills.scope.${origin}` as MessageKey)} actions={i === 0 ? <RefreshButton onClick={refresh} /> : undefined}>
          {/* Every row: [plugin name] · 查看 · 归档 · [复制到…] · 默认启用, the same actions in the same places; one that does not
              apply to this skill stays, disabled, saying why (owner 2026-11-28). */}
          <InPlaceList id={`codex.skills.${origin}`} items={byOrigin.get(origin)!} basis={t("codex-config.skills.order")} none={t("codex-config.skills.none")}
            placeholder={t("codex-config.skills.filter")} summary={t("codex-config.skills.summary", { n: byOrigin.get(origin)!.length })}
            text={(s) => [s.interface?.displayName ?? s.name, s.name, s.pluginId, s.interface?.shortDescription ?? s.shortDescription ?? s.description]} row={(s) => (
            <div key={s.path}>
              <SettingRow agents="next" source="codex" label={s.interface?.displayName ?? s.name} hint={s.interface?.shortDescription ?? s.shortDescription ?? s.description}>
                {s.pluginId && <span data-skill-origin={s.pluginId} title={s.pluginId} className="max-w-32 truncate text-caption/[inherit] text-subtle">{pluginShortName(s.pluginId)}</span>}
                {canRead && (
                  <button aria-expanded={open === s.path} onClick={() => setOpen(open === s.path ? null : s.path)} className="flex items-center gap-0.5 rounded text-xs whitespace-nowrap text-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none">
                    {open === s.path ? t("codex-config.skills.hide") : t("codex-config.skills.view")}
                    {open === s.path ? <Icon name="expand" /> : <Icon name="collapsed" />}
                  </button>
                )}
                {canArchive && <ArchiveSkillButton name={s.interface?.displayName ?? s.name} blocked={skillArchivable(origin) ? undefined : t(`codex-config.skills.archiveBlocked.${origin}` as MessageKey)} disabled={busy !== null} onArchive={() => void archiveSkill(s)} />}
                {/* The shared Codex config's switch (skills/config/write → config.toml): Codex agents load the skill
                    from their next launch on; running ones keep what they started with. A default, not a live on/off. */}
                {copyTo?.(s)}
                <Toggle label={t("codex-config.skills.defaultOn", { name: s.interface?.displayName ?? s.name })} checked={s.enabled} onChange={(v) => void toggle(s, v)} />
              </SettingRow>
              {open === s.path && <SkillContent path={s.path} />}
            </div>
          )} />
        </Section>
      ))}
      {canArchive && <ArchivedSkills archives={archives.data ?? []} busy={busy} onRestore={(r) => void restoreSkill(r)} />}
      {errors.length > 0 && (
        <Section title={t("codex-config.codex.errors")}>
          {errors.map((e, i) => (
            <p key={i} className="py-1 font-mono text-xs break-words text-danger">
              {JSON.stringify(e)}
            </p>
          ))}
        </Section>
      )}
    </>
  );
}

function hookGroupLabel(g: HookGroup, t: ReturnType<typeof useI18n>["t"]): string {
  return g.kind === "plugin" ? t("codex-config.hooks.group.plugin", { name: g.pluginId ?? "?" }) : t(`codex-config.hooks.group.${g.kind}` as MessageKey);
}

function HookRow({ hook, busy, onWrite }: { hook: HookMetadata; busy: boolean; onWrite(edits: ConfigEdit[]): void }) {
  const { t } = useI18n();
  const title = `${t(`codex-config.hooks.event.${hook.eventName}` as MessageKey)}${hook.matcher ? ` · ${hook.matcher}` : ""}`;
  const handler = hookHandlerText(hook);
  return (
    <SettingsGroup agents="next" source="codex"><ListRow
      title={title}
      detail={
        <span className="font-mono" title={`${handler}\n${hook.sourcePath}`}>
          {hook.handlerType === "mcpTool" ? `MCP · ${handler}` : handler}
        </span>
      }
      actions={
        <>
          <span className={`text-xs ${HOOK_TRUST_TONE[hook.trustStatus]}`}>{t(`codex-config.hooks.trust.${hook.trustStatus}` as MessageKey)}</span>
          {!hook.isManaged && hookNeedsReview(hook) && (
            <Button disabled={busy} onClick={() => onWrite(hookTrustEdits([hook]))}>
              {t("codex-config.hooks.trust")}
            </Button>
          )}
          {!hook.isManaged && hook.trustStatus === "trusted" && (
            <Button disabled={busy} onClick={() => onWrite(hookRevokeEdits([hook]))}>
              {t("codex-config.hooks.revoke")}
            </Button>
          )}
          {/* An untrusted / modified hook does not run whatever its switch says: shown off until trusted. */}
          {!hook.isManaged && hookNeedsReview(hook) ? (
            <span title={t("codex-config.hooks.runsOnceTrusted")}>
              <Toggle label={title} disabled checked={false} onChange={() => {}} />
            </span>
          ) : (
            <Toggle label={title} disabled={busy || hook.isManaged} checked={hook.enabled} onChange={(v) => onWrite([hookEnabledEdit(hook.key, v)])} />
          )}
        </>
      }
    /></SettingsGroup>
  );
}

export function HooksPage() {
  const api = useTargetApi();
  const { t } = useI18n();
  const hooks = useCodex(async () => (await api.codexRequest("hooks/list", {})) as HooksListResponse);
  const [busy, setBusy] = useState(false);
  const groups = groupHooks(hooks.data?.data ?? []);
  const all = groups.flatMap((g) => g.hooks);
  const pending = all.filter((h) => !h.isManaged && hookNeedsReview(h));
  const warnings = hooks.data?.data.flatMap((e) => e.warnings) ?? [];
  const errors = hooks.data?.data.flatMap((e) => e.errors) ?? [];
  const write = async (edits: ConfigEdit[]) => {
    setBusy(true);
    try {
      await writeCodexConfig(api, edits);
      hooks.reload();
    } catch (e) {
      hooks.setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <FollowSharedLink />
      <Section
        title={t("codex-config.hooks")}
        hint={hooks.data && groups.every((g) => g.kind === "plugin") ? t("codex-config.hooks.viaPlugins") : undefined}
        actions={
          <>
            {pending.length > 0 && (
              <SettingsGroup agents="next" source="codex"><Button disabled={busy} onClick={() => void write(hookTrustEdits(pending))}>
                {t("codex-config.hooks.trustAll", { n: pending.length })}
              </Button></SettingsGroup>
            )}
            <RefreshButton onClick={hooks.reload} />
          </>
        }
      >
        {hooks.error && <ErrorNote>{hooks.error}</ErrorNote>}
        {!hooks.data && !hooks.error && <Loading />}
        {hooks.data && all.length === 0 && <EmptyState>{t("codex-config.hooks.none")}</EmptyState>}
        {groups.map((g) => (
          <div key={g.id}>
            <div className="-mx-4 flex h-7 items-center gap-2 border-b border-border bg-surface-2/50 px-4 text-xs font-medium text-muted">
              <span className="min-w-0 truncate">{hookGroupLabel(g, t)}</span>
              <span className="text-subtle">{g.hooks.length}</span>
            </div>
            <InPlaceList id={`codex.hooks.${g.id}`} items={g.hooks} basis={t("codex-config.hooks.order")} none={t("codex-config.hooks.none")}
              placeholder={t("codex-config.hooks.filter")} summary={t("codex-config.hooks.summary", { n: g.hooks.length })}
              text={(h) => [h.matcher, hookHandlerText(h), h.eventName, h.sourcePath]} row={(h) => <HookRow key={h.key} hook={h} busy={busy} onWrite={(edits) => void write(edits)} />} />
          </div>
        ))}
        {warnings.map((w, i) => (
          <p key={`w${i}`} className="py-1 text-xs break-words text-warn">
            {w}
          </p>
        ))}
        {errors.map((e, i) => (
          <p key={`e${i}`} className="py-1 font-mono text-xs break-words text-danger">
            {e.path}: {e.message}
          </p>
        ))}
      </Section>
    </>
  );
}

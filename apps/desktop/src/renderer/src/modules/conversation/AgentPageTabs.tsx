// The agent page's 规则 / 信息 / 管理 tabs (./AgentView; owner 2026-12-21 方向 A, 2026-12-22 方案 1 + 少边框). Each puts in
// one place what the agent already has elsewhere, through the same components and the same menu actions (no second copy
// of the logic):
// - 规则: 职责 (its text and 设置 / 编辑), 项目角色 (components/ProjectRoleRows), its Cutex auto-approval rules (components/CutexRulesChip's panel),
//   the Claude tool switches and 始终允许 rules (components/ClaudeRulesChip), MCP 服务器…, 额度用完后自动继续; the
//   permission mode and sandbox stay on the composer's chip (pointed to). 权限 was its own tab until 2026-12-22.
// - 信息: the 编辑信息 form in place (components/AgentInfoDialog `embedded`: 保存 / 还原): 名称 · 徽章 · 备注 · 头像.
// - 管理: 暂停 · 启动 (项目记忆, 开机自动上线, 主人启动锁) · 运行时 · 归档 with what each does (lib/menus
//   agentLifecycleEntries — the agent menu's own rows; the menu keeps them too).
// The rows are built only when what they show changes (useRows: the agent's row, its pauses, its runtime, the caches
// they read), never per streamed frame, and load nothing themselves: what they need from the host is loaded once per
// agent (preloadAgentRows; review of 10a167393 P2-2).
import { useEffect, useMemo, useRef, useState, type DependencyList, type ReactNode } from "react";
import type { SessionResource } from "@cutex-desktop/protocol";
import { CLAUDE_PERMISSION_RULES_FEATURE } from "../../../../shared/ipc";
import { useI18n } from "../../i18n";
import { ActionRows } from "../../components/ActionRows";
import { AgentInfoDialog } from "../../components/AgentInfoDialog";
import { AgentMarkdownScope } from "../../components/AgentMarkdownScope";
import { ClaudeAllowRules } from "../../components/ClaudeRulesChip";
import { CutexRulesPanel } from "../../components/CutexRulesChip";
import { OverviewSection } from "../../components/OverviewSection";
import { actionRows } from "../../lib/actionRows";
import { agentFeaturesOf } from "../../lib/agentFeatures";
import { runtimeOf } from "../../lib/agentList";
import { useAgentCutexRules } from "../../lib/agentCutexRules";
import type { MenuEntry } from "../../lib/contextMenu";
import { memberScopeMenuItem } from "../../lib/memberScopeMenu";
import { useMemberScope } from "../../lib/memberScopes";
import { agentInfoSetup, agentLifecycleEntries, agentSettingsParts, identityInfoSetup, preloadAgentRows, saveAgentInfo, type AgentInfoSetup } from "../../lib/menus";
import { AgentStartSwitches, hasStartSwitches } from "../../components/AgentStartSwitches";
import { agentInfoPatch, type AgentInfo } from "../../lib/avatar";
import { archiveWord } from "../../lib/archiveWords";
import { useAgentPauses } from "../../lib/agentPause";
import { quotaContinueApplies } from "../../lib/quotaContinue";
import { quotaGuardApplies, useQuotaGuard } from "../../lib/quotaGuard";
import { QuotaContinueSwitch } from "../../components/QuotaContinueSwitch";
import { QuotaGuardPanel } from "../../components/QuotaGuardPanel";
import { InfoTip } from "../../components/settings/Form";
import { useRepinCache } from "../../lib/claudeRepin";
import { projectRoleView } from "../../lib/projectRoleView";
import { ProjectRoleRows } from "../../components/ProjectRoleRows";
import { usePaAgentsVersion } from "../../lib/paNames";
import { runtimeStartView, START_DEADLINE_MS, useElapsed, useRuntimeStartSince } from "../../lib/runtimeStart";
import { featuresOf, sidebarOf, useApp, viewOf } from "../../store";
import { keepsRecoveryCopy } from "../../lib/deleteRecoveryCopy";

/** The agent's row (live or archived) on its host. */
function useSession(hostId: string, sessionId: string): SessionResource | null {
  return useApp((s) => {
    const bar = sidebarOf(s, hostId);
    return bar?.active.find((r) => r.cutexSessionId === sessionId) ?? bar?.retired?.find((r) => r.cutexSessionId === sessionId) ?? null;
  });
}

/** The agent's row as the store has it now (a save writes onto the newest copy). */
function sessionNow(hostId: string, sessionId: string): SessionResource | null {
  const bar = sidebarOf(useApp.getState(), hostId);
  return bar?.active.find((r) => r.cutexSessionId === sessionId) ?? bar?.retired?.find((r) => r.cutexSessionId === sessionId) ?? null;
}

/**
 * The menu rows read the store when built. They are built again only when something they show can change — the agent's
 * row, its queue pause, its runtime generation, the host's features / projects / deputies / runtime pins, the pause,
 * and runtime caches, the 个人助理 list, a start of ours (lib/runtimeStart) and that start's deadline (启动中 turns
 * 启动未确认 / 停止 then, as in the menu; review of 09f54be3f P3-1) — or after one of them ran; a streamed delta changes
 * none of these. The host reads the rows
 * need are made once per agent here, not by the rows.
 */
export function useRows<R>(hostId: string, sessionId: string, build: (session: SessionResource) => R, extra: DependencyList): { rows: R | null; session: SessionResource | null; bump(): void } {
  const session = useSession(hostId, sessionId);
  const asksPaused = useApp((s) => viewOf(s, hostId, sessionId)?.asksPaused ?? null);
  const generation = useApp((s) => viewOf(s, hostId, sessionId)?.runtimeGeneration ?? 0);
  const features = useApp((s) => featuresOf(s, hostId));
  const hostRow = useApp((s) => sidebarOf(s, hostId)?.hostRows[sessionId]);
  const projects = useApp((s) => sidebarOf(s, hostId)?.projects);
  const operators = useApp((s) => sidebarOf(s, hostId)?.projectOperators);
  const restarts = useApp((s) => sidebarOf(s, hostId)?.operatorRestartRequired);
  const pins = useApp((s) => sidebarOf(s, hostId)?.claudeRuntime);
  const pauses = useAgentPauses((s) => s.byKey);
  const repin = useRepinCache((s) => s.byKey);
  const pas = usePaAgentsVersion((s) => s.version);
  const startSince = useRuntimeStartSince(hostId, sessionId);
  // The start the runtime row shows (ours, or one cutex reports): due at its deadline, with nothing else changing.
  const startView = session?.runtime ? runtimeStartView(hostId, sessionId, session.runtime) : null;
  const startDue = useElapsed(startView?.since ?? null, START_DEADLINE_MS);
  const [tick, setTick] = useState(0);
  const deps: DependencyList = [session, asksPaused, generation, features, hostRow, projects, operators, restarts, pins, pauses, repin, pas, startSince, startDue, tick, ...extra];
  // eslint-disable-next-line react-hooks/exhaustive-deps -- built from the store; deps are what the rows read
  const rows = useMemo(() => (session ? build(session) : null), deps);
  const live = !!session;
  useEffect(() => {
    const now = sessionNow(hostId, sessionId);
    if (now) preloadAgentRows(now, hostId);
  }, [hostId, sessionId, live]);
  return { rows, session, bump: () => setTick((n) => n + 1) };
}

function Group({ title, tip, info, children, ...data }: { title: string; /** An ⓘ beside the title. */ tip?: string; info?: string | readonly string[]; children: ReactNode } & { [d: `data-${string}`]: string | undefined }) {
  const lines = typeof info === "string" ? [info] : info ?? [];
  return (
    <OverviewSection title={tip ? <span className="inline-flex items-center gap-1">{title}<InfoTip>{tip}</InfoTip></span> : title} flat {...data}>
      {lines.map((line) => <p key={line} className="px-0.5 pb-1 text-meta/[inherit] text-subtle" data-agent-page-group-info="">{line}</p>)}
      {children}
    </OverviewSection>
  );
}

const PAGE = "h-full overflow-y-auto px-3 py-3";
/**
 * The page's sections (owner 2026-12-22 「少边框」): no card per section — its title, a hairline between sections and
 * space tell them apart; what is really one group inside a section (a form, a rules panel) keeps its own look.
 */
export const FLAT_STACK = "flex flex-col divide-y divide-border [&>*]:py-4 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0";

/**
 * 规则 (owner 2026-12-22: 权限 joined it): what the agent is for and what it may do — 职责, 项目角色, 额度
 * (额度用完后自动继续), its Cutex auto-approval rules, the Claude tool switches and MCP 服务器…, 始终允许.
 */
export function AgentRulesTab({ hostId, sessionId }: { hostId: string; sessionId: string }) {
  const { t } = useI18n();
  const projectId = useApp((s) => sidebarOf(s, hostId)?.hostRows[sessionId]?.projectId ?? null);
  const { scope, editable } = useMemberScope(hostId, projectId, sessionId);
  const { rows, session, bump } = useRows(hostId, sessionId, (s) => {
    const parts = agentSettingsParts(s, t, hostId, { load: false });
    return {
      scopeRow: editable ? memberScopeMenuItem(hostId, sessionId, s.displayName || sessionId, t) : null,
      role: projectRoleView(s, hostId, t),
      tools: [...parts.claude, parts.mcp] as MenuEntry[],
    };
  }, [t, editable]);
  const cutex = useAgentCutexRules(hostId, sessionId);
  const claude = !!session && runtimeOf(session) === "claude";
  const claudeRules = useApp((s) => featuresOf(s, hostId).has(CLAUDE_PERMISSION_RULES_FEATURE)) && claude && agentFeaturesOf(session).map?.permissionRules === true;
  const scopeRow = rows?.scopeRow ?? null;
  const role = rows?.role ?? null;
  // An agent that cannot have it still sees the switch, with why; it is not a rule to set then.
  const quota = !!session && quotaContinueApplies(hostId, session);
  const tools = rows?.tools ?? [];
  const anyTools = actionRows(tools).length > 0;
  // 额度守卫 (cutex quota-guard): Claude agents of a host with it; hidden until cutex says the agent's account can use it.
  const guardApplies = useApp((s) => featuresOf(s, hostId)) && quotaGuardApplies(hostId, session);
  const guard = useQuotaGuard(hostId, sessionId, guardApplies && !!session && session.lifecycle !== "retired");
  const guardShown = !!guard?.accountId;
  const any = !!(scopeRow || role || quota || cutex || anyTools || claudeRules || guardShown);
  return (
    <AgentMarkdownScope paneId="agent-page" hostId={hostId} sessionId={sessionId}>
      <div className={PAGE} data-agent-page-tab-body="rules">
        <div className={FLAT_STACK}>
          {scopeRow && (
            <Group title={t("conversation.agentPage.scope")} data-agent-page-group="scope">
              <p className={`whitespace-pre-wrap px-0.5 pb-1 text-ui/[inherit] ${scope ? "" : "text-subtle"}`} data-agent-page-scope="">{scope ?? t("conversation.agentPage.scopeNone")}</p>
              <ActionRows entries={[scopeRow]} onDone={bump} testId="scope" />
            </Group>
          )}
          {role && (
            <Group title={t("conversation.agentPage.role")} tip={t("conversation.agentPage.roleInfo")} data-agent-page-group="role">
              <ProjectRoleRows key={`${hostId}:${sessionId}`} view={role} onDone={bump} />
            </Group>
          )}
          {/* Before the permission rules, which can be long (owner 2026-12-29: at the end nobody found it). */}
          {session && (
            <Group title={t("conversation.agentPage.quotaGroup")} data-agent-page-group="quota">
              <QuotaContinueSwitch key={`${hostId}:${sessionId}`} hostId={hostId} session={session} />
              {guard && guardShown && (
                <div className="pt-2" data-agent-page-group="quota-guard">
                  <h4 className="flex items-center gap-1 px-0.5 text-sm font-medium text-foreground">{t("quotaGuard.title")}<InfoTip>{t("quotaGuard.info")}</InfoTip></h4>
                  <QuotaGuardPanel hostId={hostId} sessionId={sessionId} view={guard} />
                </div>
              )}
            </Group>
          )}
          {cutex && (
            <Group title={t("conversation.agentPage.cutexRules")} info={t("conversation.agentPage.modeHint")} data-agent-page-group="cutex">
              <div className="py-0.5"><CutexRulesPanel key={`${hostId}:${sessionId}`} {...cutex} /></div>
            </Group>
          )}
          {anyTools && (
            <Group title={t("conversation.agentPage.tools")} data-agent-page-group="tools">
              <ActionRows entries={tools} onDone={bump} testId="tools" />
            </Group>
          )}
          {claudeRules && (
            <Group title={t("conversation.agentPage.allowRules")} data-agent-page-group="allow">
              <div className="py-0.5 text-xs"><ClaudeAllowRules key={`${hostId}:${sessionId}`} hostId={hostId} sessionId={sessionId} /></div>
            </Group>
          )}
          <p className="px-0.5 text-xs text-subtle" data-agent-page-model-hint="">{t(any ? "conversation.agentPage.modelHint" : "conversation.agentPage.noRules")}</p>
        </div>
      </div>
    </AgentMarkdownScope>
  );
}

/** What 归档 means for this agent now (review of 10a167393 P3-1): archived / permanently retired, else live; 删除 when offered. */
function archiveLines(session: SessionResource, hasDelete: boolean, kept: boolean, t: ReturnType<typeof useI18n>["t"]): string[] {
  const word = archiveWord(session);
  const first = word === "permanent" ? t("conversation.agentPage.retiredInfo") : word === "restorable" ? t("conversation.agentPage.archivedInfo") : session.lifecycle === "retired" || word === "archived" ? t("conversation.agentPage.archivedPlain") : t("conversation.agentPage.archiveInfo");
  return hasDelete ? [first, t(kept ? "conversation.agentPage.deleteInfoKept" : "conversation.agentPage.deleteInfo")] : [first];
}

/**
 * 管理 (owner 2026-12-22): how the agent runs, out of 信息 — 暂停 (暂停{{agent}}, 待审来信, 暂停接收委托), its start
 * switches (使用项目记忆, 开机自动上线, 主人启动锁; components/AgentStartSwitches), 运行时, and 归档 · 删除 last, with what
 * each does (lib/menus agentLifecycleEntries — the agent menu's own rows). The agent menu's 「编辑其他设置…」 opens it.
 */
export function AgentManageTab({ hostId, sessionId }: { hostId: string; sessionId: string }) {
  const { t } = useI18n();
  const { rows: life, session, bump } = useRows(hostId, sessionId, (s) => agentLifecycleEntries(s, t, hostId, { load: false }), [t]);
  const features = useApp((s) => featuresOf(s, hostId));
  if (!session || !life) return <div className="px-3 py-4 text-xs text-subtle">{t("conversation.agentView.noAgent")}</div>;
  const hasDelete = actionRows(life.archive).some((a) => a.label === t("menu.delete"));
  return (
    <div className={PAGE} data-agent-page-tab-body="manage">
      <div className={FLAT_STACK} data-agent-page-lifecycle="">
        {actionRows(life.pause).length > 0 && (
          <Group title={t("conversation.agentPage.pauseGroup")} data-agent-page-group="pause">
            <ActionRows entries={life.pause} explain onDone={bump} testId="pause" />
          </Group>
        )}
        {hasStartSwitches(session, hostId, features) && (
          <Group title={t("conversation.agentPage.startGroup")} data-agent-page-group="start">
            <AgentStartSwitches session={session} hostId={hostId} />
          </Group>
        )}
        {actionRows(life.runtime).length > 0 && (
          <Group title={t("conversation.agentPage.runtimeGroup")} info={t("conversation.agentPage.runtimeInfo")} data-agent-page-group="runtime">
            <ActionRows entries={life.runtime} explain onDone={bump} testId="runtime" />
          </Group>
        )}
        {actionRows(life.archive).length > 0 && (
          <Group title={t("conversation.agentPage.archiveGroup")} info={archiveLines(session, hasDelete, keepsRecoveryCopy(hostId, [session], features), t)} data-agent-page-group="archive">
            <ActionRows entries={life.archive} explain onDone={bump} testId="archive" />
          </Group>
        )}
      </div>
    </div>
  );
}

/**
 * 信息 (owner 2026-12-22): who the agent is — 名称 · 徽章 · 备注 · 头像 (the 编辑信息 form in place, without the start
 * switches: lib/menus identityInfoSetup; they are on 管理). The form (review of 10a167393 P2-1) never drops the owner's
 * edits on its own:
 * - 保存 writes onto the agent as it is at that moment (its newest row, the host fence taken then), the changes being what
 *   the owner changed since the form started; a refused or failed save says so and keeps the form as it is;
 * - while the form holds unsaved edits a new revision from elsewhere (a runtime start, another device) does not redraw it:
 *   a line says the agent changed, and 保存 writes only the owner's own changes; without edits it follows at once;
 * - leaving the tab keeps it (./AgentView keeps the tab mounted once shown), so the draft is there on coming back;
 * - while a save is in flight 保存 waits (no second write on the same revision), and what the owner goes on editing
 *   meanwhile stays in the form as a new unsaved edit over the saved agent (review of 09f54be3f P3-2).
 */
export function AgentInfoTab({ hostId, sessionId }: { hostId: string; sessionId: string }) {
  const { t } = useI18n();
  const session = useSession(hostId, sessionId);
  const revision = session?.revision ?? null;
  const [round, setRound] = useState(0);
  const [shownRev, setShownRev] = useState(revision);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const formKey = JSON.stringify([hostId, sessionId, round]);
  const keyNow = useRef(formKey);
  keyNow.current = formKey;
  // A mounted form may still display older values for fields another device changed during a save.
  const submitted = useRef<{ key: string; value: AgentInfo } | null>(null);
  // The form's last reported value (what 保存 would write now).
  const latest = useRef<string | null>(null);
  // The first value the form reports after it (re)starts is its clean state; a different one is an unsaved edit.
  const clean = useRef<{ key: string; json: string } | null>(null);
  useEffect(() => {
    if (!dirty && !saving && revision !== shownRev) { setShownRev(revision); setRound((n) => n + 1); }
  }, [dirty, saving, revision, shownRev]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the form starts from the row of the revision it shows
  const setup = useMemo<AgentInfoSetup | null>(() => { const now = sessionNow(hostId, sessionId); return now ? identityInfoSetup(agentInfoSetup(now, hostId)) : null; }, [hostId, sessionId, shownRev, round]);
  if (!session || !setup) return <div className="px-3 py-4 text-xs text-subtle">{t("conversation.agentView.noAgent")}</div>;
  const restart = () => { setDirty(false); setRound((n) => n + 1); };
  const onDraft = (value: AgentInfo) => {
    const json = JSON.stringify(value);
    latest.current = json;
    if (clean.current?.key !== formKey) { clean.current = { key: formKey, json }; return; }
    const is = json !== clean.current.json;
    if (is !== dirty) setDirty(is);
  };
  const save = async (after: AgentInfo) => {
    const now = sessionNow(hostId, sessionId);
    if (!now) return;
    // The newest row and a fence taken now; the changes measured from where the form started.
    const fresh = identityInfoSetup(agentInfoSetup(now, hostId));
    const sent = JSON.stringify(after);
    const key = formKey;
    const asked = latest.current;
    setSaving(true);
    setError(null);
    try {
      const previous = submitted.current;
      const done = previous?.key === key
        ? await saveAgentInfo(fresh, { ...fresh.before, ...agentInfoPatch(previous.value, after) })
        : await saveAgentInfo({ ...fresh, before: setup.before }, after);
      if (keyNow.current !== key) return;
      if (!done) { setError(t("conversation.agentPage.saveStale")); return; }
      setShownRev(sessionNow(hostId, sessionId)?.revision ?? revision);
      // Edited on while it saved: the form stays, its edits now measured from what was saved.
      if (latest.current !== asked) {
        submitted.current = { key, value: after };
        clean.current = { key, json: sent };
        setDirty(true);
        return;
      }
      restart();
    } catch (e) {
      if (keyNow.current === key) setError(t("conversation.agentPage.saveFailed", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setSaving(false);
    }
  };
  const resolve = (after: AgentInfo | null) => {
    if (!after) { setError(null); setShownRev(revision); restart(); return; }
    void save(after);
  };
  const changedElsewhere = dirty && revision !== shownRev;
  return (
    <div className={PAGE} data-agent-page-tab-body="info">
      <section className="flex min-h-0 flex-col" data-agent-page-info-form={dirty ? "dirty" : ""}>
        {changedElsewhere && <p className="mb-2 rounded-lg bg-surface-2 px-3 py-2 text-meta/[inherit] text-subtle" data-agent-page-info-elsewhere="">{t("conversation.agentPage.changedElsewhere")}</p>}
        {error && <p role="alert" className="mb-2 rounded-lg bg-danger/5 px-3 py-2 text-meta/[inherit] text-danger-text" data-agent-page-info-error="">{error}</p>}
        <AgentInfoDialog key={formKey} embedded name={setup.name} color={setup.color} seed={setup.seed} initial={setup.initial} options={setup.options} resolve={resolve} onDraft={onDraft} busy={saving} />
      </section>
    </div>
  );
}

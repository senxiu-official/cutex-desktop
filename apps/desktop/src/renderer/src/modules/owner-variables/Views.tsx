// 主人变量's entries (owner 2026-12-15). One list (./VariableList) seen from three places:
// - Settings › {{owner}}变量 (the Settings host): the whole host's switch, the projects turned on, every variable at the
//   whole host's level, 新建变量;
// - 项目 › 设置 › {{owner}}变量: the project's switch and the variables at the project's level;
// - the conversation's 变量 button (beside 备忘): what this agent reads now, a switch at its own level, and the reminders
//   sent to it. The reminders also sit in the timeline, after the turn that had started when they were set, until the
//   agent receives them (then cutex's own row shows them, components/SystemNoticeRows).
// The store is read when a view is shown (each time again). Offline or a refused read shows the raw code.
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { btn } from "../../components/Button";
import { ownerVariablesOn, resolveOwnerVariable, type OwnerVariableContext, type OwnerVariablesView } from "@cutex-desktop/cutex-client/ownerVariables";
import { GutterChipTrigger } from "../../components/gutter/GutterChipTrigger";
import { CountBadge } from "../../components/Tag";
import { InfoMark } from "../../components/InfoMark";
import { SystemTipShell } from "../../components/SystemEventRow";
import { ownerVariableNoticeTexts } from "../../components/SystemNoticeRows";
import { Loading, Notice, Section, SettingRow, SettingsGroup, Toggle } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { useSettingsHost } from "../../lib/settingsHost";
import { showShelfToast } from "../../lib/shelves";
import { useSessionTimeline } from "../../lib/statusItemsView";
import { formatAt, useClock } from "../../lib/time";
import { useHostData } from "../../lib/useHostScope";
import { useApp } from "../../store";
import type { GutterBodyProps, GutterTriggerProps, ProjectTabProps, TurnAttachmentProps } from "../slots";
import { ownerVariablesErrorText } from "./errors";
import { agentContext, agentName, byName, projectName, valueText } from "./model";
import { retryNotices, retryOwnerVariables, setOwnerVariablesEnabled, useOwnerVariableNotices, useOwnerVariables, type Read } from "./store";
import { VariableList } from "./VariableList";
import { OWNER_VARIABLES_PAGE } from "./ids";

type T = ReturnType<typeof useI18n>["t"];

/** A failed read in words with its code and 重试 (also above values read earlier: they may be out of date). */
function ReadError({ hostId, code, message, stale }: { hostId: string; code: string; message: string; stale?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2" data-owner-variables-read-error={code}>
      <span className="min-w-0 flex-1"><Notice>{t(stale ? "owner-variables.errorStale" : "owner-variables.error", { message: ownerVariablesErrorText(t, message, code) })}</Notice></span>
      <button type="button" className={btn({ size: "sm" })} onClick={() => retryOwnerVariables(hostId)} data-owner-variables-retry="">{t("owner-variables.retry")}</button>
    </div>
  );
}

/** Why there is nothing to show yet: offline, reading, or the host's refusal (its code). */
function ReadState({ hostId, read, connected }: { hostId: string; read: Read<OwnerVariablesView> | undefined; connected: boolean }) {
  const { t } = useI18n();
  if (read?.status === "error") return <ReadError hostId={hostId} code={read.code} message={read.message} />;
  if (!connected) return <Notice>{t("owner-variables.error", { message: ownerVariablesErrorText(t, "", "offline") })}</Notice>;
  return <Loading rows={2} />;
}

/** Values are shown but the last read failed: say so above them. */
function StaleNote({ hostId, read }: { hostId: string; read: Read<OwnerVariablesView> | undefined }) {
  return read?.status === "error" ? <ReadError hostId={hostId} code={read.code} message={read.message} stale /> : null;
}

async function change(t: T, hostId: string, on: boolean, projectId?: string, setBusy?: (b: boolean) => void) {
  setBusy?.(true);
  const r = await setOwnerVariablesEnabled(hostId, on, projectId);
  setBusy?.(false);
  if (!r.ok) showShelfToast(t("owner-variables.actionFailed", { message: ownerVariablesErrorText(t, r.message, r.code) }));
}

/** On for an agent / project here: by the whole host, by the project, or off. */
function stateText(t: T, view: OwnerVariablesView, projectId: string | null): string {
  if (view.enabled) return t("owner-variables.state.host");
  return ownerVariablesOn(view, projectId) ? t("owner-variables.state.project") : t("owner-variables.state.off");
}

// ── Settings › {{owner}}变量 ──

export function OwnerVariablesPage() {
  const hostId = useSettingsHost();
  const { t } = useI18n();
  const host = useHostData(hostId);
  const connected = host?.daemon.kind === "connected";
  const read = useOwnerVariables(hostId, connected);
  const [busy, setBusy] = useState(false);
  const view = read?.value;
  if (!view) return <Section title={t("owner-variables.title")}><ReadState hostId={hostId} read={read} connected={connected} /></Section>;
  const label = t("owner-variables.switch.host");
  return (
    <div data-owner-variables-page="" key={hostId}>
      <StaleNote hostId={hostId} read={read} />
      <Section title={t("owner-variables.switch.title")} info={t("owner-variables.switch.hostInfo")} id="owner-variables-switches">
        <SettingRow agents="now" source="host" label={label} hint={<span data-owner-variables-state={view.enabled ? "on" : "off"}>{stateText(t, view, null)}</span>}>
          <Toggle label={label} checked={view.enabled} disabled={busy || !connected} onChange={(on) => void change(t, hostId, on, undefined, setBusy)} />
        </SettingRow>
        <SettingRow agents="now" source="host" label={t("owner-variables.switch.projects")} info={t("owner-variables.switch.projectInfo")}
          hint={view.enabledProjectIds.length ? view.enabledProjectIds.map((p) => projectName(host?.sidebar, p)).join("、") : t("owner-variables.switch.projectsNone")} />
      </Section>
      <Section title={t("owner-variables.list.title")} info={t("owner-variables.list.info")} id="owner-variables-list">
        <div className="py-2"><VariableList hostId={hostId} view={view} ctx={{ kind: "global" }} /></div>
      </Section>
    </div>
  );
}

// ── 项目 › 设置 › {{owner}}变量 ──

export function OwnerVariablesProjectPart({ hostId, projectId }: ProjectTabProps) {
  const { t } = useI18n();
  const host = useHostData(hostId);
  const connected = host?.daemon.kind === "connected";
  const read = useOwnerVariables(hostId, connected);
  const [busy, setBusy] = useState(false);
  const view = read?.value;
  const label = t("owner-variables.switch.project");
  return (
    <Section title={t("owner-variables.title")} info={t("owner-variables.switch.projectInfo")} id="owner-variables-project">
      {!view ? <ReadState hostId={hostId} read={read} connected={connected} /> : (
        <>
          <StaleNote hostId={hostId} read={read} />
          <SettingRow agents="now" source="host" label={label}
            hint={<span data-owner-variables-state={ownerVariablesOn(view, projectId) ? "on" : "off"}>{view.enabled ? t("owner-variables.state.hostCovers") : stateText(t, view, projectId)}</span>}>
            <Toggle label={label} checked={view.enabledProjectIds.includes(projectId)} disabled={busy || !connected} onChange={(on) => void change(t, hostId, on, projectId, setBusy)} />
          </SettingRow>
          <div className="py-2"><VariableList key={`${hostId}
${projectId}`} hostId={hostId} view={view} ctx={{ kind: "project", projectId }} /></div>
        </>
      )}
    </Section>
  );
}

// ── the conversation's 变量 ──

function useAgentContext(hostId: string, sessionId: string): OwnerVariableContext {
  const sidebar = useHostData(hostId)?.sidebar;
  return agentContext(sidebar, sessionId);
}

/**
 * The values this agent reads now (set, not cleared or expired), by name; [] when the switch is off for it (it reads
 * none of them; owner 2026-12-17: 「生效」); null while unread.
 */
function useInEffect(hostId: string, sessionId: string): { key: string; value: string }[] | null {
  const { t } = useI18n();
  const connected = useHostData(hostId)?.daemon.kind === "connected";
  const view = useOwnerVariables(hostId, connected)?.value;
  const ctx = useAgentContext(hostId, sessionId);
  const now = useClock();
  if (!view) return null;
  if (!ownerVariablesOn(view, ctx.kind === "agent" ? ctx.projectId : null)) return [];
  return [...view.definitions].sort(byName).flatMap((d) => {
    const r = resolveOwnerVariable(view, d, ctx, now);
    return r.status === "set" ? [{ key: d.key, value: valueText(t, r.record!.value!) }] : [];
  });
}

/** The tooltip: the title, then one `key = value` line per value in effect. */
function inEffectTip(t: T, list: readonly { key: string; value: string }[]): string {
  return [t("owner-variables.inEffect", { n: list.length }), ...list.map((v) => `${v.key} = ${v.value}`)].join("\n");
}

/** The quick bar's icon-only button (GutterItem.useBadge): the number in effect, and the list on hover. */
export function useOwnerVariablesBadge(hostId: string, sessionId: string): { text: string; tip: string } | null {
  const { t } = useI18n();
  const list = useInEffect(hostId, sessionId);
  return list?.length ? { text: String(list.length), tip: inEffectTip(t, list) } : null;
}

export function OwnerVariablesTrigger({ hostId, sessionId, open, toggle }: GutterTriggerProps) {
  const { t } = useI18n();
  const list = useInEffect(hostId, sessionId);
  const n = list?.length ?? 0;
  return (
    <GutterChipTrigger open={open} toggle={toggle} label={t("owner-variables.gutter")} icon={<Icon name="options" size="sm" />} count={n} active={n > 0}
      tip={n ? inEffectTip(t, list!) : t("owner-variables.title")} data-owner-variables-trigger="" data-owner-variables-in-effect={n || undefined} />
  );
}

/** The conversation panel's switch while its agent reads no values: on for its project (or the whole host without one). */
function PanelSwitch({ hostId, projectId, connected }: { hostId: string; projectId: string | null; connected: boolean }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const label = t(projectId ? "owner-variables.switch.project" : "owner-variables.switch.host");
  const reason = !connected ? t("owner-variables.reason.offline") : busy ? t("owner-variables.reason.busy") : null;
  // A switch on the host, read by its agents at once: declared like the list under it (the popover shows no marker).
  return (
    <SettingsGroup agents="now" source="host">
    {({ attributes }) => (
    <div {...attributes} className="flex min-w-0 items-center gap-2 rounded-lg border border-border/60 px-2 py-1.5" data-owner-variables-panel-switch={projectId ? "project" : "host"}>
      <span className="min-w-0 flex-1 text-xs">{label}</span>
      <span className="shrink-0" data-tip={reason ?? t(projectId ? "owner-variables.switch.projectInfo" : "owner-variables.switch.hostInfo")}>
        <Toggle label={label} checked={false} disabled={!!reason} onChange={(on) => void change(t, hostId, on, projectId ?? undefined, setBusy)} />
      </span>
    </div>
    )}
    </SettingsGroup>
  );
}

export function OwnerVariablesGutter({ hostId, sessionId, close }: GutterBodyProps) {
  const { t } = useI18n();
  const host = useHostData(hostId);
  const connected = host?.daemon.kind === "connected";
  const read = useOwnerVariables(hostId, connected);
  const notices = useOwnerVariableNotices(hostId, sessionId, connected);
  const ctx = useAgentContext(hostId, sessionId);
  const now = useClock();
  const view = read?.value;
  const projectId = ctx.kind === "agent" ? ctx.projectId : null;
  const inEffect = useInEffect(hostId, sessionId);
  const on = !!view && ownerVariablesOn(view, projectId);
  // The host is named only when there are several (one host: nothing to tell apart).
  const hosts = useApp((s) => s.hosts?.hosts);
  const hostLabel = (hosts?.length ?? 0) > 1 ? (hosts!.find((x) => x.id === hostId)?.label ?? hostId) : null;
  const openAll = () => {
    close();
    useApp.getState().openSettings(OWNER_VARIABLES_PAGE);
  };
  return (
    <div className="flex min-w-0 flex-col gap-2 p-2" data-owner-variables-gutter="">
      {!view ? <ReadState hostId={hostId} read={read} connected={connected} /> : (
        <>
          <StaleNote hostId={hostId} read={read} />
          {/* Keyed by host, agent and its project: a pinned panel that switches agents (or an agent moved to another
              project) starts a fresh list, so an open editor never writes to the previous agent. */}
          <VariableList key={`${hostId}
${sessionId}
${projectId ?? ""}`} hostId={hostId} view={view} ctx={ctx} compact off={!on}
            // The popover's head (popover-style §6): a small title naming the agent with the number in effect, the
            // explanation in ⓘ, the host when there are several, the state only while off; 全部变量 as a link at the end.
            head={(
              <span className="flex min-w-0 items-center gap-1.5 text-meta" data-owner-variables-state={on ? "on" : "off"}>
                <span className="min-w-0 truncate text-subtle">{t(on ? "owner-variables.head.inEffect" : "owner-variables.head.set", { name: agentName(host?.sidebar, sessionId) })}</span>
                {!!inEffect?.length && <CountBadge count={inEffect.length} tone="neutral" data-tip={inEffectTip(t, inEffect)} />}
                <InfoMark text={t("owner-variables.list.info")} />
                {!on && <span className="min-w-0 truncate text-warn-text">{stateText(t, view, projectId)}</span>}
                {hostLabel && <span className="min-w-0 truncate text-subtle">{hostLabel}</span>}
              </span>
            )}
            intro={!ownerVariablesOn(view, projectId) || !projectId ? (
              <>
                {/* Off for this agent: its switch right here (owner 2026-12-17), its project's when it has one, else the whole host's. */}
                {!ownerVariablesOn(view, projectId) && <PanelSwitch hostId={hostId} projectId={projectId} connected={connected} />}
                {!projectId && <p className="text-caption text-subtle">{t("owner-variables.list.agentNoProject")}</p>}
              </>
            ) : null}
            trail={(
              <button type="button" onClick={openAll} data-owner-variables-all=""
                className="shrink-0 rounded-md px-1 text-meta text-muted hover:text-foreground">
                {t("owner-variables.openSettings")}
              </button>
            )} />
        </>
      )}
      {/* The reminders' read error shows here once (the timeline shows none of its own). */}
      {notices?.status === "error" && (
        <div className="flex min-w-0 flex-wrap items-center gap-2 px-2 text-caption" data-owner-variables-notices-error={notices.code}>
          <span className="min-w-0 flex-1 text-warn [overflow-wrap:anywhere]">{t("owner-variables.notices.error", { message: ownerVariablesErrorText(t, notices.message, notices.code) })}</span>
          <button type="button" className={btn({ size: "sm" })} onClick={() => retryNotices(hostId, sessionId)} data-owner-variables-notices-retry="">{t("owner-variables.retry")}</button>
        </div>
      )}
      {!!notices?.value?.length && (
        <section className="flex flex-col" data-owner-variables-notices="">
          <h3 className="flex items-center gap-1.5 px-2 pt-1 pb-1 text-caption font-medium text-subtle">
            {t("owner-variables.notices.title")}
            <CountBadge count={notices.value.length} tone="neutral" />
            <InfoMark text={t("owner-variables.notices.hint")} />
          </h3>
          {notices.value.slice(0, 5).map((n) => (
            <div key={n.id} className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-xs text-muted" data-tip={n.text}>
              <Icon name="notification" size="xs" className="shrink-0 text-subtle" />
              <span className="min-w-0 flex-1 truncate">{view?.definitions.find((d) => d.key === n.key)?.name ?? n.key}</span>
              <span className="shrink-0 text-caption text-subtle tabular-nums">{formatAt(Date.parse(n.at) / 1000, now)}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

// ── the reminders in the timeline ──

/**
 * The reminders set for this agent that its timeline does not hold yet (not received), after the turn that had started
 * when each was set (the first turn when none had). Once received, cutex's own row (same id) shows it instead.
 */
export function OwnerVariableNoticesAttachment({ hostId, sessionId, turnId }: TurnAttachmentProps) {
  const { t } = useI18n();
  const connected = useHostData(hostId)?.daemon.kind === "connected";
  const notices = useOwnerVariableNotices(hostId, sessionId, connected)?.value;
  const timeline = useSessionTimeline(sessionId);
  if (!notices?.length || !timeline?.turns.length) return null;
  const received = new Set<string>();
  for (const e of timeline.entries.values()) if (e.kind === "received") { received.add(e.id); if (e.messageId) received.add(e.messageId); }
  const turns = timeline.turns;
  const mine = notices.filter((n) => {
    if (received.has(n.id)) return false;
    const at = Date.parse(n.at) / 1000;
    let home = turns[0]!;
    for (const turn of turns) if (turn.startedAt !== null && turn.startedAt <= at) home = turn;
    return home.id === turnId;
  }).reverse();
  if (!mine.length) return null;
  return (
    <div className="flex flex-col" data-owner-variable-notices-turn={turnId}>
      {mine.map((n) => {
        const { summary, details } = ownerVariableNoticeTexts(t, n.key);
        return <div key={n.id} data-owner-variable-notice={n.id}><SystemTipShell kind="ownerVariable" label={t("ownerVariableNotice.kind")} icon="systemNotice" summary={summary} details={details} detailsText={details} raw={n.text} /></div>;
      })}
    </div>
  );
}

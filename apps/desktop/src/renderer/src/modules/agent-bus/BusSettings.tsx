// Settings → 协作, the agent-bus module's part (settings audit 2026-10-15 #11, #35): policy first, so
// 消息投递 (cutex wake-busy-wait: how long a wake / delegation results for a busy agent wait for its
// turn to end) sits with the other policy sections, and the plumbing — 消息总线 on / port / token
// (restart needed) and, with cutex agent-bus-stuck-messages, 卡住的消息 — is in a collapsed 「高级」
// card at the end of the page, followed by 待清理 (stale delegations, stuck messages, hidden receipts;
// CleanupSection). Settings search still finds it: a reveal opens the card. With cutex
// operation-notice-switches-v1 the card opens on 发给智能体的系统消息 (OperationNoticesSection).
import { useEffect, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import type { GlobalSettings } from "../../../../shared/ipc";
import { ErrorNote, IconButton, Loading, Notice, NumberField, ResetButton, Section, SettingRow, Toggle } from "../../components/settings/Form";
import { readWakeChainLimit, WAKE_CHAIN_LIMIT_FEATURE, WAKE_CHAIN_LIMIT_RANGE, wakeChainLimitDefault } from "../../lib/wakeChainLimit";
import { useI18n } from "../../i18n";
import { useGlobalSettings } from "../../lib/globalSettings";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useOnSettingsReveal } from "../../lib/settingsSearchView";
import { useTargetFeatures, useTargetIsFocus } from "../../lib/targetHost";
import { DEFAULT_WAKE_BUSY_WAIT_SECS, readWakeBusyWait, WAKE_BUSY_WAIT_FEATURE, WAKE_BUSY_WAIT_RANGE } from "../../lib/wakeBusyWait";
import { setWakeBusyWait } from "../../lib/wakeBusyWaitView";
import { CLEANUP_ANCHOR } from "../../lib/cleanupNav";
import { CleanupSection } from "./CleanupSection";
import { OPERATION_NOTICE_SWITCHES_FEATURE, operationNoticeDefaults, operationNoticeKinds, readOperationNotices, type OperationNoticeKind } from "./operationNotices";
import { ExternalCommandLimitsSection } from "./ExternalCommandLimitsSection";

/** The `settings.section` item id of the 高级 card (its anchor, set by `<SettingsSections>`). */
export const ADVANCED_SECTION = "agent-bus.advanced";

/**
 * 消息投递: cutex `wake-busy-wait` (seconds; empty = wait for the turn end) and the 连续互相唤醒上限 (cutex
 * `agent-wake-chain-limit-v1`; owner 2026-12-11). Both apply at once. A host without the chain limit shows that row
 * disabled, the hover saying cutex is too old.
 */
export function DeliverySection() {
  const { t } = useI18n();
  const { settings, error, patch } = useGlobalSettings();
  const features = useTargetFeatures();
  const busyWait = features.has(WAKE_BUSY_WAIT_FEATURE) && !!settings?.agentBus && "wakeBusyWaitSecs" in settings.agentBus;
  const chain = features.has(WAKE_CHAIN_LIMIT_FEATURE);
  return (
    <Section id={settingsAnchorId("agent-bus-delivery")} title={t("agent-bus.delivery")} hint={t("agent-bus.deliveryHint")}>
      {error && <ErrorNote>{error}</ErrorNote>}
      {settings ? (
        <>
          {busyWait && <WakeBusyWaitRow settings={settings} patch={patch} />}
          <WakeChainLimitRow settings={settings} patch={patch} supported={chain} />
        </>
      ) : !error && <Loading rows={3} />}
    </Section>
  );
}

/** 连续互相唤醒上限: 1-20 or 不限 (null). 不限 shows the risk cutex documents (no confirmation: it is undone the same way). */
function WakeChainLimitRow({ settings, patch, supported }: { settings: GlobalSettings; patch(p: Partial<GlobalSettings>): Promise<unknown>; supported: boolean }) {
  const { t } = useI18n();
  const read = readWakeChainLimit(settings);
  const def = wakeChainLimitDefault(settings);
  const range = settings.agentBusRange?.wakeChainLimit ?? WAKE_CHAIN_LIMIT_RANGE;
  const unlimited = supported && read === null;
  // The last number, so unticking 不限 goes back to it (the default when there was none).
  const [last, setLast] = useState<number>(typeof read === "number" ? read : (def ?? range[0]));
  useEffect(() => { if (typeof read === "number") setLast(read); }, [read]);
  const save = (limit: number | null) => void patch({ agentBus: { wakeChainLimit: limit } });
  const old = supported ? undefined : t("agent-bus.wakeChainLimitOld");
  return (
    <>
      <SettingRow
        agents="now"
        source="host"
        label={t("agent-bus.wakeChainLimit")}
        info={t("agent-bus.wakeChainLimitInfo")}
        reset={supported ? <ResetButton disabled={read === def} onClick={() => save(def)} /> : undefined}
      >
        <span className="flex items-center gap-3" data-wake-chain-limit={!supported ? "unsupported" : unlimited ? "unlimited" : String(read ?? "")} data-tip={old}>
          <NumberField value={unlimited ? null : supported ? (read ?? null) : null} range={range} unit={t("agent-bus.wakeChainLimitUnit")} placeholder={unlimited ? t("agent-bus.wakeChainLimitNone") : undefined} disabled={!supported || unlimited} label={t("agent-bus.wakeChainLimit")} onCommit={(v) => v !== null && save(v)} />
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <Toggle size="sm" checked={unlimited} reason={!supported ? old : undefined} label={t("agent-bus.wakeChainLimitNone")} onChange={(on) => save(on ? null : last)} />
            <span aria-hidden>{t("agent-bus.wakeChainLimitNone")}</span>
          </span>
        </span>
      </SettingRow>
      {unlimited && <div data-wake-chain-unlimited-risk=""><Notice>{t("agent-bus.wakeChainLimitRisk")}</Notice></div>}
    </>
  );
}

function WakeBusyWaitRow({ settings, patch }: { settings: GlobalSettings; patch(p: Partial<GlobalSettings>): Promise<unknown> }) {
  const { t } = useI18n();
  const value = readWakeBusyWait(settings);
  const isFocus = useTargetIsFocus();
  // The label in 待读留言 reads the same value (lib/wakeBusyWaitView, the focus host's); keep it
  // current, but never with another host's value.
  useEffect(() => {
    if (isFocus && value !== undefined) setWakeBusyWait(value);
  }, [isFocus, value]);
  const def = settings.agentBusDefault?.wakeBusyWaitSecs ?? DEFAULT_WAKE_BUSY_WAIT_SECS;
  const range = settings.agentBusRange?.wakeBusyWaitSecs ?? WAKE_BUSY_WAIT_RANGE;
  const save = (secs: number | null) => void patch({ agentBus: { wakeBusyWaitSecs: secs } });
  return (
    <SettingRow agents="now" source="host" label={t("agent-bus.wakeBusyWait")} hint={t("agent-bus.wakeBusyWaitHint")} reset={<ResetButton disabled={value === def} onClick={() => save(def)} />}>
      <NumberField value={value ?? null} range={range} unit={t("agent-bus.seconds")} placeholder={t("agent-bus.wakeBusyWaitOff")} onCommit={save} />
    </SettingRow>
  );
}

/** 高级 (page end): collapsed to one line; open = 发给智能体的系统消息 (newer hosts) + 消息总线 (on / port / token) + 待清理. */
export function AdvancedSection() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const notices = useTargetFeatures().has(OPERATION_NOTICE_SWITCHES_FEATURE);
  // Settings search lands here, and links to 待清理 (lib/cleanupNav): open the card before it is flashed.
  useOnSettingsReveal(ADVANCED_SECTION, () => setOpen(true));
  useOnSettingsReveal(CLEANUP_ANCHOR, () => setOpen(true));
  const toggle = (
    <IconButton label={t(open ? "agent-bus.advancedCollapse" : "agent-bus.advancedExpand")} onClick={() => setOpen(!open)}>
      {open ? <Icon name="expand" /> : <Icon name="collapsed" />}
    </IconButton>
  );
  if (!open)
    return (
      <Section title={t("agent-bus.advanced")} actions={toggle}>
        <button type="button" aria-expanded={false} onClick={() => setOpen(true)} className="flex w-full min-w-0 items-center gap-2 py-2.5 text-left text-sm hover:text-foreground">
          <Icon name="collapsed" className="shrink-0 text-subtle" />
          <span className="min-w-0 flex-1 truncate text-muted">{t(notices ? "agent-bus.advancedSummaryNotices" : "agent-bus.advancedSummary")}</span>
        </button>
      </Section>
    );
  return (
    <div>
      {/* The 高级 title row, same height as a Section's, over the plumbing sections. */}
      <div className="mb-2 flex h-7 items-center gap-2">
        <h3 className="min-w-0 truncate text-sm font-semibold">{t("agent-bus.advanced")}</h3>
        <div className="ml-auto flex shrink-0 items-center gap-2">{toggle}</div>
      </div>
      <OperationNoticesSection />
      <ExternalCommandLimitsSection />
      <div id={settingsAnchorId("agent-bus.settings")}>
        <BusSection />
      </div>
      <div id={settingsAnchorId(CLEANUP_ANCHOR)}>
        <CleanupSection />
      </div>
    </div>
  );
}

const NOTICE_LABEL = {
  memberLifecycle: "agent-bus.operationNotices.memberLifecycle",
  runtimeSettings: "agent-bus.operationNotices.runtimeSettings",
  serviceChanges: "agent-bus.operationNotices.serviceChanges",
} as const satisfies Record<OperationNoticeKind, string>;

/**
 * 发给智能体的系统消息 (cutex operation-notice-switches-v1): one switch per kind the host reports, each saved at once
 * as a one-key PATCH. Hidden on a host without the feature or whose settings carry no switches. A switch is disabled
 * while its save is in flight; a failed save shows the error and reads the host's settings again (it may have
 * written the change before the response was lost).
 */
export function OperationNoticesSection() {
  const { t } = useI18n();
  const { settings, error, patch, reload } = useGlobalSettings();
  const features = useTargetFeatures();
  const [saving, setSaving] = useState<OperationNoticeKind | null>(null);
  const value = readOperationNotices(settings);
  if (!features.has(OPERATION_NOTICE_SWITCHES_FEATURE) || (settings && !value)) return null;
  const def = operationNoticeDefaults(settings);
  const save = async (kind: OperationNoticeKind, on: boolean) => {
    setSaving(kind);
    if (!(await patch({ agentBus: { operationNotices: { [kind]: on } } }))) await reload();
    setSaving(null);
  };
  return (
    <Section id={settingsAnchorId("agent-bus.operationNotices")} title={t("agent-bus.operationNotices")} info={t("agent-bus.operationNoticesInfo")}>
      {error && <ErrorNote>{error}</ErrorNote>}
      {value ? (
        operationNoticeKinds(settings).map((kind) => (
          <SettingRow key={kind} agents="now" source="host" label={t(NOTICE_LABEL[kind])} reset={<ResetButton disabled={saving === kind || value[kind] === def[kind]} onClick={() => void save(kind, def[kind])} />}>
            <Toggle checked={value[kind]} disabled={saving === kind} data-operation-notice={kind} onChange={(on) => void save(kind, on)} />
          </SettingRow>
        ))
      ) : !error && <Loading rows={2} />}
    </Section>
  );
}

/** 消息总线: on / port / token; changes need a cutex service restart. */
function BusSection() {
  const { t } = useI18n();
  const { settings, error, notice, patch } = useGlobalSettings();
  if (!settings)
    return (
      <Section title={t("agent-bus.page")}>
        {error ? <ErrorNote>{error}</ErrorNote> : <Loading rows={3} />}
      </Section>
    );
  return (
    <Section title={t("agent-bus.page")} hint={t("agent-bus.hint")}>
      {notice && <Notice>{notice}</Notice>}
      {error && <ErrorNote>{error}</ErrorNote>}
      <SettingRow agents="hostRestartRuntimeNext" source="host" label={t("agent-bus.enabled")} hint={t("agent-bus.restartHint")}>
        <Toggle checked={settings.agentBusEnabled} onChange={(v) => void patch({ agentBusEnabled: v }, t("agent-bus.restartDaemon"))} />
      </SettingRow>
      <SettingRow agents="hostRestartRuntimeNext" source="host" label={t("agent-bus.port")} hint={t("agent-bus.effective", { port: settings.agentBusEffectivePort ?? "—" })}>
        <NumberField value={settings.agentBusPort ?? null} range={[1, 65535]} placeholder={String(settings.agentBusEffectivePort ?? "")} onCommit={(v) => void patch({ agentBusPort: v }, t("agent-bus.restartDaemon"))} />
      </SettingRow>
      <SettingRow readOnly agents="none" source="host" label={t("agent-bus.token")}>
        <span className="text-xs text-subtle">{settings.secretsPresent.agentBusToken ? t("agent-bus.tokenSet") : t("agent-bus.tokenMissing")}</span>
      </SettingRow>
    </Section>
  );
}

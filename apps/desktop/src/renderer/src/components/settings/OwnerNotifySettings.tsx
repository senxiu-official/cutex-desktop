// Settings → 通知 → 主人通知 (cutex `/v2/settings` `ownerNotify`, capability owner-messages): how an
// agent's `owner_notify` message reaches the owner — delivery matrix (level × channel), big alert
// sound, who gets the tool, rate limits, per-agent mute / force. Agents never see any of this.
// The delivery matrix and the sound only apply on hosts that still use them: a cutex without
// notification-levels, or an older cutex (no notification-presets-no-legacy) whose methods preset is
// still `legacy` (its legacy matrix is derived from them). Everywhere else the 等级 → 通知方式 table
// decides and this card shows one line pointing there (cutex removed the legacy preset 2026-10-15).
// The card is about the tool (owner 2026-12-09): who may use it, its limits; how each kind of message alerts the owner
// is one row 「这些消息怎么提醒你」 opening 通知 › 高级规则 at the 主人通知 rows (lib/ownerNotifyLevels).
import { useSettingsCard } from "../../lib/settingsDrafts";
import { Icon } from "@cutex-desktop/ui-icons";
import { useState } from "react";
import { useArchivedAgents } from "../../lib/useArchivedAgents";
import { OWNER_NOTIFY_CHANNELS, OWNER_NOTIFY_LEVELS, type OwnerNotifyAgentOverride, type OwnerNotifyChannel, type OwnerNotifySettings, type OwnerNotifyToolAudience } from "@cutex-desktop/protocol";
import type { GlobalSettings } from "../../../../shared/ipc";
import { ownerNotifyPatch, toggleChannel, type OwnerNotifyDraft } from "../../../../shared/ownerNotify";
import { useI18n, type MessageKey } from "../../i18n";
import { Button, Checkbox, EmptyState, ErrorNote, ListRow, Notice, IconButton, Loading, NumberField, ResetButton, Section, Select, SettingRow, Toggle, SettingsGroup, SubPageRow } from "./Form";
import { useOwnerNotifyLevelsLink } from "../../lib/ownerNotifyLevels";
import { useTargetApi, useTargetFeatures, useTargetHostId, useTargetSidebar } from "../../lib/targetHost";
import { LEGACY_PRESET, NOTIFICATION_LEVELS_FEATURE, NOTIFICATION_PRESETS_NO_LEGACY_FEATURE } from "../../../../shared/notificationLevels";
import { useNotificationLevels } from "../../lib/notificationLevelsStore";
import { settingsAnchorId } from "../../lib/settingsNav";
import { compareNames } from "../../lib/rosterOrder";
import { EntityIcon } from "../EntityIcon";
import { individuallySetAgents, isAgentBusy, OWNER_NOTIFY_AGENT_FEATURE, retryWhileAgentBusy } from "../../../../shared/ownerNotifyAgent";
import { OWNER_NOTIFY_AGENTS_SUB } from "../../lib/notifyTargets";
import { deliveryLabel, OWNER_NOTIFY_DELIVERY, useOwnerNotifyAgent } from "../../lib/ownerNotifyAgentState";
import { useGlobalSettings } from "../../lib/globalSettings";
import { captureHostAction } from "../../lib/hostSwitch";
import { useApp } from "../../store";
import { SettingsHostPart } from "../SettingsHostFrame";

const AUDIENCES: OwnerNotifyToolAudience[] = ["ownerFacing", "everyone", "directors", "none"];
/** cutex's default audience for owner_notify (docs/research/notification-levels.md §4.3). */
const DEFAULT_AUDIENCE: OwnerNotifyToolAudience = "ownerFacing";

export function OwnerNotifySection({ settings, onSettings }: { settings: GlobalSettings | null; onSettings(next: GlobalSettings): void }) {
  const api = useTargetApi();
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const on = settings?.ownerNotify;
  const features = useTargetFeatures();
  const levelsSupported = features.has(NOTIFICATION_LEVELS_FEATURE);
  const perAgent = features.has(OWNER_NOTIFY_AGENT_FEATURE);
  const noLegacy = features.has(NOTIFICATION_PRESETS_NO_LEGACY_FEATURE);
  const { view } = useNotificationLevels();
  const legacy = !levelsSupported || (!noLegacy && view?.settings.methodPreset === LEGACY_PRESET);
  // How these messages alert the owner: a link to their rows on 高级规则 (hosts with notification levels).
  const levelsLink = useOwnerNotifyLevelsLink(!!on);
  const save = async (draft: OwnerNotifyDraft) => {
    if (!on) return;
    // A host with per-agent settings merges agentOverrides by key: send only the changed ones (another window's
    // change to a different agent survives). An older host replaces the map, so it gets the whole map.
    const patch = ownerNotifyPatch(on, draft, { mergeOverrides: perAgent });
    if (!patch) return;
    setError(null);
    try {
      onSettings(await api.patchOwnerNotify(patch));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    // cutex reads these settings on every owner_notify call (rate limits apply at once); the audience is
    // asymmetric: a removed agent is refused at its next call, an added one lists the tool at its next start.
    // Delivery / sound only change how the owner is told.
    <Section id={settingsAnchorId("owner-notify")} title={t("owner-notify.settings.ownerNotify.title")} hint={t("owner-notify.hint")}   tools={[{ name: "owner_notify", desc: t("owner-notify.toolDesc") }]}>
      {error && <ErrorNote>{error}</ErrorNote>}
      {!settings && !error && <Loading rows={3} />}
      {on && (
        <>
          {/* Newer hosts: the page's 通知方式 decides; no row pointing there (owner 2026-10-19). */}
          {legacy && (
            <>
              <DeliveryMatrix settings={on} note={levelsSupported} onChange={(delivery) => void save({ delivery })} />
              <SettingRow source="host" label={t("owner-notify.sound")} info={t("owner-notify.soundHint")} agents="none">
                <Toggle checked={on.bigAlertSound} onChange={(v) => void save({ bigAlertSound: v })} />
              </SettingRow>
            </>
          )}
          <SettingRow source="host"
            agents="offNowOnNext"
            label={t("owner-notify.audience")}
            hint={t("owner-notify.audienceHint")}
            reset={<ResetButton disabled={on.toolAudience === DEFAULT_AUDIENCE} onClick={() => void save({ toolAudience: DEFAULT_AUDIENCE })} />}
          >
            <Select
              value={on.toolAudience}
              width="w-72"
              options={(on.toolAudienceOptions?.length ? on.toolAudienceOptions : AUDIENCES).map((v) => ({ value: v, label: t(`owner-notify.audience.${v}` as MessageKey) }))}
              onChange={(v) => void save({ toolAudience: v })}
            />
          </SettingRow>
          <SettingRow agents="now" source="host" label={t("owner-notify.perHour")} hint={t(legacy ? "owner-notify.perHourHint" : "owner-notify.perHourHint.levels")}>
            <NumberField value={on.rateLimit.perHour} range={[1, 1000]} unit={t("owner-notify.perHourUnit")} onCommit={(v) => v !== null && void save({ rateLimit: { perHour: v } })} />
          </SettingRow>
          <SettingRow agents="now" source="host" label={t("owner-notify.urgentPerHour")} hint={t("owner-notify.urgentPerHourHint")}>
            <NumberField value={on.rateLimit.urgentPerHour} range={[0, 100]} unit={t("owner-notify.perHourUnit")} onCommit={(v) => v !== null && void save({ rateLimit: { urgentPerHour: v } })} />
          </SettingRow>
          {levelsLink}
          {/* 单独设置的智能体 (owner 2026-12-11): a sub-page for each agent's permission, 强制送达 and 静音. An older host
              shows nothing here (its stored overrides still apply). */}
          {perAgent && (() => {
            const n = individuallySetAgents(on).length;
            return <SubPageRow title={t("owner-notify.agents.title")} summary={n ? t("owner-notify.agents.summary", { count: String(n) }) : t("owner-notify.agents.summaryNone")} onOpen={() => useApp.getState().openSettings("notifications", { sub: OWNER_NOTIFY_AGENTS_SUB })} />;
          })()}
        </>
      )}
    </Section>
  );
}

function DeliveryMatrix({ settings, note, onChange }: { settings: OwnerNotifySettings; note: boolean; onChange(delivery: OwnerNotifyDraft["delivery"]): void }) {
  const { t } = useI18n();
  const phoneOff = !settings.phonePaired;
  const isDefault = OWNER_NOTIFY_LEVELS.every((l) => [...(settings.delivery[l] ?? [])].sort().join() === [...(settings.deliveryDefault?.[l] ?? [])].sort().join());
  return (
    <SettingsGroup agents="none" source="host"><div className="border-b border-border py-2.5">
      <div className="mb-1.5 flex items-center gap-2">
        <div className="min-w-0 flex-1">
          {/* One timing icon for the whole matrix (by its heading), not one per checkbox. */}
          <div className="text-sm">{t("owner-notify.delivery")}</div>
          <div className="text-xs text-subtle">{t("owner-notify.deliveryHint")}</div>
          {note && <div className="text-xs text-subtle">{t("owner-notify.legacyNote")}</div>}
        </div>
        {!isDefault && settings.deliveryDefault && <Button onClick={() => onChange(settings.deliveryDefault)}>{t("owner-notify.resetDelivery")}</Button>}
      </div>
      <table className="w-full max-w-md text-sm">
        <thead>
          <tr className="text-xs text-subtle">
            <th className="py-1 text-left font-normal" />
            {OWNER_NOTIFY_CHANNELS.map((c) => (
              <th key={c} className="px-2 py-1 text-center font-normal" title={c === "phone" && phoneOff ? t("owner-notify.phoneUnpaired") : undefined}>
                {t(`owner-notify.channel.${c}` as MessageKey)}
                {c === "phone" && phoneOff && <div className="text-caption/[inherit] text-warn">{t("owner-notify.phoneUnpaired")}</div>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {OWNER_NOTIFY_LEVELS.map((level) => (
            <tr key={level} className="border-t border-border/60">
              <td className="py-1.5">{t(`ownerNotify.level.${level}` as MessageKey)}</td>
              {OWNER_NOTIFY_CHANNELS.map((c: OwnerNotifyChannel) => {
                const checked = (settings.delivery[level] ?? []).includes(c);
                const label = `${t(`ownerNotify.level.${level}` as MessageKey)} · ${t(`owner-notify.channel.${c}` as MessageKey)}`;
                return (
                  <td key={c} className="px-2 py-1.5 text-center">
                    <span className="inline-flex align-middle">
                      <Checkbox label={label} checked={checked} disabled={c === "phone" && phoneOff && !checked} onChange={(on) => onChange({ [level]: toggleChannel(settings.delivery[level] ?? [], c, on) })} />
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div></SettingsGroup>
  );
}

/** Per-agent mute / force: a short list plus an agent picker. */
export function Overrides({ overrides, onChange }: { overrides: Record<string, OwnerNotifyAgentOverride>; onChange(next: Record<string, OwnerNotifyAgentOverride>): void }) {
  const { t } = useI18n();
  const sidebar = useTargetSidebar();
  useArchivedAgents();
  const agents = [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])];
  const nameOf = (id: string) => agents.find((a) => a.cutexSessionId === id)?.displayName ?? id;
  const free = (sidebar?.active ?? []).filter((a) => !(a.cutexSessionId in overrides)).sort((a, b) => compareNames(a.displayName, b.displayName) || a.cutexSessionId.localeCompare(b.cutexSessionId));
  const [pick, setPick] = useState("");
  const [mode, setMode] = useState<OwnerNotifyAgentOverride>("mute");
  // The add row: unsaved from a pick until 添加 (lib/settingsDrafts).
  const addCard = useSettingsCard();
  const modes = (["mute", "force"] as const).map((v) => ({ value: v, label: t(`owner-notify.override.${v}`) }));
  return (
    <div className="py-2.5">
      <div className="text-sm">{t("owner-notify.overrides")}</div>
      <div className="mb-1.5 text-xs text-subtle">{t("owner-notify.overridesHint")}</div>
      {Object.entries(overrides).map(([id, v]) => (
        <div key={id} className="flex items-center gap-2 border-t border-border/60 py-1.5">
          <span className="flex min-w-0 flex-1 items-center gap-2 text-sm"><EntityIcon entity={{ kind: "agent", id, name: nameOf(id) }} /><span className="min-w-0 truncate">{nameOf(id)}</span></span>
          <SettingsGroup agents="now" source="host"><Select value={v} width="w-36" options={modes} onChange={(next) => onChange({ ...overrides, [id]: next })} label={nameOf(id)} /></SettingsGroup>
          <SettingsGroup agents="now" source="host"><IconButton
            label={t("owner-notify.overrideRemove")}
            onClick={() => {
              const { [id]: _drop, ...rest } = overrides;
              onChange(rest);
            }}
          >
            <Icon name="close" />
          </IconButton></SettingsGroup>
        </div>
      ))}
      <div ref={addCard.ref} className="flex items-center gap-2 border-t border-border/60 pt-2">
        <SettingsGroup agents="now" source="host"><Select
          value={pick}
          width="min-w-0 flex-1"
          label={t("owner-notify.overrideAgent")}
          options={[{ value: "", label: t("owner-notify.overrideAgent") }, ...free.map((a) => ({ value: a.cutexSessionId, label: a.displayName, entity: { kind: "agent" as const, id: a.cutexSessionId, name: a.displayName } }))]}
          onChange={setPick}
        /></SettingsGroup>
        <SettingsGroup agents="now" source="host"><Select value={mode} width="w-36" options={modes} onChange={setMode} label={t("owner-notify.overrides")} /></SettingsGroup>
        <SettingsGroup agents="now" source="host"><Button
          disabled={!pick}
          onClick={() => {
            onChange({ ...overrides, [pick]: mode });
            setPick("");
            addCard.saved();
          }}
        >
          {t("owner-notify.overrideAdd")}
        </Button></SettingsGroup>
      </div>
    </div>
  );
}

// ---------- 单独设置的智能体 (sub-page) ----------

/**
 * Settings › 通知 › 单独设置的智能体 (cutex owner-notify-agent-allowlist): each agent the owner set on its own, i.e.
 * allowed to use owner_notify beyond the audience, or with 强制送达 / 静音. Rows read and write the per-agent API
 * (with its revision); 移除 clears both. 添加 allows an active agent (its delivery can be set on its row after).
 */
export function OwnerNotifyAgentsPage() {
  return (
    <SettingsHostPart requires={[OWNER_NOTIFY_AGENT_FEATURE]}>
      <OwnerNotifyAgentsSection />
    </SettingsHostPart>
  );
}

function OwnerNotifyAgentsSection() {
  const { t } = useI18n();
  const api = useTargetApi();
  const hostId = useTargetHostId();
  const { settings, error, replace } = useGlobalSettings();
  const sidebar = useTargetSidebar();
  useArchivedAgents();
  const on = settings?.ownerNotify;
  const agents = [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])];
  const nameOf = (id: string) => agents.find((a) => a.cutexSessionId === id)?.displayName ?? id;
  const listed = on ? individuallySetAgents(on) : [];
  const ids = [...listed].sort((a, b) => compareNames(nameOf(a), nameOf(b)) || a.localeCompare(b));
  const free = (sidebar?.active ?? []).filter((a) => !listed.includes(a.cutexSessionId)).sort((a, b) => compareNames(a.displayName, b.displayName) || a.cutexSessionId.localeCompare(b.cutexSessionId));
  const [pick, setPick] = useState("");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const refresh = async () => {
    const current = captureHostAction(hostId);
    try {
      const next = await api.getSettings();
      if (current()) replace(next);
    } catch { /* the rows keep their own state */ }
  };
  const audienceNone = on?.toolAudience === "none";
  const add = async () => {
    if (!pick || adding) return;
    const current = captureHostAction(hostId);
    setAdding(true); setAddError(null);
    try {
      const view = await api.ownerNotifyAgent(pick);
      await retryWhileAgentBusy(() => api.patchOwnerNotifyAgent(pick, { expectedRevision: view.revision, allowed: true }));
      if (!current()) return;
      setPick("");
      await refresh();
    } catch (e) {
      if (current()) setAddError(isAgentBusy(e) ? t("owner-notify.allow.busy") : (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ""));
    } finally { setAdding(false); }
  };
  return (
    // The sub-page header carries the title and hint.
    <Section id={settingsAnchorId("owner-notify-agents")}>
      {error && <ErrorNote>{error}</ErrorNote>}
      {!settings && !error && <Loading rows={3} />}
      {on && (
        <>
          {audienceNone && <Notice tone="info">{t("owner-notify.allow.lock.none")}</Notice>}
          {ids.length === 0 && <EmptyState>{t("owner-notify.agents.empty")}</EmptyState>}
          {ids.map((id) => <OwnerNotifyAgentItem key={id} hostId={hostId} id={id} name={nameOf(id)} onRemoved={() => void refresh()} />)}
          <SettingsGroup agents="offNowOnNext" source="host"><div className="flex items-center gap-2 py-2" data-owner-notify-add="">
            <Select
              value={pick}
              width="min-w-0 flex-1"
              label={t("owner-notify.overrideAgent")}
              disabled={audienceNone}
              options={[{ value: "", label: t("owner-notify.overrideAgent") }, ...free.map((a) => ({ value: a.cutexSessionId, label: a.displayName, entity: { kind: "agent" as const, id: a.cutexSessionId, name: a.displayName } }))]}
              onChange={setPick}
            />
            <span data-tip={audienceNone ? t("owner-notify.allow.lock.none") : !pick ? t("owner-notify.agents.addPick") : undefined}>
              <Button disabled={!pick || adding || audienceNone} onClick={() => void add()}>{t("owner-notify.agents.add")}</Button>
            </span>
          </div></SettingsGroup>
          {addError && <ErrorNote>{addError}</ErrorNote>}
        </>
      )}
    </Section>
  );
}

function OwnerNotifyAgentItem({ hostId, id, name, onRemoved }: { hostId: string; id: string; name: string; onRemoved(): void }) {
  const { t } = useI18n();
  const api = useTargetApi();
  const a = useOwnerNotifyAgent(hostId, api, id);
  const removable = !!a.view && (a.view.allowed || a.view.deliveryOverride !== null);
  const deliveryOptions = OWNER_NOTIFY_DELIVERY.map((v) => ({ value: v, label: deliveryLabel(t, v) }));
  // 强制送达 / 静音 need an active agent (cutex agent_inactive); 默认 always works.
  const deliveryOff = !a.view || a.busy || (!a.view.active && a.delivery === "default");
  return (
    // One effect marker per row: allowing changes the tool list at the agent's next start; delivery applies at once.
    <SettingsGroup agents="offNowOnNext" source="host">
      <ListRow
        leading={<span className="contents" data-owner-notify-agent={id} data-owner-notify-allow={a.state?.kind ?? "loading"}><EntityIcon entity={{ kind: "agent", id, name }} /></span>}
        title={name}
        detail={a.sub}
        actions={
          <>
            <span data-tip={!a.view?.active && a.view ? t("owner-notify.allow.state.inactive") : t("owner-notify.allow.deliveryHint")}>
              <Select value={a.delivery} width="w-40" disabled={deliveryOff} options={deliveryOptions} label={`${name} · ${t("owner-notify.allow.delivery")}`} onChange={(v) => void a.write({ deliveryOverride: v === "default" ? null : v })} />
            </span>
            <span data-tip={a.lockTip ?? (a.on ? t("owner-notify.allow.turnOff") : t("owner-notify.allow.turnOn"))}>
              <Toggle checked={a.on} disabled={a.busy || a.locked} label={`${name} · ${t("owner-notify.allow.label")}`} onChange={(v) => void a.write({ allowed: v })} />
            </span>
            <span data-tip={removable ? undefined : t("owner-notify.agents.removeNone")}>
              <IconButton label={t("owner-notify.overrideRemove")} disabled={!removable || a.busy} onClick={() => void a.write({ allowed: false, deliveryOverride: null }).then((v) => v && onRemoved())}>
                <Icon name="close" />
              </IconButton>
            </span>
          </>
        }
        below={<>
          {a.changed && a.view?.toolListRequiresRestart && <p role="status" className="text-caption text-muted" data-owner-notify-restart="">{t("owner-notify.allow.restart")}</p>}
          {a.error && <ErrorNote>{a.error}</ErrorNote>}
        </>}
      />
    </SettingsGroup>
  );
}

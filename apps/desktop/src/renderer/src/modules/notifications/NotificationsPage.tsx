// Settings → 通知 (core module `notifications`; docs/research/notification-levels.md §4.4). Mixed
// sources, so every section tags its own: 等级 → 通知方式 and 事件 → 等级 (the host's two tables, cutex
// notification-levels), 本设备 (this computer's off switches + permission + tests), 新智能体的提醒 (cutex
// `/v2/settings` `newSessionNotification`, the bell's level for new agents), 按项目通知 (host project
// mutes); the owner-notify module's sections follow through the outlet. A cutex without
// notification-levels shows 「需要升级 cutex」 for its tables, then 新智能体的提醒 and the owner-notify sections.
// Two parts (review 2026-10-15 UI-02): 主机 edits the Settings target host (the host picker of the
// host pages, components/SettingsHostFrame), never the focus host in its place; 这台设备 is this device.
// Order (owner 2026-10-19, reorganised 2026-12-07): 本机提醒 first (why nothing arrives is answered there), then
// the host's 回合完成, 主人通知 and services; the 通知方式 matrix and the other events' levels are the 高级规则
// (主人通知's rows too since 2026-12-09: its card has one preset row 安静 / 推荐 / 全部 / 自定义)
// sub-page (AdvancedRulesPage). Every event row is a deep-link target (lib/notifySettingsNav).
// 新智能体的提醒 (the bell's off / on / important for new agents) is off the page (owner 2026-10-19): a second set of level words beside the
// four levels, for a per-agent bell the levels design retires (docs/research/notification-levels.md §4.3);
// the host keeps its stored value and the bell still changes one agent. 按项目通知 and the
// owner-notify per-agent list are hidden until they get sub-pages (their stored values still apply).
// A change only touches its own control (owner 2026-10-25: changing one level flashed the whole page): the control
// shows the new value at once (optimistic, until the host answers), nothing else is disabled or dimmed, and the
// writes go out one after another so answers land in order; unchanged event rows skip the re-render (EventRow memo).
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { bridge } from "../../bridge";
import { displayOptionValue, displayText, prefOfOption, selectedOption, type AlertDisplayPref, type DisplayInfo } from "../../../../shared/alertDisplay";
import { OwnerNotifyLevelsContext } from "../../lib/ownerNotifyLevels";
import { Check, Lock } from "lucide-react";
import { cellPatch, cellValue, eventMethodRow, fixedCell, groupedMethods, hasEventMethods, recommendedLevel, localText, LEGACY_PRESET, NOTIFICATION_LEVELS, NOTIFICATION_LEVELS_FEATURE, INDEPENDENT_PROJECT, isDeviceMethod, presetChoices, type EventView, type MethodGroup, type MethodSpec, type NotificationLevel, type NotificationLevelsPatch, type NotificationLevelsView } from "../../../../shared/notificationLevels";
import { ErrorNote, HintAction, InfoTip, ListRow, Loading, NeedsHostCapability, Notice, ResetButton, ScopeChip, Section, Segmented, Select, SettingRow, SettingsGroup, SubPageRow, Toggle, Button, EmptyState } from "../../components/settings/Form";
import { useI18n, type MessageKey } from "../../i18n";
import { useGlobalSettings } from "../../lib/globalSettings";
import { setDeviceOff, useDeviceOff } from "../../lib/notifyDevice";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
import { projectIcon } from "../../lib/projectIcons";
import { useProjectIcons } from "../../lib/projectIconSync";
import { setUiPref, useUiPrefs } from "../../lib/prefs";
import { eventAnchor, FIRST_PAGE_EVENTS, NOTIFY_ADVANCED_SUB, OWNER_NOTIFY_LEVELS_ANCHOR, SAFETY_BLOCK_EVENT } from "../../lib/notifyTargets";
import { requestSettingsReveal } from "../../lib/settingsSearchView";
import { useApp } from "../../store";
import { resolveTerms, retermDaemonText, useTermOverrides, type TermLocale } from "../../lib/terms";
import { ProjectBadge } from "../../components/ProjectBadge";
import { ReasonButton } from "../../components/ReasonButton";
import { deviceTestReason } from "./testReason";
import { btn } from "../../components/Button";
import { SettingsDevicePart, SettingsHostPart } from "../../components/SettingsHostFrame";
import { useFocusHostId, useTargetFeatures, useTargetHostId, useTargetSidebar } from "../../lib/targetHost";
import { SettingsSections } from "../Outlet";
import { useSlot } from "../react";
import { testMethod } from "./runtime";
import { projectMutePatch, useHostNotificationLevels, type TargetLevels } from "./targetLevels";
import { OWNER_NOTIFY_PRESETS, ownerNotifyPreset, ownerNotifyPresetPatch, type OwnerNotifyPreset } from "./ownerNotifyPresets";

// `legacy` (older hosts only) is never offered: presetChoices shows it read-only as 旧版.
const KNOWN_PRESETS = new Set(["legacy", "quiet", "default", "all"]);
const KNOWN_EVENT_PRESETS = new Set(["legacy", "default"]);
const KNOWN_METHODS = new Set(["needsYou", "mark", "desktop", "phone", "sound", "bigAlert"]);
const KNOWN_MODULES = new Set(["ownerNotify", "system", "native", "delegation", "agentBus", "turn", "runtime", "jobs"]);
/** Registry modules shown under another group: owner approvals sit with 审批与提问. */
const MODULE_GROUP: Record<string, string> = { approvals: "native" };
const moduleGroup = (m: string) => MODULE_GROUP[m] ?? m;
/** The bell's levels (lib/notifyControl.ts), in the bell menu's order. */
const AGENT_LEVELS = ["off", "normal", "important"] as const;

/** A control's value while its write is on its way (key → value), e.g. `ev:turn.owner.failed` → "urgent". */
export type Pending = Readonly<Record<string, unknown>>;

/**
 * Writes for one section: `send(key, value, patch)` shows `value` on control `key` at once and PATCHes in
 * the background, queued so the answers (each a whole view) arrive in the order the changes were made. When
 * it settles the control follows the host's view again (a failed write: back to the old value, the error
 * shown above). Nothing else on the page is disabled while it runs (the old page-wide `busy` dimmed every
 * row for the round trip: the flash).
 */
export function usePendingPatch(levels: TargetLevels, shared?: PatchQueue): { send(key: string, value: unknown, patch: NotificationLevelsPatch): void; pending: Pending } {
  const [pending, setPending] = useState<Pending>({});
  const own = usePatchQueue();
  // One queue per page (`shared`): each answer is a whole view, so writes from two cards must not overlap.
  const queue = shared ?? own;
  const latest = useRef(levels);
  latest.current = levels;
  const send = useCallback((key: string, value: unknown, patch: NotificationLevelsPatch) => {
    setPending((p) => ({ ...p, [key]: value }));
    const run = queue.current.then(() => latest.current.patch(patch)).catch(() => {});
    queue.current = run;
    void run.then(() =>
      setPending((p) => {
        // A later change of the same control is still on its way: keep showing that one.
        if (!(key in p) || p[key] !== value) return p;
        const rest = { ...p };
        delete rest[key];
        return rest;
      }),
    );
  }, []);
  return { send, pending };
}

/** The order of a host's writes: every card of the page queues on the same one (a late answer would replace a newer view). */
export type PatchQueue = { current: Promise<unknown> };

export function usePatchQueue(): PatchQueue {
  return useRef<Promise<unknown>>(Promise.resolve());
}

/** An event row's shown level: a reset on its way shows the recommended level, a pick its level, else the host's. */
const shownLevel = (pending: Pending, view: NotificationLevelsView, e: EventView): NotificationLevel =>
  pending[`ev:${e.id}`] === null ? (recommendedLevel(view, e.id) ?? e.level) : shown(pending, `ev:${e.id}`, e.level);

/** The shown value of control `key`: its pending one, else the host's. */
const shown = <T,>(pending: Pending, key: string, actual: T): T => (key in pending && pending[key] !== null ? (pending[key] as T) : actual);

export function NotificationsPage() {
  useScrollToSettingsAnchor();
  const { t } = useI18n();
  return (
    <>
      {/* No part headings (owner 2026-10-19): like the other pages, each card carries its own tag —
          本地桌面应用 for 提醒开关, 「cutex 后端 · ● HOST ▾」 (the Settings target picker) for the host's cards. */}
      <SettingsDevicePart>
        <DeviceSection />
        <SettingsSections page="notifications" only={["artifacts.settings"]} />
      </SettingsDevicePart>
      <SettingsHostPart>
        <HostSections />
      </SettingsHostPart>
    </>
  );
}

/**
 * The Settings target host's part (inside SettingsHostPart: lib/targetHost is that host). Reorganised
 * (owner 2026-12-07, D:/at/notify-settings-study/REPORT.md): what the owner looks for first — 回合完成, then
 * 主人通知 and the services through the outlet — and one 高级规则 row to the matrix and the other events.
 */
function HostSections() {
  const { t } = useI18n();
  const hostId = useTargetHostId();
  const focus = useFocusHostId();
  const features = useTargetFeatures();
  const supported = features.has(NOTIFICATION_LEVELS_FEATURE);
  const levels = useHostNotificationLevels(hostId, focus, supported);
  // The page's cards write one after another (回合完成's and 主人通知's levels).
  const queue = usePatchQueue();
  const ownerLink = supported ? <OwnerNotifyPresetRow levels={levels} queue={queue} /> : null;
  return (
    <>
      {supported && levels.error && <ErrorNote>{levels.error}</ErrorNote>}
      {supported && <TurnsSection levels={levels} queue={queue} />}
      {supported && <SafetyBlockSection levels={levels} queue={queue} />}
      {!supported && features.size > 0 && (
        <Section id={settingsAnchorId("turns")} title={t("notifications.turns.title")}>
          <Notice tone="info"><NeedsHostCapability text={t("modules.needsUpgrade")} capability={NOTIFICATION_LEVELS_FEATURE} /></Notice>
        </Section>
      )}
      <OwnerNotifyLevelsContext value={{ link: ownerLink }}>
        <SettingsSections page="notifications" except={["artifacts.settings"]} />
      </OwnerNotifyLevelsContext>
      {supported && (
        <Section id={settingsAnchorId("advanced")}>
          <SubPageRow title={t("notifications.advanced.title")} summary={t("notifications.advanced.summary")} effect={{ agents: "none", source: "host" }} onOpen={() => useApp.getState().openSettings("notifications", { sub: NOTIFY_ADVANCED_SUB })} />
        </Section>
      )}
    </>
  );
}

/** 高级规则 (sub-page): the 通知方式 matrix and every event's level not on the first page. */
export function AdvancedRulesPage() {
  return (
    <SettingsHostPart>
      <AdvancedSections />
    </SettingsHostPart>
  );
}

function AdvancedSections() {
  const { t } = useI18n();
  const hostId = useTargetHostId();
  const focus = useFocusHostId();
  const features = useTargetFeatures();
  const supported = features.has(NOTIFICATION_LEVELS_FEATURE);
  const levels = useHostNotificationLevels(hostId, focus, supported);
  const queue = usePatchQueue();
  if (!supported) {
    return features.size > 0 ? (
      <Section id={settingsAnchorId("levels")} title={t("notifications.matrix.title")}>
        <Notice tone="info"><NeedsHostCapability text={t("modules.needsUpgrade")} capability={NOTIFICATION_LEVELS_FEATURE} /></Notice>
      </Section>
    ) : null;
  }
  return (
    <>
      {levels.error && <ErrorNote>{levels.error}</ErrorNote>}
      <MatrixSection levels={levels} queue={queue} />
      <EventsSection levels={levels} queue={queue} exclude={FIRST_PAGE_EVENTS} />
    </>
  );
}

// ---------- 0 回合完成 ----------

/** What a level does for one event, in a few words: its methods, 「仅在应用内标记」, or 「不提醒」. */
function effectText(t: (k: MessageKey, vars?: Record<string, string>) => string, view: NotificationLevelsView, event: string, level: string, ownRow: boolean, locale: string): string {
  const row = ownRow ? eventMethodRow(view, event, level) : Object.fromEntries(view.methods.map((m) => [m.id, cellValue(view, level, m.id)]));
  const on = view.methods.filter((m) => row[m.id]);
  if (on.length === 0) return t("notifications.turns.none");
  if (on.length === 1 && on[0]!.id === "mark") return t("notifications.turns.markOnly");
  return on.map((m) => methodName(t, m, locale)).join(t("notifications.turns.joiner"));
}

/**
 * 回合完成 (first card of the host): the two completion events with what their level does. cutex r325 gives
 * 你的回合已完成 its own method row by default (in-app mark only, `effective.eventMethods`); saving its level
 * explicitly uses the level's 通知方式 instead, ↺ returns to the recommendation. Older hosts: the level's row.
 */
export function TurnsSection({ levels: target, queue }: { levels: TargetLevels; queue?: PatchQueue }) {
  const { t, locale } = useI18n();
  const { view } = target;
  const { send, pending } = usePendingPatch(target, queue);
  const levels = useLevelOptions();
  const onLevel = useCallback((id: string, level: NotificationLevel | null) => send(`ev:${id}`, level, { events: { levels: { [id]: level } } }), [send]);
  const events = FIRST_PAGE_EVENTS.map((id) => view?.events.find((e) => e.id === id)).filter((e): e is EventView => !!e);
  return (
    <Section id={settingsAnchorId("turns")} title={t("notifications.turns.title")} info={t("notifications.turns.info")}>
      {!view && <Loading rows={2} />}
      {view &&
        events.map((e) => {
          const key = `ev:${e.id}`;
          const level = shownLevel(pending, view, e);
          // A level on its way is an explicit one (the level's row, r325); a reset waits for the host's answer.
          const ownRow = !(key in pending && pending[key] !== null) && hasEventMethods(view, e.id);
          const explicit = key in pending ? pending[key] !== null : e.overridden;
          const effect = t("notifications.turns.effect", { effect: effectText(t, view, e.id, level, ownRow, locale) }) + (explicit ? t("notifications.turns.explicit") : "");
          return (
            <EventRow
              key={e.id}
              event={e}
              locale={locale}
              levels={levels}
              level={level}
              resetting={pending[key] === null}
              onLevel={onLevel}
              effect={effect}
              recommended={recommendedLevel(view, e.id)}
              useLevel={ownRow && !e.overridden ? t("notifications.turns.useLevel") : undefined}
            />
          );
        })}
    </Section>
  );
}

/** A level that counts in 需要你 (and the sidebar badge). */
const NEEDS_YOU_LEVELS: ReadonlySet<string> = new Set(["urgent", "needsYou"]);

/**
 * 安全检查拦下命令时提醒我 (owner 2026-12-16): a switch over the host's level of event `system.safetyBlock` (cutex
 * notification levels, so it is the owner's, per host and kept across upgrades). On = the recommended level (需要你),
 * off = 仅记录: the card stays in the timeline with 批准一次, nothing counts in 需要你 or alerts. cutex decides a
 * notice's methods when it is created, so the switch applies to later blocks. Hidden when the host does not list the event.
 */
export function SafetyBlockSection({ levels: target, queue }: { levels: TargetLevels; queue?: PatchQueue }) {
  const { t } = useI18n();
  const { view } = target;
  const { send, pending } = usePendingPatch(target, queue);
  const event = view?.events.find((e) => e.id === SAFETY_BLOCK_EVENT);
  if (!view || !event) return null;
  const level = shownLevel(pending, view, event);
  const recommended = recommendedLevel(view, SAFETY_BLOCK_EVENT);
  const onChange = (on: boolean) => {
    const next: NotificationLevel | null = on ? (recommended && NEEDS_YOU_LEVELS.has(recommended) ? null : "needsYou") : "record";
    send(`ev:${SAFETY_BLOCK_EVENT}`, next, { events: { levels: { [SAFETY_BLOCK_EVENT]: next } } });
  };
  const label = t("notifications.safetyBlock.remind");
  return (
    <Section id={settingsAnchorId("safetyBlock")} title={t("notifications.safetyBlock.title")}>
      <SettingRow label={label} info={t("notifications.safetyBlock.info")} agents="none" source="host" anchorId={settingsAnchorId(eventAnchor(SAFETY_BLOCK_EVENT))}>
        <Toggle checked={NEEDS_YOU_LEVELS.has(level)} label={label} onChange={onChange} />
      </SettingRow>
    </Section>
  );
}

// ---------- 1 等级 → 通知方式 ----------

function levelName(t: (k: MessageKey) => string, view: NotificationLevelsView, level: string, locale: string): string {
  if ((NOTIFICATION_LEVELS as readonly string[]).includes(level)) return t(`notifications.level.${level}` as MessageKey);
  return localText(view.levels.find((l) => l.id === level)?.title, locale) || level;
}

function methodName(t: (k: MessageKey) => string, method: MethodSpec, locale: string): string {
  return KNOWN_METHODS.has(method.id) ? t(`notifications.method.${method.id}` as MessageKey) : localText(method.title, locale) || method.id;
}

interface Column {
  group: MethodGroup;
  method: MethodSpec | null; // null = the greyed outbound placeholder
}

export function MatrixSection({ levels, queue }: { levels: TargetLevels; queue?: PatchQueue }) {
  const { t, locale } = useI18n();
  const { view } = levels;
  const { send, pending } = usePendingPatch(levels, queue);
  const off = useDeviceOff();
  const { settings } = useGlobalSettings();
  const phonePaired = settings?.ownerNotify?.phonePaired !== false;
  const presetIds = view ? view.methodPresets.map((p) => p.id) : [];
  const actualPreset = view?.effective.methodPreset ?? "default";
  const current = shown(pending, "methods.preset", actualPreset);
  const choices = presetChoices(presetIds, actualPreset);
  const options = choices.map(({ id }) => ({
    value: id,
    label: KNOWN_PRESETS.has(id) || id === "custom" ? t(`notifications.preset.${id}` as MessageKey) : localText(view?.methodPresets.find((p) => p.id === id)?.title, locale) || id,
  }));
  const pickable = (id: string) => id !== current && !choices.find((c) => c.id === id)?.readOnly;
  const columns: Column[] = view
    ? groupedMethods(view.methods).flatMap(({ group, methods }): Column[] => methods.map((method) => ({ group, method })))
    : [];
  const groups = columns.reduce<{ group: MethodGroup; span: number }[]>((acc, c) => {
    const last = acc[acc.length - 1];
    if (last?.group === c.group) last.span++;
    else acc.push({ group: c.group, span: 1 });
    return acc;
  }, []);
  // Fits the Settings shelf's card (owner 2026-12-09: at 440-510 px the fixed 36rem table scrolled and cut off 手机通知):
  // the columns share the width, headers wrap; it scrolls only below the columns' minimums (about 290 px for 6 methods).
  const template = `minmax(4.5rem, 1fr) repeat(${Math.max(1, columns.length)}, minmax(2.25rem, 1fr))`;
  return (
    <Section id={settingsAnchorId("levels")} title={t("notifications.matrix.title")} hint={t("notifications.matrix.hint")} info={matrixInfo(t)}>
      {!view && <Loading rows={4} />}
      {view && (
        <>
          <SettingRow agents="none" source="host" label={t("notifications.preset")} hint={current === LEGACY_PRESET ? t("notifications.preset.legacyNote") : undefined}>
            <Segmented value={current} options={options} onChange={(id) => pickable(id) && send("methods.preset", id, { methods: { preset: id } })} />
          </SettingRow>
          <SettingsGroup agents="none" source="host">
          <div className="-mx-4 overflow-x-auto px-4 py-2">
            <div role="table" aria-label={t("notifications.matrix.title")} data-notify-matrix="" className="grid text-xs" style={{ gridTemplateColumns: template }}>
              <div role="row" className="contents">
                <div role="columnheader" />
                {groups.map((g, i) => (
                  <div key={`${g.group}-${i}`} role="columnheader" style={{ gridColumn: `span ${g.span}` }} className={`border-b border-border px-0.5 pb-1 text-center leading-tight font-medium [overflow-wrap:anywhere] ${g.group === "outbound" ? "text-subtle/60" : "text-muted"}`}>
                    {t(`notifications.group.${g.group}` as MessageKey)}
                  </div>
                ))}
              </div>
              <div role="row" className="contents">
                <div role="columnheader" />
                {columns.map((c) => {
                  const deviceOff = c.method && isDeviceMethod(c.method.id) && off[c.method.id];
                  const phoneOff = c.method?.id === "phone" && !phonePaired;
                  return (
                    <div key={c.method?.id ?? "outbound"} role="columnheader" title={c.method ? localText(c.method.description, locale) || undefined : t("notifications.outbound.later")} className={`px-0.5 pt-1.5 pb-1 text-center text-caption/[inherit] leading-tight text-balance [overflow-wrap:anywhere] ${c.method ? "text-subtle" : "text-subtle/50"}`}>
                      {c.method ? methodName(t, c.method, locale) : "—"}
                      {deviceOff && <div className="text-caption/[inherit] text-warn">{t("notifications.deviceOff")}</div>}
                      {phoneOff && <div className="text-caption/[inherit] text-warn">{t("notifications.phoneUnpaired")}</div>}
                    </div>
                  );
                })}
              </div>
              {view.levels.map((level) => (
                <div key={level.id} role="row" className="contents">
                  <div role="rowheader" className="min-w-0 border-t border-border/60 py-1.5 pr-1.5">
                    <div className="text-sm">{levelName(t, view, level.id, locale)}</div>
                    <div className="text-caption/[inherit] text-subtle">{(NOTIFICATION_LEVELS as readonly string[]).includes(level.id) ? t(`notifications.levelHint.${level.id}` as MessageKey) : localText(level.description, locale)}</div>
                  </div>
                  {columns.map((c) => (
                    <div key={c.method?.id ?? "outbound"} role="cell" className="flex items-center justify-center border-t border-border/60 py-1.5">
                      {c.method ? (
                        <MatrixCell
                          on={shown(pending, `cell:${level.id}:${c.method.id}`, cellValue(view, level.id, c.method.id))}
                          fixed={fixedCell(view, level.id, c.method.id) !== null}
                          dim={(isDeviceMethod(c.method.id) && off[c.method.id]) || (c.method.id === "phone" && !phonePaired)}
                          label={`${levelName(t, view, level.id, locale)} · ${methodName(t, c.method, locale)}`}
                          fixedLabel={t("notifications.fixed")}
                          onToggle={(on) => {
                            const p = cellPatch(view, level.id as NotificationLevel, c.method!.id, on);
                            if (p) send(`cell:${level.id}:${c.method!.id}`, on, p);
                          }}
                        />
                      ) : (
                        <span className="text-subtle/40" title={t("notifications.outbound.later")}>—</span>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
          </SettingsGroup>
          <EventRowNotes view={view} onUseLevel={(id, level) => send(`ev:${id}`, level, { events: { levels: { [id]: level } } })} />
        </>
      )}
    </Section>
  );
}

/**
 * r325: events whose own method row differs from their level's (你的回合已完成: in-app mark only). The matrix shows
 * the level's row, so each gets a line under it saying what the event does instead and how to use the level's row.
 */
function EventRowNotes({ view, onUseLevel }: { view: NotificationLevelsView; onUseLevel(id: string, level: NotificationLevel): void }) {
  const { t, locale } = useI18n();
  const ids = Object.keys(view.effective.eventMethods ?? {}).filter((id) => hasEventMethods(view, id) && view.effective.eventLevels[id]);
  if (!ids.length) return null;
  return (
    <div data-matrix-event-rows="" className="border-t border-border/60 py-2 text-xs text-subtle">
      {ids.map((id) => {
        const level = view.effective.eventLevels[id]!;
        const title = knownEventTitle(t, id) ?? (localText(view.events.find((e) => e.id === id)?.title, locale) || id);
        return (
          <p key={id} data-matrix-event-row={id}>
            {t("notifications.matrix.eventRow", { event: title, level: levelName(t, view, level, locale), effect: effectText(t, view, id, level, true, locale) })}
            <HintAction onClick={() => onUseLevel(id, level)}>{t("notifications.turns.useLevel")}</HintAction>
          </p>
        );
      })}
    </div>
  );
}

function MatrixCell({ on, fixed, dim, label, fixedLabel, onToggle }: { on: boolean; fixed: boolean; dim: boolean; label: string; fixedLabel: string; onToggle(on: boolean): void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={label}
      aria-disabled={fixed || undefined}
      title={fixed ? `${label} · ${fixedLabel}` : label}
      onClick={() => !fixed && onToggle(!on)}
      className={`flex h-5 w-5 items-center justify-center rounded-md border transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none ${
        on ? "border-accent bg-accent text-on-accent" : "border-border bg-background text-subtle"
      } ${fixed ? "cursor-default opacity-50" : "hover:border-accent/70"} ${dim && !fixed ? "opacity-45" : ""}`}
    >
      {fixed ? <Lock size={10} strokeWidth={2.5} /> : on ? <Check size={14} strokeWidth={3} /> : null}
    </button>
  );
}

// ---------- 2 事件分级 (event → level) ----------

/**
 * Groups by what an event means for you (owner 2026-10-19), not by cutex module. Ids we know get their
 * group, title and description here (lib-free, UI copy); anything else falls back by module, and an event
 * no rule places goes to 其他 with cutex's own title / description.
 */
const EVENT_GROUPS = ["ask", "mine", "ownerNotify", "others", "trouble", "other"] as const;
type EventGroup = (typeof EVENT_GROUPS)[number];
const KNOWN_EVENTS: Record<string, EventGroup> = {
  "native.approval": "ask",
  "native.question": "ask",
  "ownerApproval.pending": "ask",
  "delegation.pendingReview": "ask",
  "delegation.failed.owner": "mine",
  "turn.owner.completed": "mine",
  "turn.owner.failed": "mine",
  "turn.owner.interrupted": "mine",
  "ownerNotify.info": "ownerNotify",
  "ownerNotify.attention": "ownerNotify",
  "ownerNotify.urgent": "ownerNotify",
  "ownerNotify.needsReply": "ownerNotify",
  "ownerNotify.rateLimited": "ownerNotify",
  "turn.other.completed": "others",
  "turn.other.failed": "others",
  "job.completed.agent": "others",
  "system.quarantine": "trouble",
  "system.deliveryFailed": "trouble",
  "system.idleDelegation": "trouble",
  "delegation.deliveryFailed": "trouble",
  "agentBus.messageFailed": "trouble",
  "runtime.error": "trouble",
};
/** Our own title of an event we know (KNOWN_EVENTS), else null. */
function knownEventTitle(t: (k: MessageKey) => string, id: string): string | null {
  return id in KNOWN_EVENTS ? t(`notifications.ev.${id}` as MessageKey) : null;
}

function eventGroup(e: EventView): EventGroup {
  const known = KNOWN_EVENTS[e.id];
  if (known) return known;
  if (e.module === "ownerNotify") return "ownerNotify";
  if (e.module === "native" || e.module === "approvals") return "ask";
  if (e.module === "turn") return e.id.startsWith("turn.owner.") ? "mine" : "others";
  if (e.module === "jobs") return "others";
  if (e.module === "system" || e.module === "agentBus" || e.module === "runtime") return "trouble";
  return "other";
}

/** The group band: a plain dark strip between rows of the one card (not the preview's dots). */
function GroupBand({ group, first }: { group: EventGroup; first: boolean }) {
  const { t } = useI18n();
  return (
    <div className={`-mx-4 flex min-h-8 items-center gap-2 border-b border-border/70 bg-win px-4 py-1.5 ${first ? "-mt-1 rounded-t-xl" : "-mt-px border-t"}`}>
      <span className="text-meta/[inherit] font-medium text-muted">{t(`notifications.eventGroup.${group}` as MessageKey)}</span>
      <span className="min-w-0 truncate text-caption/[inherit] text-subtle">{t(`notifications.eventGroup.${group}.hint` as MessageKey)}</span>
      {/* 主人通知 is the agents' MCP tool owner_notify: the band carries its [MCP工具] tag. */}
      {group === "ownerNotify" && (
        <span className="ml-auto shrink-0">
          <ScopeChip tone="plain" icon={<Icon name="repaired" size="xs" />} label={t("settings.scope.mcp.label")} title={t("settings.scope.mcp.title", { tools: "owner_notify" })} body={`${t("settings.scope.mcp.body", { tools: "owner_notify" })} ${t("owner-notify.toolDesc")}`} />
        </span>
      )}
    </div>
  );
}

/** An event preset's name (推荐, 旧版, 自定义, or the host's own title). */
function eventPresetName(t: (k: MessageKey) => string, view: NotificationLevelsView | null, id: string, locale: string): string {
  if (id === "custom") return t("notifications.preset.custom");
  if (KNOWN_EVENT_PRESETS.has(id)) return t(`notifications.eventPreset.${id}` as MessageKey);
  return localText(view?.eventPresets.find((p) => p.id === id)?.title, locale) || id;
}

/** Each choice's name and what it does (a closed set: static keys). */
const OWNER_PRESET_TEXT: Record<OwnerNotifyPreset, readonly [MessageKey, MessageKey]> = {
  quiet: ["notifications.preset.quiet", "notifications.ownerNotify.preset.quiet.title"],
  default: ["notifications.preset.default", "notifications.ownerNotify.preset.default.title"],
  all: ["notifications.preset.all", "notifications.ownerNotify.preset.all.title"],
  custom: ["notifications.preset.custom", "notifications.ownerNotify.preset.custom.title"],
};

/**
 * The owner_notify card's one row about its messages' levels (owner 2026-12-09): 安静 / 推荐 / 全部 picked in place
 * (modules/notifications/ownerNotifyPresets); 自定义, or 逐条设置, opens 高级规则 at the 主人通知 rows.
 */
export function OwnerNotifyPresetRow({ levels: target, queue }: { levels: TargetLevels; queue?: PatchQueue }) {
  const { t } = useI18n();
  const { view } = target;
  const { send, pending } = usePendingPatch(target, queue);
  const openRows = () => {
    useApp.getState().openSettings("notifications", { sub: NOTIFY_ADVANCED_SUB });
    requestSettingsReveal(OWNER_NOTIFY_LEVELS_ANCHOR);
  };
  const current = view ? shown<OwnerNotifyPreset>(pending, "ownerNotify.preset", ownerNotifyPreset(view)) : null;
  const options = [...OWNER_NOTIFY_PRESETS, "custom" as const].map((id) => ({ value: id, label: t(OWNER_PRESET_TEXT[id][0]), title: t(OWNER_PRESET_TEXT[id][1]) }));
  return (
    <SettingRow
      anchorId={settingsAnchorId("owner-notify-preset")}
      agents="none"
      source="host"
      label={t("notifications.ownerNotify.link")}
      info={t("notifications.ownerNotify.presetInfo")}
      hint={<HintAction onClick={openRows}>{t("notifications.ownerNotify.editRows")}</HintAction>}
    >
      {view && current ? (
        <Segmented
          value={current}
          options={options}
          label={t("notifications.ownerNotify.link")}
          onChange={(id) => {
            if (id === "custom") return openRows();
            if (id !== current) send("ownerNotify.preset", id, ownerNotifyPresetPatch(view, id));
          }}
        />
      ) : (
        <Loading rows={1} />
      )}
    </SettingRow>
  );
}

/** The 主人通知 rows' column heads: what the agent sent on the left, the level that alerts you on the right. */
function OwnerNotifyColumns() {
  const { t } = useI18n();
  return (
    <div data-owner-notify-columns="" className="flex items-center justify-between border-b border-border/60 pt-2 pb-1 text-caption text-subtle">
      <span>{t("notifications.ownerNotify.kindColumn")}</span>
      <span className="inline-flex items-center gap-1">
        {t("notifications.ownerNotify.levelColumn")}
        <InfoTip>{t("notifications.ownerNotify.levelColumn.info")}</InfoTip>
      </span>
    </div>
  );
}

/** `exclude`: events shown elsewhere (回合完成). */
export function EventsSection({ levels: target, exclude, queue }: { levels: TargetLevels; exclude?: readonly string[]; queue?: PatchQueue }) {
  const { t, locale } = useI18n();
  const { view } = target;
  const { send, pending } = usePendingPatch(target, queue);
  const actualPreset = view?.effective.eventPreset ?? "default";
  const current = shown(pending, "events.preset", actualPreset);
  const choices = presetChoices(view?.eventPresets.map((p) => p.id) ?? [], actualPreset);
  const pickable = (id: string) => id !== current && !choices.find((c) => c.id === id)?.readOnly;
  const options = choices.map(({ id }) => ({ value: id, label: eventPresetName(t, view, id, locale) }));
  const levels = useLevelOptions();
  // One callback for every row (EventRow is memoised on it).
  const onLevel = useCallback((id: string, level: NotificationLevel | null) => send(`ev:${id}`, level, { events: { levels: { [id]: level } } }), [send]);
  const events = (view?.events ?? []).filter((e) => !exclude?.includes(e.id));
  const groups = EVENT_GROUPS.filter((g) => events.some((e) => eventGroup(e) === g));
  return (
    <Section
      id={settingsAnchorId("events")}
      title={t("notifications.events.title")}
      hint={current === LEGACY_PRESET ? `${t("notifications.events.hint")} ${t("notifications.preset.legacyNote")}` : t("notifications.events.hint")}
      actions={view ? <SettingsGroup agents="none" source="host"><Segmented value={current} options={options} label={t("notifications.preset")} onChange={(id) => pickable(id) && send("events.preset", id, { events: { preset: id } })} /></SettingsGroup> : undefined}
    >
      {!view && <Loading rows={4} />}
      {view && events.length === 0 && <EmptyState>{t("notifications.events.none")}</EmptyState>}
      {view &&
        groups.map((g, i) => (
          // 主人通知 is a deep-link target (the owner_notify card's 「这些消息怎么提醒你」).
          <div key={g} id={g === "ownerNotify" ? settingsAnchorId(OWNER_NOTIFY_LEVELS_ANCHOR) : undefined}>
            <GroupBand group={g} first={i === 0} />
            {g === "ownerNotify" && <OwnerNotifyColumns />}
            {events
              .filter((e) => eventGroup(e) === g)
              .map((e) => (
                <EventRow key={e.id} event={e} locale={locale} levels={levels} level={shownLevel(pending, view, e)} resetting={pending[`ev:${e.id}`] === null} onLevel={onLevel} recommended={recommendedLevel(view, e.id)} />
              ))}
          </div>
        ))}
    </Section>
  );
}


type LevelOption = { value: NotificationLevel; label: string };

/** The four level choices, the same array while the locale stays (EventRow's memo compares it). */
function useLevelOptions(): LevelOption[] {
  const { t, locale } = useI18n();
  const memo = useRef<{ locale: string; t: unknown; options: LevelOption[] } | null>(null);
  if (!memo.current || memo.current.locale !== locale || memo.current.t !== t)
    memo.current = { locale, t, options: NOTIFICATION_LEVELS.map((l) => ({ value: l, label: t(`notifications.level.${l}`) })) };
  return memo.current.options;
}

type EventRowProps = {
  event: EventView;
  locale: string;
  levels: LevelOption[];
  level: NotificationLevel;
  resetting: boolean;
  onLevel(id: string, level: NotificationLevel | null): void;
  /** 回合完成: what the level does for this event (「当前效果：…」). */
  effect?: string;
  /** 回合完成 on its recommended row: the action that saves the level explicitly (uses the level's 通知方式). */
  useLevel?: string;
  /** The level the event preset recommends: picking it restores the recommendation (PATCH null), not an explicit level. */
  recommended?: NotificationLevel | null;
};

/** A new view (every answer is a whole one) re-renders only the rows whose event changed. */
const sameEvent = (a: EventRowProps, b: EventRowProps) =>
  a.locale === b.locale && a.levels === b.levels && a.level === b.level && a.resetting === b.resetting && a.onLevel === b.onLevel && a.effect === b.effect && a.useLevel === b.useLevel && a.recommended === b.recommended &&
  a.event.id === b.event.id && a.event.level === b.event.level && a.event.overridden === b.event.overridden && JSON.stringify([a.event.title, a.event.description]) === JSON.stringify([b.event.title, b.event.description]);

/** One event: a settings row whose ↺ (reset slot) drops the override, like every defaultable row. */
const EventRow = memo(function EventRow({ event, locale, levels, level, resetting, onLevel, effect, useLevel, recommended }: EventRowProps) {
  const { t } = useI18n();
  const terms = resolveTerms(useTermOverrides(), locale as TermLocale);
  // Known ids carry our own title and one-line description (owner 2026-10-19); others keep cutex's.
  const known = event.id in KNOWN_EVENTS;
  const title = known ? knownEventTitle(t, event.id)! : retermDaemonText(localText(event.title, locale), terms, locale as TermLocale) || event.id;
  const description = known ? t(`notifications.ev.${event.id}.desc` as MessageKey) : retermDaemonText(localText(event.description, locale), terms, locale as TermLocale);
  const hint = effect ? (
    <>
      {description && <span className="block">{description}</span>}
      <span className="block" data-event-effect={event.id}>
        {effect}
        {useLevel && <HintAction onClick={() => onLevel(event.id, level)}>{useLevel}</HintAction>}
      </span>
    </>
  ) : (
    description || undefined
  );
  return (
    <SettingRow
      anchorId={settingsAnchorId(eventAnchor(event.id))}
      agents="none"
      source="host"
      label={
        <span className="flex items-center gap-1.5" title={`${event.id}${description ? ` — ${description}` : ""}`}>
          <span className="truncate">{title}</span>
        </span>
      }
      hint={hint}
      reset={<ResetButton title={t("notifications.events.reset")} disabled={resetting || !event.overridden} onClick={() => onLevel(event.id, null)} />}
    >
      <Segmented accent value={level} options={levels} label={title} onChange={(next) => onLevel(event.id, recommended !== undefined && next === recommended ? null : next)} />
    </SettingRow>
  );
}, sameEvent);

// ---------- 3 本设备 ----------

function DeviceSection() {
  const { t } = useI18n();
  const off = useDeviceOff();
  const { quotaRunOutAlert } = useUiPrefs();
  const items = useSlot("notify.method");
  const [, rerender] = useState(0);
  const desktop = items.find((e) => e.item.method === "desktop")?.item;
  const permission = desktop?.available() ?? "unsupported";
  const text = { title: t("notifications.test.title"), body: t("notifications.test.body") };
  return (
    <Section
      id={settingsAnchorId("device")}
      title={t("notifications.device.title")}
      hint={t("notifications.device.hint")}

      actions={items.map(({ item }) => {
        // A test that cannot run says why on the button (ReasonButton, audit P1-12), never a silent grey.
        const reason = deviceTestReason(t, item.available(), !!off[item.method]);
        return (
          <ReasonButton key={item.id} className={btn()} reason={reason} data-notify-test={item.method} onClick={() => testMethod(item.method, text)}>
            {t(`notifications.device.test.${item.method}` as MessageKey)}
          </ReasonButton>
        );
      })}
    >
      <SettingRow readOnly={permission !== "needsPermission" || !desktop?.requestPermission} label={t("notifications.device.permission")} agents="none" source="local">
        <span className={`text-xs ${permission === "ok" ? "text-muted" : "text-warn"}`}>{t(`notifications.device.${permission}` as MessageKey)}</span>
        {permission === "needsPermission" && desktop?.requestPermission && (
          <Button onClick={() => void desktop.requestPermission?.().finally(() => rerender((n) => n + 1))}>{t("notifications.device.allow")}</Button>
        )}
      </SettingRow>
      {items.map(({ item }) => {
        const available = item.available();
        return (
          <SettingRow readOnly={available === "unsupported"} key={item.id} label={t(item.titleKey)} agents="none" source="local">
            {available === "unsupported" ? (
              <span className="text-xs text-subtle">{t("notifications.device.unsupported")}</span>
            ) : (
              <Toggle checked={!off[item.method]} label={t(item.titleKey)} onChange={(v) => void setDeviceOff(item.method, !v)} />
            )}
          </SettingRow>
        );
      })}
      <AlertDisplayRow />
      {/* The composer's quota popover keeps its own switch: the same preference (UiPrefs.quotaRunOutAlert). */}
      <SettingRow anchorId={settingsAnchorId("quota-alert")} label={t("notifications.device.quota")} info={t("notifications.device.quota.info")} agents="none" source="local">
        <Toggle checked={quotaRunOutAlert} label={t("notifications.device.quota")} onChange={(v) => setUiPref("quotaRunOutAlert", v)} />
      </SettingRow>
    </Section>
  );
}

/** The matrix's ⓘ: where each desktop method shows, and the Windows setting Do Not Disturb needs. */
function matrixInfo(t: (k: MessageKey) => string): string {
  return bridge.platform === "win32" ? `${t("notifications.matrix.info")} ${t("notifications.matrix.infoWindows")}` : t("notifications.matrix.info");
}

/** 置顶提醒窗位置 (this device, main stores it): follow the window in use, the primary display, or one listed display. */
function AlertDisplayRow() {
  const { t } = useI18n();
  const shell = bridge.shell;
  const [data, setData] = useState<{ displays: DisplayInfo[]; pref: AlertDisplayPref } | null>(null);
  useEffect(() => {
    let live = true;
    void shell?.alertDisplays?.().then((d) => live && setData(d), () => {});
    return () => {
      live = false;
    };
  }, [shell]);
  if (!shell?.alertDisplays || !shell.setAlertDisplay || !data) return null;
  const words = {
    numbered: t("notifications.device.alertDisplay.numbered"),
    portrait: t("notifications.device.alertDisplay.portrait"),
    landscape: t("notifications.device.alertDisplay.landscape"),
    primary: t("notifications.device.alertDisplay.isPrimary"),
  };
  const picked = selectedOption(data.pref, data.displays);
  const options = [
    { value: "follow", label: t("notifications.device.alertDisplay.follow") },
    { value: "primary", label: t("notifications.device.alertDisplay.primary") },
    ...data.displays.map((d, i) => ({ value: displayOptionValue(d), label: displayText(d, i, words) })),
    ...(picked === null && data.pref.mode === "display"
      ? [{ value: "missing", label: t("notifications.device.alertDisplay.missing", { name: data.pref.label || words.numbered.replace("{n}", "?") } as never), disabled: true }]
      : []),
  ];
  const label = t("notifications.device.alertDisplay");
  return (
    <SettingRow label={label} info={t("notifications.device.alertDisplay.info")} agents="none" source="local">
      <Select
        value={picked ?? "missing"}
        label={label}
        // Display names with resolution and orientation: wider than a generic select (the full text is its tooltip).
        width="w-80"
        options={options}
        onChange={(value) => {
          const pref = prefOfOption(value, data.displays);
          if (!pref) return;
          void shell.setAlertDisplay?.(pref).then((state) => setData({ displays: data.displays, pref: state.prefs.ownerAlertDisplay ?? { mode: "follow" } }), () => {});
        }}
      />
    </SettingRow>
  );
}

// ---------- 4 新智能体的提醒 ----------

/** The level a new agent starts with (`newSessionNotification`), worded like the title-bar bell. */
export function NewAgentSection() {
  const { t } = useI18n();
  const { settings, patch } = useGlobalSettings();
  if (!settings?.newSessionNotification) return null;
  return (
    <Section id={settingsAnchorId("newAgentLevel")} title={t("agent-config.defaults.notification")} hint={t("agent-config.defaults.notificationHint")} >
      <SettingRow label={t("notify.newAgentLevel")} agents="none" source="host">
        <Segmented
          value={settings.newSessionNotification}
          label={t("notify.newAgentLevel")}
          options={AGENT_LEVELS.map((v) => ({ value: v, label: t(`notify.lvl.${v}`) }))}
          onChange={(v) => void patch({ newSessionNotification: v })}
        />
      </SettingRow>
    </Section>
  );
}

// ---------- 5 按项目通知 (hidden for now: a sub-page later, owner 2026-10-19) ----------

export function MuteSection({ levels }: { levels: TargetLevels }) {
  const { t } = useI18n();
  const { view } = levels;
  const hostId = useTargetHostId();
  const projects = useTargetSidebar()?.projects?.projects ?? [];
  const icons = useProjectIcons();
  const overrides = view?.settings.projectOverrides ?? {};
  const row = (id: string, title: string, leading: React.ReactNode) => (
    <SettingsGroup key={id} agents="none" source="host"><ListRow leading={leading} title={title} actions={<Toggle label={title} disabled={!view} checked={overrides[id] !== "mute"} onChange={() => void levels.patch(projectMutePatch(view, id)).catch(() => {})} />} /></SettingsGroup>
  );
  return (
    <Section id={settingsAnchorId("mute")} title={t("notifications.mute.title")} hint={t("notifications.mute.hint")} >
      {projects.map((p) =>
        row(
          p.project_id,
          p.presentation.display_name || p.project_id,
          <ProjectBadge icon={projectIcon(icons, hostId, p.project_id)} badge={p.presentation.badge_label || (p.presentation.display_name || p.project_id).slice(0, 1)} color={p.presentation.color} />,
        ),
      )}
      {row(INDEPENDENT_PROJECT, t("sidebar.independent"), <span className="h-4 w-4 shrink-0 rounded border border-dashed border-subtle/60" />)}
    </Section>
  );
}

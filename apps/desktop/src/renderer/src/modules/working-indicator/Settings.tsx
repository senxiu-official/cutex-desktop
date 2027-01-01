// 模块 → 工作中提示 → 设置 (owner 2026-12-15): the lines (one per line; empty = the presets), when they change (每个回合一条 /
// 每步换一条, then in order or at random), the animation (流光 by default), the status beside the line (shown, after or
// before, 工作中 alone or not) and a live preview that steps through a few statuses. This device only (module prefs).
import { useI18n } from "../../i18n";
import { btn } from "../../components/Button";
import { Section, Segmented, SettingRow, Toggle } from "../../components/settings/Form";
import { settingsAnchorId } from "../../lib/settingsNav";
import { WorkingIndicatorView } from "./Indicator";
import { INDICATOR_CHANGES, INDICATOR_ORDERS, INDICATOR_STYLES, MAX_TEXT_LENGTH, parseLines, PRESET_KEYS, STATUS_POSITIONS, useIndicatorSettings, useTicker, type IndicatorChange, type IndicatorOrder, type IndicatorStyle, type StatusPosition } from "./model";

const CHANGE_LABEL = { turn: "working-indicator.change.turn", step: "working-indicator.change.step" } as const satisfies Record<IndicatorChange, string>;
const ORDER_LABEL = { random: "working-indicator.order.random", sequential: "working-indicator.order.sequential" } as const satisfies Record<IndicatorOrder, string>;
const POSITION_LABEL = { after: "working-indicator.position.after", before: "working-indicator.position.before" } as const satisfies Record<StatusPosition, string>;
/** The preview's steps: a few statuses taking turns (so 每步换一条 shows), then 工作中 alone. */
const PREVIEW_STEPS = ["turn.activity.command", "turn.activity.reasoning", "turn.activity.editing", null] as const;
const PREVIEW_STEP_MS = 2500;
const STYLE_LABEL = { shimmer: "working-indicator.style.shimmer", dots: "working-indicator.style.dots", blink: "working-indicator.style.blink", spinner: "working-indicator.style.spinner" } as const satisfies Record<IndicatorStyle, string>;

const FIELD = "w-full min-w-0 rounded-md border border-border bg-background px-2 py-1 text-sm outline-none focus:border-accent";

export function WorkingIndicatorSettingsPage() {
  const { t } = useI18n();
  const [settings, set] = useIndicatorSettings();
  const presets = PRESET_KEYS.map((k) => t(k));
  const own = parseLines(settings.lines);
  // Adds the presets not already there, after the owner's own lines (never replaces them).
  const addPresets = () => {
    const missing = presets.filter((p) => !own.includes(p));
    set({ lines: [...own, ...missing].join("\n") });
  };
  return (
    <>
      <Section id={settingsAnchorId("working-indicator-text")} title={t("working-indicator.text")} info={t("working-indicator.textInfo")}>
        <SettingRow agents="none" source="local" label={t("working-indicator.lines")} info={t("working-indicator.linesInfo")}>
          <div className="flex w-full min-w-0 flex-col gap-1.5 sm:w-80">
            <textarea
              className={`${FIELD} min-h-[7rem] text-xs`}
              value={settings.lines}
              maxLength={MAX_TEXT_LENGTH}
              placeholder={presets.join("\n")}
              aria-label={t("working-indicator.lines")}
              data-working-lines=""
              onChange={(e) => set({ lines: e.target.value })}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-caption text-subtle">{own.length ? t("working-indicator.count", { n: own.length }) : t("working-indicator.usingPresets")}</span>
              <button type="button" className={btn({ size: "sm" })} onClick={addPresets} data-working-add-presets="">{t("working-indicator.addPresets")}</button>
            </div>
          </div>
        </SettingRow>
        <SettingRow agents="none" source="local" label={t("working-indicator.change")} info={t("working-indicator.changeInfo")}>
          <Segmented
            label={t("working-indicator.change")}
            value={settings.change}
            options={INDICATOR_CHANGES.map((c) => ({ value: c, label: t(CHANGE_LABEL[c]) }))}
            onChange={(v) => set({ change: v })}
          />
        </SettingRow>
        {settings.change === "step" && (
          <SettingRow agents="none" source="local" label={t("working-indicator.order")}>
            <Segmented
              label={t("working-indicator.order")}
              value={settings.order}
              options={INDICATOR_ORDERS.map((o) => ({ value: o, label: t(ORDER_LABEL[o]) }))}
              onChange={(v) => set({ order: v })}
            />
          </SettingRow>
        )}
      </Section>
      <Section id={settingsAnchorId("working-indicator-look")} title={t("working-indicator.look")} info={t("working-indicator.lookInfo")}>
        <SettingRow agents="none" source="local" label={t("working-indicator.style")}>
          <Segmented
            label={t("working-indicator.style")}
            value={settings.style}
            wrap
            options={INDICATOR_STYLES.map((s) => ({ value: s, label: t(STYLE_LABEL[s]) }))}
            onChange={(v) => set({ style: v })}
          />
        </SettingRow>
        <SettingRow agents="none" source="local" label={t("working-indicator.subtitle")} info={t("working-indicator.subtitleInfo")}>
          <Toggle label={t("working-indicator.subtitle")} checked={settings.subtitle} onChange={(v) => set({ subtitle: v })} />
        </SettingRow>
        {settings.subtitle && (
          <>
            <SettingRow agents="none" source="local" label={t("working-indicator.position")} info={t("working-indicator.positionInfo")}>
              <Segmented
                label={t("working-indicator.position")}
                value={settings.position}
                options={STATUS_POSITIONS.map((v) => ({ value: v, label: t(POSITION_LABEL[v]) }))}
                onChange={(v) => set({ position: v })}
              />
            </SettingRow>
            <SettingRow agents="none" source="local" label={t("working-indicator.showGeneric")} info={t("working-indicator.showGenericInfo")}>
              <Toggle label={t("working-indicator.showGeneric")} checked={settings.showGeneric} onChange={(v) => set({ showGeneric: v })} />
            </SettingRow>
          </>
        )}
        <SettingRow agents="none" source="local" label={t("working-indicator.preview")}>
          <div className="flex h-8 min-w-0 items-center rounded-md border border-border bg-background px-3" data-working-preview="">
            <Preview />
          </div>
        </SettingRow>
      </Section>
    </>
  );
}

/** The preview: this page's settings over a few statuses taking turns (a step each), then 工作中 alone. */
function Preview() {
  const { t } = useI18n();
  const [settings] = useIndicatorSettings();
  const tick = useTicker(PREVIEW_STEP_MS, true);
  const step = PREVIEW_STEPS[tick % PREVIEW_STEPS.length]!;
  return <WorkingIndicatorView key={`${settings.style}\u0000${settings.change}\u0000${settings.order}\u0000${settings.lines}`} phrase={t("turn.activity.working")} detail={step ? t(step) : null} step={String(tick)} settings={settings} />;
}

// 编辑主页 → 组件外观与颜色 (owner 2026-12-02, ./ink): the card widgets' look by default (卡片 / 无底色), the text colour
// (自动 / 浅色 / 深色 / 自定义, which starts from the colour 自动 shows now; a hex field and the system colour well, as the
// browser identity's custom colour) and the accent of big numbers and titles; each widget may override them in its own
// settings (WidgetInkSettings). The explanations are in the (i).
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n, type MessageKey } from "../../i18n";
import { InfoTip, Segmented } from "../../components/settings/Form";
import { inkHex, INK_MODES, WIDGET_LOOKS, type DeskInk, type InkMode, type WidgetInkPref, type WidgetLook } from "./ink";
import { currentInkColor } from "./deskInk";
import { ColorChoices } from "../../components/ColorChoices";
import { ColorPopover, NO_COLOR } from "../../components/ColorPopover";
import { useColorScheme } from "./deskEnv";

function HexField({ value, onChange, testId }: { value: string | null; onChange(hex: string): void; testId: string }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState((value ?? "").toUpperCase());
  useEffect(() => setDraft((value ?? "").toUpperCase()), [value]);
  const type = (v: string) => {
    const next = (v.startsWith("#") ? v : `#${v}`).slice(0, 7).toUpperCase();
    setDraft(next);
    const hex = inkHex(next);
    if (hex) onChange(hex);
  };
  return (
    <span className="flex items-center gap-2" data-home-ink-hex={testId}>
      <input value={draft} maxLength={7} spellCheck={false} aria-label={t("home.ink.hex")} aria-invalid={!!draft && !inkHex(draft)} onChange={(e) => type(e.target.value)}
        className="w-[90px] rounded-md border border-border bg-background px-2 py-1 font-mono text-xs text-foreground outline-none focus:border-accent" />
      <span className="relative h-7 w-9 shrink-0 overflow-hidden rounded-md border border-border" style={{ background: value ?? "conic-gradient(from 0deg, #ef4444, #eab308, #22c55e, #06b6d4, #6366f1, #d946ef, #ef4444)" }}>
        {!value && <Icon name="color" size="xs" className="absolute inset-0 m-auto text-white drop-shadow" />}
        <input type="color" value={value ?? "#3b82f6"} aria-label={t("home.ink.pick")} title={t("home.ink.pick")} onChange={(e) => type(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </span>
    </span>
  );
}

function Row({ label, info, children, data }: { label: string; info?: string; children: ReactNode; data?: Record<string, string> }) {
  return (
    <div className="flex flex-col gap-1.5" {...data}>
      <span className="flex items-center gap-1 text-xs text-muted">
        {label}
        {info && <InfoTip>{info}</InfoTip>}
      </span>
      {children}
    </div>
  );
}

/**
 * An accent: `clearLabel` (what no accent means here: 不着色 / 跟随主页) first, then the shared colour range and a custom
 * colour (components/ColorChoices, as every other colour picker; owner 2026-12-03).
 */
function AccentField({ value, onChange, clearLabel }: { value: string | null; onChange(next: string | null): void; clearLabel: string }) {
  const { t } = useI18n();
  return (
    <ColorPopover color={value ?? NO_COLOR} label={t("home.ink.accent")} state={value ? undefined : clearLabel} data-home-ink-hex="accent">
      <ColorChoices value={value} fallback="#3b82f6" onChange={(hex) => onChange(hex)}
        leading={<button type="button" onClick={() => onChange(null)} aria-pressed={!value} title={clearLabel}
          className={`press flex h-6 items-center gap-1 rounded-full border border-border px-2 text-xs ${!value ? "ring-2 ring-foreground ring-offset-2 ring-offset-surface text-foreground" : "text-muted hover:text-foreground"}`}>
          <Icon name="close" size="xs" />{clearLabel}
        </button>} />
    </ColorPopover>
  );
}

/** 编辑主页 → 组件外观与文字颜色: the desktop's defaults (each widget may override them, WidgetInkSettings). */
export function InkSettings({ ink, onChange }: { ink: DeskInk; onChange(next: DeskInk): void }) {
  const { t } = useI18n();
  const theme = useColorScheme();
  return (
    <div className="flex flex-col gap-3" data-home-ink={ink.mode} data-home-look={ink.look}>
      <Row label={t("home.ink.look")} info={t("home.ink.lookInfo")}>
        <Segmented<WidgetLook> value={ink.look} label={t("home.ink.look")} onChange={(look) => onChange({ ...ink, look })} options={WIDGET_LOOKS.map((l) => ({ value: l, label: t(`home.ink.look.${l}` as MessageKey) }))} />
      </Row>
      <Row label={t("home.ink.text")} info={t("home.ink.info")}>
        <Segmented<InkMode>
          value={ink.mode}
          label={t("home.ink")}
          onChange={(mode) => onChange({ ...ink, mode, color: mode === "custom" ? (ink.color ?? currentInkColor(theme)) : ink.color })}
          options={INK_MODES.map((m) => ({ value: m, label: t(`home.ink.${m}` as MessageKey) }))}
        />
        {ink.mode === "custom" && <HexField value={ink.color} onChange={(color) => onChange({ ...ink, mode: "custom", color })} testId="color" />}
      </Row>
      <Row label={t("home.ink.accent")} info={t("home.ink.accentInfo")} data={{ "data-home-ink-accent": ink.accent ?? "" }}>
        <AccentField value={ink.accent} onChange={(accent) => onChange({ ...ink, accent })} clearLabel={t("home.ink.accentOff")} />
      </Row>
    </div>
  );
}

type Follow<T extends string> = T | "follow";

/**
 * One widget's own look and colours (its settings, owner 2026-12-02): 外观 (card widgets: 跟随桌面 / 卡片 / 无底色),
 * 文字颜色 (跟随桌面 / 自动 / 浅色 / 深色 / 自定义; only where it shows without a card) and 强调色 (empty: the desktop's).
 * `pref`: its own choices (prefOf); `card`: a card widget; `bare`: it shows without a card now.
 */
export function WidgetInkSettings({ pref, card, bare, desk, onChange }: { pref: WidgetInkPref; card: boolean; bare: boolean; desk: DeskInk; onChange(next: WidgetInkPref): void }) {
  const { t } = useI18n();
  const theme = useColorScheme();
  const follow = t("home.ink.follow");
  const set = (patch: Partial<WidgetInkPref>) => {
    const next: WidgetInkPref = { ...pref, ...patch };
    for (const k of Object.keys(next) as (keyof WidgetInkPref)[]) if (next[k] === undefined) delete next[k];
    onChange(next);
  };
  return (
    <div className="flex flex-col gap-3" data-home-widget-ink={pref.mode ?? "follow"} data-home-widget-look={pref.look ?? "follow"}>
      {card && (
        <Row label={t("home.ink.look")} info={t("home.ink.widgetLookInfo")}>
          <Segmented<Follow<WidgetLook>>
            value={pref.look ?? "follow"}
            label={t("home.ink.look")}
            onChange={(look) => set({ look: look === "follow" ? undefined : look })}
            options={[{ value: "follow", label: follow }, ...WIDGET_LOOKS.map((l) => ({ value: l, label: t(`home.ink.look.${l}` as MessageKey) }))]}
          />
        </Row>
      )}
      {bare && (
        <Row label={t("home.ink.text")} info={t("home.ink.widgetTextInfo")}>
          <Segmented<Follow<InkMode>>
            value={pref.mode ?? "follow"}
            label={t("home.ink.text")}
            onChange={(mode) =>
              set(mode === "follow" ? { mode: undefined, color: undefined } : { mode, color: mode === "custom" ? (pref.color ?? (desk.mode === "custom" && desk.color ? desk.color : currentInkColor(theme))) : undefined })
            }
            options={[{ value: "follow", label: follow }, ...INK_MODES.map((m) => ({ value: m, label: t(`home.ink.${m}` as MessageKey) }))]}
          />
          {pref.mode === "custom" && <HexField value={pref.color ?? null} onChange={(color) => set({ mode: "custom", color })} testId="color" />}
        </Row>
      )}
      <Row label={t("home.ink.accent")} info={t("home.ink.widgetAccentInfo")} data={{ "data-home-ink-accent": pref.accent ?? "" }}>
        <AccentField value={pref.accent ?? null} onChange={(accent) => set({ accent: accent ?? undefined })} clearLabel={follow} />
      </Row>
    </div>
  );
}

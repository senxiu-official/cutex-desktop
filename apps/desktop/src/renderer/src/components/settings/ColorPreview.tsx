// 设置 → 外观 → 颜色's live preview (owner 2026-11-28): the settings preview band (PreviewBand) with two small panes side
// by side, one in the light palette, one in the dark one, each with the 强调色 and 文字对比度 applied — the same few
// pieces of the app in both (a button, an agent with its state, a switch, a link, a selected row, a waiting tag), so a
// palette for the theme not shown now can be judged too. Pointing at a palette or an accent shows it in its pane before
// it is picked. The colours come from styles.css itself (lib/palettePreview).
import type { CSSProperties } from "react";
import { useI18n, type MessageKey } from "../../i18n";
import { accentValues, type AccentPref } from "../../lib/accent";
import { paletteVars, type PaletteScheme } from "../../lib/palettePreview";
import type { ContrastPref, DarkPalette, LightPalette } from "../../lib/theme";
import { PreviewBand } from "./PreviewBand";

function Pane({ scheme, palette, accent, contrast, current }: { scheme: PaletteScheme; palette: LightPalette | DarkPalette; accent: AccentPref; contrast: ContrastPref; current: boolean }) {
  const { t } = useI18n();
  const values = accentValues(accent);
  const style = {
    ...paletteVars(scheme, palette, contrast),
    "--accent-light": values.light,
    "--accent-dark": values.dark,
    "--on-accent": scheme === "light" ? values.onLight : values.onDark,
    colorScheme: scheme,
  } as CSSProperties;
  return (
    <div data-color-preview={scheme} data-color-preview-palette={palette} style={style} className="min-w-[15rem] flex-1 rounded-lg border border-card-border bg-win p-1.5 text-foreground">
      <div className="flex items-center gap-1.5 px-1 pb-1 text-caption/[inherit] text-muted">
        <span>{t(`appearance.accent.sample.${scheme}` as MessageKey)} · {t(`appearance.palette.${palette}` as MessageKey)}</span>
        {current && <span className="rounded-chip bg-surface-2 px-1 text-subtle">{t("appearance.colorPreview.now")}</span>}
        <span className="ml-auto font-mono text-subtle">{scheme === "light" ? values.light : values.dark}</span>
      </div>
      <div className="space-y-1.5 rounded-md border border-border bg-background p-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md border border-border bg-surface px-1.5 py-0.5">＋ {t("appearance.colorPreview.new")}</span>
          <span className="inline-flex items-center gap-1">
            <span className="flex h-4 w-4 items-center justify-center rounded border border-border bg-surface-2 text-caption leading-none font-medium text-muted">Ev</span>
            <span className="font-medium">Eva</span>
            <span className="rounded-chip bg-ok-soft px-1 text-ok-text">{t("appearance.colorPreview.running")}</span>
          </span>
          <span aria-hidden className="relative inline-block h-3.5 w-6 rounded-full bg-accent">
            <span className="absolute top-0.5 right-0.5 h-2.5 w-2.5 rounded-full bg-on-accent" />
          </span>
          <span className="font-medium text-accent">{t("appearance.accent.sample.link")}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-selected px-1.5 py-0.5 text-accent">{t("appearance.colorPreview.selected")}</span>
          <span className="rounded-chip bg-attention-soft px-1 text-warn-text">{t("appearance.colorPreview.waiting")}</span>
          <span className="text-muted">{t("appearance.colorPreview.muted")}</span>
          <span className="text-subtle">{t("appearance.colorPreview.subtle")}</span>
        </div>
      </div>
    </div>
  );
}

export function ColorPreview({ light, dark, accent, contrast, scheme }: { light: LightPalette; dark: DarkPalette; accent: AccentPref; contrast: ContrastPref; /** The theme the window shows now. */ scheme: PaletteScheme }) {
  const { t } = useI18n();
  return (
    <PreviewBand label={t("appearance.colorPreview.label")}>
      <div data-color-preview-band="" className="flex flex-wrap gap-2">
        <Pane scheme="light" palette={light} accent={accent} contrast={contrast} current={scheme === "light"} />
        <Pane scheme="dark" palette={dark} accent={accent} contrast={contrast} current={scheme === "dark"} />
      </div>
    </PreviewBand>
  );
}

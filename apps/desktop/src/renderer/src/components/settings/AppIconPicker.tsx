// 外观 → 应用图标 (owner 2026-11-28): every style as a tile (one radio group), a preview of the selected — or pointed-at —
// style at the sizes that matter (16 / 32 / 256 px, each from the file made for it), and where the change applies on
// this OS. lib/appIcon applies a pick in-app at once and hands it to main for the tray, windows and shortcuts.
import { useEffect, useState } from "react";
import { bridge } from "../../bridge";
import { DEFAULT_APP_ICON } from "../../../../shared/appIcons";
import { useI18n, type MessageKey } from "../../i18n";
import { APP_ICON_PREVIEW_SIZES, appIconLooks, applyAppIcon, useAppIcon, type AppIconLook } from "../../lib/appIcon";
import { radioKeyTarget, useRowA11y } from "../../lib/formA11y";
import { settingsAnchorId } from "../../lib/settingsNav";
import { settingsControlChanged } from "../../lib/settingsDrafts";
import { useAppearanceSelection } from "../../lib/useAppearanceSelection";
import { ResetButton, Section, SettingRow } from "./Form";

const RING = "outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-surface";

/** How many shortcuts main updated (Windows), from its state; null = none managed / not known. */
function useShortcutCount(id: string): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    void bridge?.shell?.state?.().then((s) => live && setCount(s?.appIcon?.shortcuts ?? null)).catch(() => {});
    return () => {
      live = false;
    };
  }, [id]);
  return count;
}

function IconTiles({ looks, value, onPick, onPoint, label }: { looks: readonly AppIconLook[]; value: string; onPick(id: string, el: HTMLElement): void; onPoint(id: string | null): void; label: string }) {
  const { locale } = useI18n();
  const aria = useRowA11y(label);
  const selected = Math.max(0, looks.findIndex((l) => l.id === value));
  return (
    // Compact (owner 2026-11-28): as many 4.5rem tiles as the card holds, the name only; the other language's name is the tooltip.
    <div role="radiogroup" {...aria} data-app-icon-picker="" className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-1" onMouseLeave={() => onPoint(null)}>
      {looks.map((look, i) => {
        const on = look.id === value;
        const name = look.label(locale);
        return (
          <button
            key={look.id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={name}
            title={look.subLabel(locale)}
            tabIndex={i === selected ? 0 : -1}
            data-app-icon-choice={look.id}
            onClick={(e) => onPick(look.id, e.currentTarget)}
            onMouseEnter={() => onPoint(look.id)}
            onFocus={() => onPoint(look.id)}
            onKeyDown={(e) => {
              const next = radioKeyTarget(e.key, i, looks.length);
              if (next === null) return;
              e.preventDefault();
              const el = e.currentTarget.parentElement?.children[next] as HTMLElement | undefined;
              el?.focus();
              if (el) onPick(looks[next]!.id, el);
            }}
            className={`press flex min-w-0 flex-col items-center gap-0.5 rounded-lg px-1 pt-1.5 pb-1 text-center ${on ? "bg-accent-soft ring-2 ring-accent" : "hover:bg-surface-2"} ${RING}`}
          >
            <img src={look.url(32)} srcSet={`${look.url(32)} 1x, ${look.url(48)} 1.5x, ${look.url(256)} 2x`} alt="" draggable={false} className="h-8 w-8 shrink-0 select-none" />
            <span className={`w-full truncate text-xs ${on ? "font-medium text-accent" : "text-foreground"}`}>{name}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The style at 256 / 32 / 16 px, each at its real size (256 shown at 64 px), on the page and on a dark ground. */
function IconPreview({ look }: { look: AppIconLook }) {
  const { t } = useI18n();
  return (
    <figure data-app-icon-preview={look.id} className="m-0">
      <div className="flex items-end gap-3 rounded-lg border border-border/60 bg-surface-2 px-3 py-2">
        {[...APP_ICON_PREVIEW_SIZES].reverse().map((size) => (
          <div key={size} className="flex flex-col items-center gap-1">
            <div className="flex items-end gap-1">
              <img src={look.url(size)} alt="" draggable={false} style={{ width: size === 256 ? 64 : size, height: size === 256 ? 64 : size }} className="select-none" />
              {size !== 256 && (
                <span className="flex items-center justify-center rounded bg-[#1c1c1e] p-0.5">
                  <img src={look.url(size)} alt="" draggable={false} style={{ width: size, height: size }} className="select-none" />
                </span>
              )}
            </div>
            <span className="text-caption/[inherit] text-subtle">{t("appearance.appIcon.size", { n: size })}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

export function AppIconSection() {
  const { t, locale } = useI18n();
  const looks = appIconLooks();
  const { choose, status } = useAppearanceSelection();
  const value = useAppIcon();
  const [pointed, setPointed] = useState<string | null>(null);
  const shortcuts = useShortcutCount(value);
  const platform = bridge?.platform === "darwin" || bridge?.platform === "linux" ? bridge.platform : "win32";
  const where = t(`appearance.appIcon.where.${platform}` as MessageKey);
  // One short line; where it applies (and why shortcuts may not change) is in the (i).
  // Linux: the app-menu entry (main/linuxDesktopEntry.ts) is the one 快捷方式 there.
  const managed = platform === "win32" || platform === "linux";
  const shortcutNote = !managed ? null : shortcuts === null ? t("appearance.appIcon.noShortcuts") : platform === "linux" ? t("appearance.appIcon.menuEntries", { n: shortcuts }) : t("appearance.appIcon.shortcuts", { n: shortcuts });
  const info = [where, managed && shortcuts === null ? t("appearance.appIcon.noShortcutsInfo") : null, t("appearance.appIcon.syncInfo")].filter(Boolean).join(" ");
  const shown = looks.find((l) => l.id === (pointed ?? value)) ?? looks[0]!;
  return (
    <Section id={settingsAnchorId("app-icon")} title={t("appearance.appIcon")} hint={t("appearance.appIconHint")}>
      {/* The tiles need the card's width: a row with no control, the tiles under its label (a picture picker). */}
      <SettingRow
        agents="none"
        source="local"
        label={t("appearance.appIcon.style")}
        hint={shortcutNote ? `${t("appearance.appIcon.applies")} · ${shortcutNote}` : t("appearance.appIcon.applies")}
        info={info}
        reset={<ResetButton disabled={value === DEFAULT_APP_ICON && !status} onClick={() => choose(null, () => applyAppIcon(DEFAULT_APP_ICON))} />}
        sample={<IconTiles looks={looks} value={value} label={t("appearance.appIcon.style")} onPoint={setPointed} onPick={(id, el) => choose(id === DEFAULT_APP_ICON ? null : id, () => settingsControlChanged(el, applyAppIcon(id)))} />}
      />
      {status && <span role="status" className="block text-caption text-subtle">{status}</span>}
      <SettingRow agents="none" source="local" readOnly label={t("appearance.appIcon.previewTitle")} hint={shown.label(locale)}>
        <IconPreview look={shown} />
      </SettingRow>
    </Section>
  );
}

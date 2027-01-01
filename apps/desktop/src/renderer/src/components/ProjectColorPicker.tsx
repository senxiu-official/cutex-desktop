// Project colour swatches (projects page 新建 / 设置, the icon popover, new-agent「新项目…」): cutex's six named colours,
// then the shared colour range and a custom colour (components/ColorChoices; owner 2026-12-03: one range everywhere).
// The hex part needs `project-color-hex` (r318, `hex`); a host without it is offered the six names, the reason in (i).
// With `preview`, the badge as the sidebar / projects page and an avatar's project mark show it, in the colour under
// the pointer before it is chosen.
import { PROJECT_PALETTE } from "../lib/projectCreate";
import { projectColor } from "../lib/sidebar";
import { sameProjectColor } from "../lib/projectColors";
import { projectMarkText } from "../lib/projectMark";
import { ProjectMarkChip } from "./ProjectMarkChip";
import type { ProjectIconChoice } from "../lib/projectIcons";
import { useState, type CSSProperties } from "react";
import { useI18n } from "../i18n";
import { ProjectBadge } from "./ProjectBadge";
import { ColorChoices, Swatch, SWATCH, SWATCH_RING, SwatchGrid } from "./ColorChoices";
import { ColorPopover } from "./ColorPopover";
import { InfoTip } from "./settings/Form";

/** The hex colours cutex's named project colours are drawn in (not repeated among the shared swatches). */
const NAMED_HEXES = PROJECT_PALETTE.map((c) => projectColor(c));

/** `hex`: the project's host has `project-color-hex` (lib/projectColors PROJECT_COLOR_HEX_FEATURE). */
export function ProjectColorPicker({ value, onChange, hex, disabled = false, preview }: { value: string; onChange(c: string): void; hex: boolean; disabled?: boolean; preview?: { badge: string; icon?: ProjectIconChoice | null } }) {
  const { t } = useI18n();
  const [hover, setHover] = useState<string | null>(null);
  const shown = hover ?? value;
  const named = (c: (typeof PROJECT_PALETTE)[number]) => <Swatch key={c} color={projectColor(c)} selected={sameProjectColor(value, c)} label={t(`projects.iconColor.${c}`)} title={t(`projects.iconColor.${c}`)} disabled={disabled} onClick={() => onChange(c)}
    onPointerEnter={() => setHover(c)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(c)} onBlur={() => setHover(null)}
    aria-pressed={sameProjectColor(value, c)} data-project-named-color={c} />;
  return (
    <div data-project-color-picker className="flex min-w-0 flex-col gap-2">
      {preview && <ColorPreview badge={preview.badge} icon={preview.icon ?? null} color={shown} />}
      {hex ? (
        <ColorChoices value={value.startsWith("#") ? value : null} hide={NAMED_HEXES} disabled={disabled} fallback={projectColor(value)}
          presets={PROJECT_PALETTE.map(named)} onPreview={setHover} onChange={(c) => onChange(c.toUpperCase())} />
      ) : (
        <SwatchGrid data-project-named-only="">
          {PROJECT_PALETTE.map(named)}
          {/* A colour set elsewhere stays shown (selected) until one of the six replaces it. */}
          {value.startsWith("#") && <span role="img" aria-label={value} data-tip={value} data-project-current-color={value}
            className={`${SWATCH} border border-foreground/20 ${SWATCH_RING}`} style={{ background: projectColor(value) }} />}
          <span className="flex h-6 w-6 items-center justify-center"><InfoTip>{t("projects.color.namedOnly")}</InfoTip></span>
        </SwatchGrid>
      )}
    </div>
  );
}

/** The same picker behind the project's colour as a button (components/ColorPopover): a form row (owner 2026-12-29). */
export function ProjectColorButton(props: Parameters<typeof ProjectColorPicker>[0]) {
  const { t } = useI18n();
  const named = PROJECT_PALETTE.find((c) => sameProjectColor(props.value, c));
  return (
    <ColorPopover color={projectColor(props.value)} label={t("projects.color")} state={named && t(`projects.iconColor.${named}`)} disabled={props.disabled} data-project-color-button="">
      <ProjectColorPicker {...props} />
    </ColorPopover>
  );
}

/** The badge where it shows: the projects page (lg), the sidebar's project header (sm) and an avatar's project mark. */
function ColorPreview({ badge, icon, color }: { badge: string; icon: ProjectIconChoice | null; color: string }) {
  const { t } = useI18n();
  const hex = projectColor(color);
  return (
    <div className="flex items-center gap-3 rounded-md border border-border/60 bg-surface-2/50 px-2.5 py-1.5" data-project-color-preview={hex}>
      <span className="text-caption text-subtle">{t("projects.color.preview")}</span>
      <ProjectBadge icon={icon} badge={badge} color={color} size="lg" />
      <ProjectBadge icon={icon} badge={badge} color={color} size="sm" />
      {/* The avatar's mark chip itself, as on a 44 px avatar, in the flow. */}
      <span data-project-color-mark className="flex" style={{ "--avatar-cut": "var(--surface-2)" } as CSSProperties}>
        <ProjectMarkChip inline size={44} mark={{ text: projectMarkText(icon, badge), color, icon: icon?.kind === "icon" ? icon : null }} />
      </span>
    </div>
  );
}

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
import { ColorChoices } from "./ColorChoices";
import { InfoTip } from "./settings/Form";

/** The hex colours cutex's named project colours are drawn in (not repeated among the shared swatches). */
const NAMED_HEXES = PROJECT_PALETTE.map((c) => projectColor(c));

/** `hex`: the project's host has `project-color-hex` (lib/projectColors PROJECT_COLOR_HEX_FEATURE). */
export function ProjectColorPicker({ value, onChange, hex, disabled = false, preview }: { value: string; onChange(c: string): void; hex: boolean; disabled?: boolean; preview?: { badge: string; icon?: ProjectIconChoice | null } }) {
  const { t } = useI18n();
  const [hover, setHover] = useState<string | null>(null);
  const shown = hover ?? value;
  const named = (c: (typeof PROJECT_PALETTE)[number]) => <button key={c} type="button" disabled={disabled} onClick={() => onChange(c)}
    onPointerEnter={() => setHover(c)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(c)} onBlur={() => setHover(null)}
    title={t(`projects.iconColor.${c}`)} aria-label={t(`projects.iconColor.${c}`)} aria-pressed={sameProjectColor(value, c)} data-project-named-color={c}
    className={`h-5 w-5 shrink-0 rounded-full border border-foreground/20 disabled:opacity-50 ${sameProjectColor(value, c) ? "ring-2 ring-foreground ring-offset-2 ring-offset-surface" : ""}`}
    style={{ background: projectColor(c) }} />;
  return (
    <div data-project-color-picker className="flex min-w-0 flex-col gap-2">
      {preview && <ColorPreview badge={preview.badge} icon={preview.icon ?? null} color={shown} />}
      {hex ? (
        <ColorChoices value={value.startsWith("#") ? value : null} hide={NAMED_HEXES} disabled={disabled} fallback={projectColor(value)}
          leading={PROJECT_PALETTE.map(named)} onPreview={setHover} onChange={(c) => onChange(c.toUpperCase())} />
      ) : (
        <div className="flex flex-wrap items-center gap-2" data-project-named-only="">
          {PROJECT_PALETTE.map(named)}
          {/* A colour set elsewhere stays shown (selected) until one of the six replaces it. */}
          {value.startsWith("#") && <span role="img" aria-label={value} data-tip={value} data-project-current-color={value}
            className="h-5 w-5 shrink-0 rounded-full border border-foreground/20 ring-2 ring-foreground ring-offset-2 ring-offset-surface" style={{ background: projectColor(value) }} />}
          <InfoTip>{t("projects.color.namedOnly")}</InfoTip>
        </div>
      )}
    </div>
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

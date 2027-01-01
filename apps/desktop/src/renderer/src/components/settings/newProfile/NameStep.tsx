// 新建 Profile step ⑤: name and colour (自动 = cutex / the desktop pick by provider, as for any Profile
// without one; the shared range and a custom colour, as Profile → 外观), then the summary line with 取消 / 创建.
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { useI18n } from "../../../i18n";
import { inkOn, PROFILE_COLORS } from "../../../lib/profileLook";
import { Button, SettingRow, TextInput } from "../Form";
import { ColorChoices, SWATCH, SWATCH_RING } from "../../ColorChoices";
import { ColorPopover } from "../../ColorPopover";

function Swatch({ color, selected, title, onClick, children }: { color: string; selected: boolean; title: string; onClick(): void; children?: ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={selected}
      onClick={onClick}
      className={`${SWATCH} flex items-center justify-center border border-foreground/20 outline-none focus-visible:outline-2 focus-visible:outline-offset-[5px] focus-visible:outline-accent ${selected ? SWATCH_RING : "hover:brightness-110"}`}
      style={{ background: color, color: inkOn(color) }}
    >
      {children ?? (selected && <Check size={14} strokeWidth={2.5} />)}
    </button>
  );
}

/** `showColor` false: the short form (开始使用) leaves the colour at 自动 (changed later in Profile → 外观). */
export function NameStep({ name, onName, color, onColor, placeholder, showColor = true }: { name: string; onName(v: string): void; color: string | null; onColor(v: string | null): void; placeholder: string; showColor?: boolean }) {
  const { t } = useI18n();
  return (
    <>
      <SettingRow agents="none" source="host" label={t("newProfile.name.label")}>
        <TextInput label={t("newProfile.name.label")} value={name} onChange={onName} placeholder={placeholder} />
      </SettingRow>
      {showColor && <SettingRow agents="none" source="host" label={t("newProfile.color.label")}>
        {/* The same range as Profile → 外观 (components/ColorChoices): 自动, the shared swatches, a custom colour. */}
        <ColorPopover color={color ?? "var(--surface-2)"} label={t("newProfile.color.label")} state={color === null ? t("newProfile.color.auto") : undefined}
          mark={color === null && <span className="text-caption font-semibold text-muted">A</span>} data-new-profile-color="">
          <ColorChoices value={color} fallback={PROFILE_COLORS[0]} onChange={(c) => onColor(c)}
            presets={<Swatch color="var(--surface-2)" selected={color === null} title={t("newProfile.color.auto")} onClick={() => onColor(null)}>
              <span className="text-caption font-semibold text-muted">A</span>
            </Swatch>} />
        </ColorPopover>
      </SettingRow>}
    </>
  );
}

export function SummaryLine({ text, onCancel, onCreate, saving, cancelLabel }: { text: string; onCancel(): void; onCreate(): void; saving: boolean; cancelLabel: string }) {
  const { t } = useI18n();
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2.5 border-t border-border pt-3">
      <p className="min-w-64 flex-1 text-sm font-medium" data-new-profile-summary="">
        {text}
      </p>
      <Button onClick={onCancel}>{cancelLabel}</Button>
      <Button primary disabled={saving} onClick={onCreate}>
        {t("newProfile.create")}
      </Button>
    </div>
  );
}

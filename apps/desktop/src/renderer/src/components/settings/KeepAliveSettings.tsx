// 后台页面保留 (Settings → 通用 → 性能, owner 2026-12-06; lib/keepAlivePolicy): one choice — 自动（按内存）/ 省内存 / 标准 /
// 宽松 — and a folded 自定义 with each class's pages and minutes, the heavy pages' shared memory, and how many 组件 may
// hold themselves loaded (sideKeepMounted, moved here from {{shelf}}). Each line shows what is kept now. Per device,
// applied at once; a line the owner never changed follows the tier.
import { useState } from "react";
import { useI18n } from "../../i18n";
import { KEEP_BUDGET_RANGE, KEEP_CLASSES, KEEP_PAGE_RANGE, KEEP_TIERS, KEEP_TIER_PREFS, cleanKeepCustom, keepCustomized, type KeepClass, type KeepCustom, type KeepTierPref } from "../../lib/keepAlivePolicy";
import { keepAliveNow, useKeepAlive } from "../../lib/keepAliveState";
import { useKeepResident } from "../../lib/keepManaged";
import { setUiPref, useUiPrefs } from "../../lib/prefs";
import { clampSetting, KEEP_MOUNTED_DEFAULT, KEEP_MOUNTED_RANGE } from "../../lib/sideKeep";
import { Button, NumberField, ResetButton, Select, SettingRow } from "./Form";
import { SettingsDisclosureRow } from "./SettingsDisclosureRow";
import { idleChoices, keepClassKey, keepTierKey } from "./keepAliveText";

export function KeepAliveRows() {
  const { t } = useI18n();
  keepAliveNow();
  const ui = useUiPrefs();
  const { tier, policy } = useKeepAlive();
  const resident = useKeepResident();
  const [open, setOpen] = useState(false);
  const custom = ui.keepAliveCustom;
  const customized = keepCustomized(custom);
  const base = KEEP_TIERS[tier];
  const keepMounted = clampSetting(ui.sideKeepMounted, KEEP_MOUNTED_RANGE, KEEP_MOUNTED_DEFAULT);
  const tierLabel = (v: KeepTierPref) => (v === "auto" ? t("shell.keep.autoNow", { tier: t(keepTierKey(tier)) }) : t(keepTierKey(v)));
  const save = (next: KeepCustom) => setUiPref("keepAliveCustom", cleanKeepCustom(next));
  /** One class's override: a value equal to the tier's own is no override. */
  const setLine = (cls: KeepClass, patch: { pages?: number; idleMin?: number | null }) => {
    const line = { ...custom.classes?.[cls], ...patch };
    if (line.pages === base.classes[cls].pages) delete line.pages;
    if (line.idleMin !== undefined && line.idleMin === base.classes[cls].idleMin) delete line.idleMin;
    const classes = { ...custom.classes, [cls]: line };
    if (!Object.keys(line).length) delete classes[cls];
    save({ ...custom, classes });
  };
  const heavyMB = KEEP_CLASSES.filter((c) => c !== "native").reduce((n, c) => n + (resident[c]?.memoryMB ?? 0), 0);
  return (
    <>
      <SettingRow agents="none" source="local" label={t("shell.keep.title")} info={t("shell.keep.info")}>
        <span className="flex items-center gap-2">
          {customized && <span data-keep-customized="" className="shrink-0 rounded-chip bg-surface-2 px-1.5 text-caption text-muted">{t("shell.keep.customized")}</span>}
          <Select<KeepTierPref> label={t("shell.keep.title")} value={ui.keepAliveTier} options={KEEP_TIER_PREFS.map((v) => ({ value: v, label: tierLabel(v) }))} onChange={(v) => setUiPref("keepAliveTier", v)} />
        </span>
      </SettingRow>
      <SettingsDisclosureRow title={t("shell.keep.custom")} status={customized ? t("shell.keep.customized") : undefined} open={open} onOpenChange={setOpen}>
        <div data-keep-custom="" className="flex flex-col">
          {KEEP_CLASSES.map((cls) => {
            const line = policy.classes[cls], over = custom.classes?.[cls];
            const now = resident[cls];
            const idleOptions = idleChoices(line.idleMin, t);
            return (
              <SettingRow key={cls} agents="none" source="local" label={t(keepClassKey(cls))} hint={now?.pages ? (now.memoryMB ? t("shell.keep.residentMemory", { pages: now.pages, mb: Math.round(now.memoryMB) }) : t("shell.keep.resident", { pages: now.pages })) : t("shell.keep.residentNone")}
                reset={<ResetButton disabled={!over} onClick={() => setLine(cls, { pages: base.classes[cls].pages, idleMin: base.classes[cls].idleMin })} />}>
                <span data-keep-line={cls} className="flex items-center gap-2">
                  <NumberField label={t("shell.keep.pagesLabel", { kind: t(keepClassKey(cls)) })} value={line.pages} range={KEEP_PAGE_RANGE[cls]} unit={t("shell.keep.pages")} onCommit={(v) => v !== null && setLine(cls, { pages: v })} />
                  <Select<string> label={t("shell.keep.idleLabel", { kind: t(keepClassKey(cls)) })} value={line.idleMin === null ? "none" : String(line.idleMin)} options={idleOptions}
                    onChange={(v) => setLine(cls, { idleMin: v === "none" ? null : Number(v) })} />
                </span>
              </SettingRow>
            );
          })}
          <SettingRow agents="none" source="local" label={t("shell.keep.budget")} info={t("shell.keep.budgetInfo")} hint={heavyMB ? t("shell.keep.budgetUsed", { mb: Math.round(heavyMB) }) : undefined}
            reset={<ResetButton disabled={custom.budgetMB === undefined} onClick={() => { const { budgetMB: _drop, ...rest } = custom; save(rest); }} />}>
            <NumberField label={t("shell.keep.budget")} value={policy.budgetMB} range={KEEP_BUDGET_RANGE} step={128} unit="MiB" onCommit={(v) => v !== null && save(v === base.budgetMB ? (({ budgetMB: _drop, ...rest }) => rest)(custom) : { ...custom, budgetMB: v })} />
          </SettingRow>
          <SettingRow agents="none" source="local" label={t("shell.sides.keepMounted")} info={t("shell.sides.keepMountedHint")} reset={<ResetButton disabled={keepMounted === KEEP_MOUNTED_DEFAULT} onClick={() => setUiPref("sideKeepMounted", KEEP_MOUNTED_DEFAULT)} />}>
            <NumberField slider value={keepMounted} range={KEEP_MOUNTED_RANGE} unit={t("shell.sides.tabs")} onCommit={(v) => v !== null && setUiPref("sideKeepMounted", v)} />
          </SettingRow>
          <SettingRow agents="none" source="local" label={t("shell.keep.resetLabel")}>
            <Button disabled={!customized} onClick={() => save({})}>{t("shell.keep.reset")}</Button>
          </SettingRow>
        </div>
      </SettingsDisclosureRow>
    </>
  );
}


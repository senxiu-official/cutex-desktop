// 项目 › 设置's line for 构筑 (owner-approved design §1): the loadout is managed on its own page; this only points there.
import { Button } from "../../components/Button";
import { useI18n } from "../../i18n";
import { services } from "../app";
import type { ProjectTabProps } from "../slots";
import { useApp } from "../../store";
import { WORK_MODES_TAB } from "./ids";

export function WorkModesSettingsLink({ hostId, projectId }: ProjectTabProps) {
  const { t } = useI18n();
  const focus = useApp((s) => s.hosts?.active ?? "local");
  const open = () => services.ui.openPage("projects.page", { project: projectId, tab: WORK_MODES_TAB, ...(hostId === focus ? {} : { host: hostId }) });
  return (
    <section className="flex flex-wrap items-center gap-3 py-2" data-work-modes-settings-link="">
      <div className="min-w-0 flex-1">
        <div className="text-ui font-semibold">{t("work-modes.settingsLink.title")}</div>
        <p className="text-meta text-muted">{t("work-modes.settingsLink.text")}</p>
      </div>
      <Button size="sm" onClick={open}>{t("work-modes.settingsLink.open")}</Button>
    </section>
  );
}

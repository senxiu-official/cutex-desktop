// 恢复项目「X」 as a menu row (owner 2026-12-02): the agent menus while a project pause holds the member (instead of
// its own 继续 / 暂停, which change nothing the owner can see) and the sidebar project menu while the project is paused.
// Click twice; the tooltip says who paused the project (lib/projectPause run control, read once per pause).
import type { MessageKey } from "../i18n";
import { Icon } from "@cutex-desktop/ui-icons";
import type { MenuAction } from "./contextMenu";
import { pauserText, readRunControl, resumeProject, RUN_CONTROL_FEATURE, useRunControls } from "./projectPause";
import { featuresOf, useApp } from "../store";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function projectResumeItem(hostId: string, pause: { projectId: string; pauseId: string; name: string }, t: T): MenuAction {
  const supported = featuresOf(useApp.getState(), hostId).has(RUN_CONTROL_FEATURE);
  if (supported) readRunControl(hostId, pause.projectId, pause.pauseId);
  const control = useRunControls.getState().byKey[`${hostId}\n${pause.projectId}\n${pause.pauseId}`];
  const who = pauserText(control?.state === "ok" ? control.by : null, pause.name);
  if (!supported || (control?.state === "ok" && !control.resume)) {
    return { label: t("projectPause.resumeMenu", { project: pause.name }), icon: <Icon name="play" />, disabled: true, title: `${who}\n${t("projectPause.cannotResume", { project: pause.name })}`, onSelect: () => {} };
  }
  return {
    label: t("projectPause.resumeMenu", { project: pause.name }),
    icon: <Icon name="play" />,
    info: `${who}\n${t("projectPause.menuInfo")}`,
    armed: t("projectPause.resumeArmed", { project: pause.name }),
    armedTone: "accent",
    onSelect: () => void resumeProject(hostId, pause.projectId, pause.name, pause.pauseId),
  };
}

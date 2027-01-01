// 消息浮窗's card (module message-popout): in 会话, after 书签. Reuse the open popout (this device, default on) and where a
// popout opens (this device, main stores it: DesktopPrefs.messagePopoutDisplay). The display list and its wording are the
// 置顶提醒窗's picker's (modules/notifications AlertDisplayRow, shared/alertDisplay), plus 上次的位置.
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n";
import { bridge } from "../../bridge";
import { displayOptionValue, displayText, prefOfOption, selectedOption, type DisplayInfo } from "../../../../shared/alertDisplay";
import type { PopoutDisplayPref } from "../../../../shared/popoutDisplay";
import { Section, Select, SettingRow, Toggle } from "../../components/settings/Form";
import { setPopoutReuse, usePopoutReuse } from "../../lib/messagePopout";

export function MessagePopoutSettings() {
  const { t } = useI18n();
  const reuse = usePopoutReuse((s) => s.reuse);
  return (
    <Section title={t("message-popout.settings")}>
      <SettingRow agents="none" source="local" label={t("message-popout.reuse")} info={t("message-popout.reuse.info")}>
        <Toggle checked={reuse} onChange={setPopoutReuse} />
      </SettingRow>
      <PopoutDisplayRow />
    </Section>
  );
}

/** 浮窗位置: follow the window in use, the primary display, one listed display, or the last popout's place. */
function PopoutDisplayRow() {
  const { t } = useI18n();
  const shell = bridge.shell;
  const [data, setData] = useState<{ displays: DisplayInfo[]; pref: PopoutDisplayPref } | null>(null);
  useEffect(() => {
    let live = true;
    void shell?.popoutDisplays?.().then((d) => live && setData(d), () => {});
    return () => {
      live = false;
    };
  }, [shell]);
  if (!shell?.popoutDisplays || !shell.setPopoutDisplay || !data) return null;
  const words = {
    numbered: t("notifications.device.alertDisplay.numbered"),
    portrait: t("notifications.device.alertDisplay.portrait"),
    landscape: t("notifications.device.alertDisplay.landscape"),
    primary: t("notifications.device.alertDisplay.isPrimary"),
  };
  const picked = data.pref.mode === "last" ? "last" : selectedOption(data.pref, data.displays);
  const options = [
    { value: "follow", label: t("message-popout.display.follow") },
    { value: "primary", label: t("message-popout.display.primary") },
    ...data.displays.map((d, i) => ({ value: displayOptionValue(d), label: displayText(d, i, words) })),
    { value: "last", label: t("message-popout.display.last") },
    ...(picked === null && data.pref.mode === "display"
      ? [{ value: "missing", label: t("notifications.device.alertDisplay.missing", { name: data.pref.label || words.numbered.replace("{n}", "?") } as never), disabled: true }]
      : []),
  ];
  const label = t("message-popout.display");
  return (
    <SettingRow label={label} info={t("message-popout.display.info")} agents="none" source="local">
      <Select
        value={picked ?? "missing"}
        label={label}
        width="w-80"
        options={options}
        onChange={(value) => {
          const pref: PopoutDisplayPref | null = value === "last" ? { mode: "last" } : prefOfOption(value, data.displays);
          if (!pref) return;
          void shell.setPopoutDisplay?.(pref).then((state) => setData({ displays: data.displays, pref: state.prefs.messagePopoutDisplay ?? { mode: "follow" } }), () => {});
        }}
      />
    </SettingRow>
  );
}

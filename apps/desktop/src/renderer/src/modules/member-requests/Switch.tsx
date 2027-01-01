// 项目 › 设置 › 成员请示（试行）: the project's switch, kept on its host (`enabled` + a revision); only the owner changes it.
// The (i) says what it does. Offline or a refused read shows its raw code; a host without the capability never shows
// this part (the module's `requires`).
import { useState } from "react";
import { Section, SettingRow, Toggle } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { useHostData } from "../../lib/useHostScope";
import { memberRequestsErrorText } from "./errors";
import { showShelfToast } from "../../lib/shelves";
import type { ProjectTabProps } from "../slots";
import { setEnabled, useMemberRequests } from "./store";

export function MemberRequestsSwitch({ hostId, projectId }: ProjectTabProps) {
  const { t } = useI18n();
  const host = useHostData(hostId);
  const connected = host?.daemon.kind === "connected";
  const read = useMemberRequests(hostId, projectId, "pending", connected);
  const [busy, setBusy] = useState(false);
  const settings = read?.value?.settings ?? null;
  const code = !connected ? "offline" : read?.status === "error" ? read.code : !settings ? "loading" : null;
  const change = async (on: boolean) => {
    setBusy(true);
    const r = await setEnabled(hostId, projectId, on);
    setBusy(false);
    if (!r.ok) showShelfToast(t("member-requests.actionFailed", { message: memberRequestsErrorText(t, r.message, r.code) }));
  };
  const label = t("member-requests.switch.label");
  const hint = (
    <span className={code ? "font-mono" : ""} data-member-requests-switch={code ? "unknown" : settings!.enabled ? "on" : "off"}>
      {code ? t("member-requests.switch.unknown", { code }) : t(settings!.enabled ? "member-requests.switch.on" : "member-requests.switch.off")}
    </span>
  );
  return (
    <Section title={t("member-requests.switch.title")} info={t("member-requests.switch.info")} id="member-requests-switch">
      <SettingRow agents="now" source="host" label={label} hint={hint} readOnly={!!code}>
        {settings && !code && <Toggle label={label} checked={settings.enabled} disabled={busy} onChange={(on) => void change(on)} />}
      </SettingRow>
    </Section>
  );
}

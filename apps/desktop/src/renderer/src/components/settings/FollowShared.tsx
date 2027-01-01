// The host-wide Codex switch lives on MCP › 主机服务器. Plugins, skills and hooks link to the same setting.
import { useEffect, useState } from "react";
import type { GlobalSettings } from "../../../../shared/ipc";
import { useI18n } from "../../i18n";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useTargetApi } from "../../lib/targetHost";
import { useApp } from "../../store";
import { ErrorNote, LinkRow, Section, SettingRow, Toggle } from "./Form";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Hidden on a cutex whose settings do not carry the field. */
export function FollowSharedSection() {
  const api = useTargetApi();
  const { t } = useI18n();
  const [settings, setSettings] = useState<GlobalSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.getSettings().then(setSettings, () => setSettings(null));
  }, []);
  if (settings?.codexConfigFollowShared === undefined) return null;
  const patch = async (value: boolean) => {
    setBusy(true);
    setError(null);
    try {
      setSettings(await api.patchSettings({ codexConfigFollowShared: value }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section id={settingsAnchorId("sync")} title={t("codex-config.plugins.sync")}>
      <SettingRow agents="next" source="host" label={t("codex-config.plugins.follow")} hint={t("codex-config.plugins.followHint")}>
        <Toggle disabled={busy} checked={settings.codexConfigFollowShared} label={t("codex-config.plugins.follow")} onChange={(v) => void patch(v)} />
      </SettingRow>
      {error && <ErrorNote>{error}</ErrorNote>}
    </Section>
  );
}

/** Show the current state only if the host supports it. */
export function FollowSharedLink() {
  const api = useTargetApi();
  const { t } = useI18n();
  const openSettings = useApp((s) => s.openSettings);
  const [follow, setFollow] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    api.getSettings().then((s) => setFollow(s.codexConfigFollowShared), () => setFollow(undefined));
  }, []);
  if (follow === undefined) return null;
  return (
    <Section>
      <LinkRow agents="none" source="local"
        label={t("codex-config.plugins.follow")}
        hint={t(follow ? "codex-config.plugins.followOn" : "codex-config.plugins.followOff")}
        link={t("codex-config.plugins.followLink")}
        onClick={() => openSettings("mcp", { anchor: "sync" })}
      />
    </Section>
  );
}

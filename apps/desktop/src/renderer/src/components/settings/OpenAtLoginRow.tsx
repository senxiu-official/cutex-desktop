// 开机时自动打开 (owner 2026-12-11; shared/loginItem.ts): the system's login item for this install, read back from the
// system each time the page opens (not a saved value). 启动后最小化到托盘 only where there is a tray to open it from.
// A side instance / dev run / non-portable run shows the state but cannot change it; the hover says why.
import { useEffect, useState } from "react";
import type { LoginItemBlock, LoginItemState } from "../../../../shared/loginItem";
import { bridge } from "../../bridge";
import { hasMessage, useI18n, type MessageKey } from "../../i18n";
import { SettingRow, Toggle } from "./Form";

const BLOCK_KEYS: { [K in LoginItemBlock]: `shell.openAtLogin.block.${K}` } = {
  devRun: "shell.openAtLogin.block.devRun",
  sideInstance: "shell.openAtLogin.block.sideInstance",
  notPortable: "shell.openAtLogin.block.notPortable",
  runFromRelease: "shell.openAtLogin.block.runFromRelease",
  unsupportedPlatform: "shell.openAtLogin.block.unsupportedPlatform",
  unmanagedEntry: "shell.openAtLogin.block.unmanagedEntry",
  staleLauncher: "shell.openAtLogin.block.staleLauncher",
  otherInstallation: "shell.openAtLogin.block.otherInstallation",
};

export function OpenAtLoginRow({ trayAvailable }: { trayAvailable: boolean }) {
  const { t } = useI18n();
  const shell = bridge.shell;
  const [state, setState] = useState<LoginItemState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    shell?.loginItem?.().then(setState, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [shell]);
  if (!shell?.loginItem || (!state && !error)) return null;
  const block = state?.blocked === "otherInstallation" && !state.otherInstallationPath ? "unmanagedEntry" : state?.blocked;
  const blockKey = block && BLOCK_KEYS[block];
  const blockText = block ? (blockKey && hasMessage(blockKey)
    ? t(blockKey as MessageKey, block === "otherInstallation" ? { path: state!.otherInstallationPath! } : undefined)
    : t("shell.openAtLogin.block.other", { code: block })) : null;
  const change = (enabled: boolean, startHidden: boolean) => {
    setBusy(true);
    setError(null);
    shell.setLoginItem(enabled, startHidden).then(setState, async (e: unknown) => {
      // A system entry can change while this panel is open. Re-read its
      // blocking reason before showing an unlocalised IPC error.
      const latest = await shell.loginItem().catch(() => null);
      if (latest) setState(latest);
      if (!latest?.blocked) setError(e instanceof Error ? e.message : String(e));
    }).finally(() => setBusy(false));
  };
  const note = state?.disabledBySystem ? t("shell.openAtLogin.disabledBySystem") : state?.pointsElsewhere ? t("shell.openAtLogin.pointsElsewhere") : null;
  return (
    <>
      <SettingRow agents="none" source="local" label={t("shell.openAtLogin")} info={t("shell.openAtLogin.info")}
        hint={error ? <span className="text-danger">{t("shell.openAtLogin.failed", { error })}</span> : blockText ?? note ?? undefined}>
        <span title={blockText ?? undefined} data-open-at-login={state?.enabled ? "on" : "off"}>
          <Toggle checked={!!state?.enabled} disabled={busy || !state || !!state.blocked} reason={blockText} label={t("shell.openAtLogin")} onChange={(v) => change(v, v && !!state?.startHidden)} />
        </span>
      </SettingRow>
      {state?.enabled && trayAvailable && (
        <SettingRow agents="none" source="local" label={t("shell.openAtLogin.hidden")} info={t("shell.openAtLogin.hiddenInfo")}>
          <span title={blockText ?? undefined}>
            <Toggle checked={state.startHidden} disabled={busy || !!state.blocked} reason={blockText} label={t("shell.openAtLogin.hidden")} onChange={(v) => change(true, v)} />
          </span>
        </SettingRow>
      )}
    </>
  );
}

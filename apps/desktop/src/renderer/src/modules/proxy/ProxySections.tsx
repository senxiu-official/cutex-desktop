// Settings → 网络代理 (owner-approved proxy v1, docs/research/proxy-support-20261017.md Q8): this desktop's
// download proxy (desktop-prefs.json via main) and the picked host's cutex proxy (`/v2/settings.proxy`,
// cutex `proxy-modes`) side by side — two separate settings, never synced (cutex may be another machine).
// Neither touches the desktop's own connection to cutex, which always goes direct.
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { GlobalSettings, ShellState } from "../../../../shared/ipc";
import type { HostProxyMode, HostProxyView, UpdateProxyMode } from "../../../../shared/proxy";
import { bridge, cleanIpcMessage } from "../../bridge";
import { keyringUnavailableKey } from "../../lib/credentialFailure";
import { SettingsDevicePart, SettingsHostPart } from "../../components/SettingsHostFrame";
import { ProxyLink, ProxyLinks } from "../../components/settings/ProxyLinks";
import { useSettingsTarget } from "../../lib/settingsHost";
import { ProxyEditor } from "../../components/settings/ProxyEditor";
import { ErrorNote, Loading, Notice, Section } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { useHostPlatform } from "../../lib/codeBlockActions";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useTargetApi, useTargetHostId } from "../../lib/targetHost";
import { SettingsSections } from "../Outlet";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// The two editors already load the saved values. Report only a mode and a
// host id to the overview; never duplicate requests or display a draft URL.
type HostReading = { hostId: string; mode: HostProxyMode } | null;
const HostMode = createContext<(value: HostReading) => void>(() => {});
const DesktopMode = createContext<(value: UpdateProxyMode | null) => void>(() => {});

function ProxyRoutes({ host, desktop }: { host: HostReading; desktop: UpdateProxyMode | null }) {
  const { t } = useI18n();
  const target = useSettingsTarget();
  const [system, setSystem] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void bridge.browser?.systemProxy?.().then(value => { if (live) setSystem(value.enabled); }, () => {});
    return () => { live = false; };
  }, []);
  const mode = host?.hostId === target.hostId && target.available ? host.mode : null;
  const modeLabel = (value: HostProxyMode | UpdateProxyMode) =>
    t(value === "system" ? "proxy.mode.system" : value === "manual" ? "proxy.mode.manual" : "proxy.mode.none");
  const rows = [
    ["account", t("proxy.routes.accountUse"), t("proxy.routes.byAccount"), t("proxy.routes.accountInfo")],
    ["host", t("proxy.routes.hostUse"), mode && modeLabel(mode), t("proxy.routes.hostInfo")],
    ["desktop", t("proxy.routes.desktopUse"), desktop && modeLabel(desktop), t("proxy.routes.desktopInfo")],
    ["browser", t("proxy.routes.browserUse"), system == null ? null : t(system ? "proxy.routes.system" : "proxy.routes.direct"), t("proxy.routes.browserInfo")],
  ] as const;
  return <Section id={settingsAnchorId("proxy-routes")} title={t("proxy.routes.title")}>
    <table className="w-full table-fixed text-left text-ui">
      <tbody>
        {rows.map(([key, use, current, description]) => <tr key={key} className="border-b border-border/60 last:border-0">
          <th scope="row" className="w-1/3 py-2.5 pr-3 align-top font-medium">
            {use}
            {current && <span className="block text-xs font-normal text-muted">{current}</span>}
          </th>
          <td className="py-2.5 align-top">
            <div className="text-muted">{description}</div>
            <ProxyLink to={key} />
          </td>
        </tr>)}
      </tbody>
    </table>
    <p className="py-2 text-xs text-subtle">{t("proxy.routes.exceptions")}</p>
  </Section>;
}

/** 本设备 half, then the host half with the Settings host picker (like 浏览器 / 通知). */
export function ProxyPage() {
  const { t } = useI18n();
  useScrollToSettingsAnchor();
  const [host, setHost] = useState<HostReading>(null);
  const [desktop, setDesktop] = useState<UpdateProxyMode | null>(null);
  return (
    <>
      <ProxyRoutes host={host} desktop={desktop} />
      <DesktopMode value={setDesktop}>
        <SettingsDevicePart title={t("proxy.part.device")}>
          <SettingsSections page="proxy" only={["proxy.update"]} />
        </SettingsDevicePart>
      </DesktopMode>
      <HostMode value={setHost}>
        <SettingsHostPart title={t("proxy.part.host")}>
          <SettingsSections page="proxy" only={["proxy.host"]} />
        </SettingsHostPart>
      </HostMode>
    </>
  );
}

/** Desktop downloads share the transport that main configures for updates. */
export function UpdateProxySection() {
  const { t } = useI18n();
  const shell = bridge.shell;
  const [state, setState] = useState<ShellState | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    shell?.state().then(setState, (e: unknown) => setError(errorText(e)));
  }, [shell]);
  const pref = state?.prefs.updateProxy;
  const mode: UpdateProxyMode = pref?.mode ?? "system";
  const available = !!shell?.setUpdateProxy;
  const report = useContext(DesktopMode);
  useEffect(() => {
    report(state ? mode : null);
    return () => report(null);
  }, [report, mode, state]);
  return (
    <Section id={settingsAnchorId("updateProxy")} title={t("proxy.update.title")} hint={t("proxy.update.hint")}>
      {!state && !error && <Loading rows={1} />}
      {state && (
        <ProxyEditor<UpdateProxyMode>
          agents="none"
          source="local"
          label={t("proxy.modeLabel")}
          modes={[
            { value: "system", label: t("proxy.mode.system") },
            { value: "none", label: t("proxy.mode.none") },
            { value: "manual", label: t("proxy.mode.manual") },
          ]}
          mode={mode}
          manual="manual"
          url={pref?.url ?? null}
          hasCredentials={!!pref?.hasCredentials}
          disabled={!available}
          modeHint={(m) => (!available ? t("proxy.update.unavailable") : m === "system" ? t("proxy.update.systemHint") : m === "none" ? t("proxy.update.noneHint") : null)}
          onSave={async (value) => {
            try {
              setState(await shell!.setUpdateProxy!({ mode: value.mode, ...(value.url !== undefined ? { url: value.url } : {}) }));
            } catch (e) {
              const message = errorText(e);
              throw new Error(/^noKeyring(?::|$)/.test(cleanIpcMessage(message))
                ? `${t(keyringUnavailableKey(bridge?.platform))} ${t("proxy.update.noKeyring")}`
                : message);
            }
          }}
        />
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
      <ProxyLinks from="desktop" />
    </Section>
  );
}

/** 主机代理（cutex）of the settings target host. */
export function HostProxySection() {
  const { t } = useI18n();
  const api = useTargetApi();
  const hostId = useTargetHostId();
  const windowsHost = useHostPlatform(hostId) === "windows";
  const [settings, setSettings] = useState<GlobalSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    api.getSettings().then(setSettings, (e: unknown) => setError(errorText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostId]);
  useEffect(() => {
    setSettings(null);
    load();
  }, [load]);
  const view = settings?.proxy && typeof settings.proxy === "object" && "mode" in settings.proxy ? (settings.proxy as HostProxyView) : null;
  const report = useContext(HostMode);
  const mode = view?.mode;
  useEffect(() => {
    report(mode ? { hostId, mode } : null);
    return () => report(null);
  }, [report, hostId, mode]);
  return (
    <Section id={settingsAnchorId("hostProxy")} title={t("proxy.host.title")} hint={t("proxy.host.hint")}>
      {!settings && !error && <Loading rows={1} />}
      {view && (
        <>
          <ProxyEditor<HostProxyMode>
            agents="hostNowRuntimeNext"
            source="host"
            label={t("proxy.modeLabel")}
            modes={[
              { value: "system", label: t("proxy.mode.system") },
              { value: "none", label: t("proxy.mode.none") },
              { value: "manual", label: t("proxy.mode.manual") },
            ]}
            mode={view.mode}
            manual="manual"
            url={view.url}
            hasCredentials={view.urlHasCredentials}
            noProxy={view.noProxy}
            disabled={!view.editable}
            memoryKey={`host:${hostId}`}
            modeHint={(m) =>
              m === "system" ? (
                <>
                  {t("proxy.host.systemHint")}
                  <span className="block font-mono text-xs">
                    {view.system ? t("proxy.host.detected", { url: view.system.url, source: t(`proxy.host.source.${view.system.source}`) }) : t("proxy.host.notDetected")}
                  </span>
                </>
              ) : m === "none" ? (
                <>
                  {t("proxy.host.noneHint")}
                  {windowsHost && <span className="block">{t("proxy.host.windowsNone")}</span>}
                </>
              ) : null
            }
            onSave={async (value) => {
              try {
                setSettings(await api.patchProxySettings(value));
              } catch (e) {
                throw new Error(/proxy_owner_credential_required/.test(errorText(e)) ? t("proxy.host.ownerOnly") : errorText(e));
              }
            }}
          />
          <p className="px-1 pb-2 text-xs text-subtle">{t("proxy.loopback")}</p>
          {!view.editable && <Notice tone="info">{t("proxy.host.readOnly")}</Notice>}
          {view.warning && <Notice>{view.warning}</Notice>}
          <ProxyLinks from="host" />
        </>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
    </Section>
  );
}

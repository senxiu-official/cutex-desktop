import { useEffect, useState } from "react";
import { SettingRow, Toggle } from "../../components/settings/Form";
import { useI18n } from "../../i18n";
import { bridge } from "../../bridge";
import { browserError } from "./browserState";
import { browserErrorText } from "../../lib/browserErrorText";
import type { BrowserNativeFeature, BrowserNativeFeatureChanges, BrowserNativeTabsPreferences } from "../../../../shared/browserNativeTabs";

const integrations = [
  ["deskMoves", "browser.nativeDeskMoves", "browser.nativeDeskMovesHint"],
  ["thumbnails", "browser.nativeThumbnails", "browser.nativeThumbnailsHint"],
  ["services", "browser.nativeServices", "browser.nativeServicesHint"],
  ["presenter", "browser.nativePresenter", "browser.nativePresenterHint"],
  ["whatsApp", "browser.nativeWhatsApp", "browser.nativeWhatsAppHint"],
] as const satisfies readonly [BrowserNativeFeature, string, string][];

/** 「原生网页标签」 (route C phase 2): Windows only, off by default; main applies it to tabs opened afterwards. */
export function BrowserNativeTabsSettings() {
  const { t } = useI18n();
  const [view, setView] = useState<BrowserNativeTabsPreferences | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void bridge.browser?.nativeTabs?.().then(next => { if (live) setView(next); }, reason => { if (live) setError(browserError(reason)); });
    return () => { live = false; };
  }, []);
  if (!view?.supported) return null;
  async function save(enabled?: boolean, held?: boolean, features?: BrowserNativeFeatureChanges) {
    if (!bridge.browser || busy) return;
    setBusy(true); setError(null);
    try { setView(await bridge.browser.nativeTabs(enabled, held, features)); }
    catch (reason) { setError(browserError(reason)); }
    finally { setBusy(false); }
  }
  return <><SettingRow agents="now" source="local" label={t("browser.nativeTabs")} hint={t(view.held ? "browser.nativeTabsHint" : "browser.nativeTabsCardOnlyHint")}>
    <Toggle label={t("browser.nativeTabs")} checked={view.enabled} disabled={busy || !bridge.browser} onChange={value => void save(value)} />
  </SettingRow>
    <SettingRow agents="now" source="local" label={t("browser.nativeHeldTabs")} hint={t("browser.nativeHeldTabsHint")}>
      <Toggle label={t("browser.nativeHeldTabs")} checked={view.held === true} disabled={busy || !view.enabled || !bridge.browser} onChange={value => void save(undefined, value)} />
    </SettingRow>
    {integrations.map(([feature, label, hint]) => <SettingRow key={feature} agents="now" source="local" label={t(label)} hint={t(hint)}>
      <Toggle label={t(label)} checked={view.features?.[feature] === true}
        disabled={busy || !view.enabled || !bridge.browser || (feature === "deskMoves" || feature === "thumbnails") && !view.held}
        onChange={value => void save(undefined, undefined, { [feature]: value })} />
    </SettingRow>)}
    {error && <p role="alert" className="text-xs text-danger">{t("browser.actionFailed", { reason: browserErrorText(t, error) })}</p>}</>;
}

// 个人助理 → 权限 → 浏览器身份 (owner 2026-12-01, r308): the identities this assistant may open tabs in. Its own
// identity is always first; each owner identity has a tick that edits that identity's 谁可以用 from the assistant's
// side (none → chosen with it; 所有助理 can't be unticked here). Core component (lib/browserIdentityAccess), so the
// personal-assistants module shows it without importing the browser module. Hidden on a main without identity access.
import { uiFailure, uiFailureCode, unconfirmedWrite } from "../lib/uiFailure";
import { useEffect, useState } from "react";
import { useI18n } from "../i18n";
import { BrowserIdentityMark } from "./BrowserIdentityMark";
import { Checkbox, Section, SettingRow, TextLink } from "./settings/Form";
import { useApp } from "../store";
import {
  accessBridge, accessOf, assistantMayUse, refreshBrowserAccess, saveIdentityAccess, useBrowserAccess, watchBrowserAccess, withAssistant,
  type BrowserAssistantRef, type BrowserIdentityWithAccess,
} from "../lib/browserIdentityAccess";

const Dot = ({ view }: { view: BrowserIdentityWithAccess }) => <BrowserIdentityMark color={view.color} look={view.look} initial={view.initial || [...view.name][0] || "·"} size={16} />;

export function AssistantBrowserIdentities({ hostId, assistantId, readOnly }: { hostId: string; assistantId: string; readOnly?: boolean }) {
  const { t } = useI18n();
  useEffect(() => watchBrowserAccess(), []);
  const supported = useBrowserAccess((s) => s.supported);
  const identities = useBrowserAccess((s) => s.identities);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!supported || !identities || !accessBridge()) return null;
  const who: BrowserAssistantRef = { hostId, assistantId };
  const toggle = async (view: BrowserIdentityWithAccess, on: boolean) => {
    setBusy(view.id); setError(null);
    try { await saveIdentityAccess(view, withAssistant(accessOf(view), who, on)); }
    catch (e) {
      const code = uiFailureCode(e);
      const uncertain = unconfirmedWrite(code);
      const reason = code === "browser_identity_unavailable" ? t("toolError.not_found") : uiFailure(t, e, uncertain ? "actionFailure.uncertain" : undefined);
      setError(uncertain ? `${t("paBrowser.title")} · ${reason}` : t("paBrowser.failed", { reason }));
      refreshBrowserAccess();
    }
    finally { setBusy(null); }
  };
  const manage = () => useApp.getState().openSettings("browser", { anchor: "browser-identities" });
  return (
    <div data-pa-browser-identities={identities.filter((v) => assistantMayUse(v, who)).length}>
      <Section title={t("paBrowser.title")} info={t("paBrowser.info")} actions={<TextLink onClick={manage}>{t("paBrowser.manage")}</TextLink>}>
        <SettingRow agents="now" source="local" hint={<span className="pl-6">{t("paBrowser.ownHint")}</span>}
          label={<span className="flex items-center gap-2"><Checkbox checked disabled label={t("paBrowser.own")} onChange={() => {}} />{t("paBrowser.own")}<span className="text-subtle">· {t("paBrowser.always")}</span></span>} />
        {identities.map((view) => {
          const access = accessOf(view);
          const on = assistantMayUse(view, who);
          const all = access.assistants === "all";
          return (
            <div key={view.id} data-pa-browser-identity={view.id} data-on={on ? "" : undefined}>
              <SettingRow agents="now" source="local"
                label={<span className="flex min-w-0 items-center gap-1.5"><span className="mr-0.5 flex"><Checkbox checked={on} disabled={readOnly || all || busy !== null} label={view.name} onChange={(next) => void toggle(view, next)} /></span><Dot view={view} /><span className="truncate">{view.name}</span>
                  {view.legacy && <span className="shrink-0 rounded-chip bg-surface-2 px-1.5 text-caption text-muted">{t("paBrowser.legacy")}</span>}</span>}
                hint={((h) => h && <span className="pl-6">{h}</span>)([all ? t("paBrowser.allAssistants") : null, on && access.confirmSends ? t("paBrowser.confirmSends") : null].filter(Boolean).join(" · "))} />
            </div>
          );
        })}
        {error && <p role="alert" className="pb-2 text-xs text-danger">{error}</p>}
      </Section>
    </div>
  );
}

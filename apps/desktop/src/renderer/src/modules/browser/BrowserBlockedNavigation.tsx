import { useEffect, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { PANE_NOTICE_ACTION, PaneNotice } from "../../components/PaneNotices";
import { browserErrorText } from "../../lib/browserErrorText";
import type { BrowserBlockedNavigation as Blocked } from "./blockedNavigation";
import { blockedNavigationHost } from "./blockedNavigation";

interface Props {
  blocked: Blocked;
  /** Redeems main's one-use retry for exactly this refusal (main keeps the URL and checks it). */
  open(): Promise<void>;
  disabled: boolean;
  /** × was pressed (the pane's notice stack stops counting it). */
  onDismiss?(): void;
}

/**
 * Main refused a top-level navigation into a private origin it could not tie to an owner gesture. The page stays as it
 * was; this one line says so and lets the owner continue with one click (仍然打开, when main allows it). × hides it here
 * only — mount it keyed by the refusal id, so the next refusal shows again.
 */
export function BrowserBlockedNavigation({ blocked, open, disabled, onDismiss }: Props) {
  const { t } = useI18n();
  const [hidden, setHidden] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const active = useRef(true), busy = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  if (hidden) return null;
  async function run() {
    if (disabled || busy.current) return;
    busy.current = true; setPending(true); setFailure(null);
    try { await open(); } catch (reason) { if (active.current) setFailure(reason ?? "internal_error"); }
    finally { busy.current = false; if (active.current) setPending(false); }
  }
  return <PaneNotice data-browser-blocked-navigation={blocked.id} icon={<Icon name="insecure" />} tip={blocked.url}
    dismissLabel={t("browser.blockedNav.dismiss")} dismissAttrs={{ "data-browser-blocked-navigation-dismiss": "" }} onDismiss={() => { setHidden(true); onDismiss?.(); }}
    actions={blocked.canOpen && <button type="button" data-browser-blocked-navigation-open="" data-desktop-loopback={blocked.desktopLoopback || undefined} disabled={disabled || pending}
      data-tip={blocked.desktopLoopback ? t("browser.blockedNav.desktopLoopbackHint", { url: blocked.url }) : blocked.url}
      className={PANE_NOTICE_ACTION} aria-busy={pending || undefined}
      onClick={() => void run()}>{t(pending ? "browser.blockedNav.opening" : blocked.desktopLoopback ? "browser.blockedNav.openDesktop" : "browser.blockedNav.open")}</button>}
    errorAttrs={{ "data-browser-blocked-navigation-error": "" }} error={failure !== null && t("browser.actionFailed", { reason: browserErrorText(t, failure) })}>
    <span data-browser-blocked-navigation-text="">{t("browser.blockedNav.notice", { host: blockedNavigationHost(blocked.url) })}</span>
  </PaneNotice>;
}

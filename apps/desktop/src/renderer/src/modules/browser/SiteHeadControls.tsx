// A site page's back / reload in its pane header (./siteChrome): ChatGPT's before its tabs (HeadLead), WhatsApp's reload
// before the window controls (its Actions). Back is off with no history; both are buttons (Tab reaches them, Enter /
// Space press them); the reload icon spins while the page loads.
import { Icon } from "@cutex-desktop/ui-icons";
import { PANE_ICON_GHOST } from "../../components/Button";
import { useI18n } from "../../i18n";
import type { SideBodyProps } from "../slots";
import type { BrowserState } from "./browserState";
import { useSiteChrome } from "./siteChrome";

const BUTTON = `${PANE_ICON_GHOST} disabled:pointer-events-none disabled:opacity-35`;

/** Back (while the site offers it: a 站点锁定 site, or a page that left its site) and reload, for pane instance `instanceId`. */
export function SiteHeadControls({ instanceId }: { instanceId: string }) {
  const { t } = useI18n();
  const chrome = useSiteChrome((s) => s[instanceId]);
  const off = !chrome || chrome.disabled;
  return (
    <span data-side-nodrag data-site-head="" className="flex shrink-0 items-center gap-0.5">
      {(chrome?.offerBack ?? false) && (
        <button type="button" data-site-head-back="" className={BUTTON} title={t("browser.back")} aria-label={t("browser.back")} disabled={off || !chrome?.canGoBack} onClick={() => chrome?.back()}>
          <Icon name="back" size="sm" />
        </button>
      )}
      <button type="button" data-site-head-reload="" className={BUTTON} title={t("browser.reload")} aria-label={t("browser.reload")} aria-busy={chrome?.loading || undefined} disabled={off} onClick={() => chrome?.reload()}>
        <Icon name={chrome?.loading ? "loading" : "refresh"} size="sm" className={chrome?.loading ? "animate-spin" : undefined} />
      </button>
    </span>
  );
}

/** ChatGPT's pane header lead (the browser module's site tab): ‹ ⟳ before its tabs. */
export function SiteHeadLead(props: SideBodyProps<BrowserState>) {
  return <SiteHeadControls instanceId={props.instance.id} />;
}

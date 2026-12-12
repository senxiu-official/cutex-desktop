// A site's own Shelf page (lib/sitePages; WhatsApp 2026-12-04, ChatGPT 2026-12-05): its back / reload are in the pane
// header (./SiteHeadControls; owner 2026-12-05: one header row), no address field, no agent row, nothing that leads to
// other sites. Only a page that left the site (an in-page link) has a row of its own: it says so and offers
// 「在浏览器中打开」 (a tab on 「我的浏览器」, then back here) and 「回到…」 (the site's home).
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { btn } from "../../components/Button";
import type { SitePage } from "../../lib/sitePages";

/** The page is on the site (or still blank / loading its first page). */
export function onSite(url: string, site: SitePage): boolean {
  if (url === "about:blank") return true;
  if (site.allows) return site.allows(url);
  try {
    return new URL(url).origin === site.origin;
  } catch {
    return false;
  }
}

/** The row of a page that left its site (drawn only then). */
export function BrowserSiteRow({ url, disabled, openHome, openInBrowser }: { url: string; disabled: boolean; openHome(): void; openInBrowser(): void }) {
  const { t } = useI18n();
  return (
    <div data-browser-site-row="" data-browser-site-away="" className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2">
      <span role="status" className="min-w-0 flex-1 truncate text-meta text-warn" title={url}>{t("browser.site.away")}</span>
      <button type="button" data-browser-site-open="" className={`${btn({ size: "sm" })} shrink-0`} disabled={disabled} onClick={openInBrowser}>
        <Icon name="openExternal" size="xs" />{t("browser.site.openInBrowser")}</button>
      <button type="button" data-browser-site-home="" className={`${btn({ size: "sm" })} shrink-0`} disabled={disabled} onClick={openHome}>{t("browser.site.home")}</button>
    </div>
  );
}

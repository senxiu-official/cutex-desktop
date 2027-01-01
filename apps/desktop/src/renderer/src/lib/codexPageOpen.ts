// Opening a Codex page (owner 2026-12-10: 「是不是可以选择浏览器或者侧栏 ChatGPT 模块里打开」). Both ways are owner tabs of
// the browser module, admitted by main as any owner tab is: the ChatGPT Shelf page (site-locked to chatgpt.com, the
// default identity 「个人」, usually already signed in to ChatGPT) by default, or a tab of the built-in browser.
// Kinds by name (as lib/narrowRoom does): core does not import the browser module.
import { browserSiteAllows } from "../../../shared/browserSiteLock";
import { codexPageUrl, isCodexPageId } from "@cutex-desktop/cutex-client/codexPages";
import { openSide } from "./sideOpen";

/** modules/browser/browserState SITE_TAB / BROWSER_TAB. */
export const CHATGPT_SITE_KIND = "browser.site";
export const BROWSER_TAB_KIND = "browser.tab";

export type CodexPageOpenWhere = "chatgpt" | "browser";

/** The page's official address when the ChatGPT site lock admits it, else null (never another host). */
export function codexPageAddress(pageId: string): string | null {
  if (!isCodexPageId(pageId)) return null;
  const url = codexPageUrl(pageId);
  return browserSiteAllows("chatgpt", url) ? url : null;
}

export function openCodexPage(pageId: string, where: CodexPageOpenWhere): boolean {
  const url = codexPageAddress(pageId);
  if (!url) return false;
  const result = where === "chatgpt"
    ? openSide(CHATGPT_SITE_KIND, { url, site: "chatgpt" }, { focus: true, reveal: true })
    : openSide(BROWSER_TAB_KIND, { url }, { focus: true, reveal: true });
  return result.status === "opened";
}

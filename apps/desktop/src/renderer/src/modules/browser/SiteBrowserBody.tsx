// 站点锁定浏览器's tab body (./siteBrowser): the browser tab with the slim site chrome (back, reload, the page's title).
import type { SideBodyProps } from "../slots";
import { BrowserBody } from "./BrowserBody";
import type { BrowserState } from "./browserState";
import { sitePageOf } from "./siteBrowser";

export function SiteBrowserBody(props: SideBodyProps<BrowserState>) {
  return <BrowserBody {...props} site={sitePageOf(props.instance.state.site ?? "chatgpt")} />;
}

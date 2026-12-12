// @vitest-environment jsdom
// 站点锁定浏览器 (owner 2026-12-05, ChatGPT): the allow-list, main's three navigation outcomes, the open request's lock,
// and the renderer's placement of a locked tab's new tabs.
import { describe, expect, it, vi } from "vitest";
import { browserSiteAllows, BROWSER_SITE_PRESETS, isBrowserSiteLock } from "../src/shared/browserSiteLock";
import { siteLockNavigation, siteLockPopup, siteLockStart } from "../src/main/browser/siteLock";
import { parseBrowserRequest } from "../src/main/browser/channel";
import { openPopupTab } from "../src/renderer/src/modules/browser/popupOpen";
import { BROWSER_TAB, isBrowserKind } from "../src/renderer/src/modules/browser/browserState";
import { initSite, parseSiteParams, restoreSite, SITE_TAB, sitePageOf } from "../src/renderer/src/modules/browser/siteBrowser";

describe("browserSiteAllows (chatgpt)", () => {
  it.each([
    "https://chatgpt.com/", "https://chatgpt.com/c/abc?model=x#y", "https://chat.openai.com/", "https://openai.com/",
    "https://auth.openai.com/log-in", "https://platform.openai.com/docs", "https://help.openai.com/en/", "https://cdn.oaistatic.chatgpt.com/x",
    "https://ChatGPT.COM/", "https://chatgpt.com./", "https://chatgpt.com:443/",
    "https://accounts.google.com/o/oauth2/v2/auth", "https://login.microsoftonline.com/common", "https://login.live.com/", "https://appleid.apple.com/auth",
    "about:blank",
  ])("allows %s", url => { expect(browserSiteAllows("chatgpt", url)).toBe(true); });

  it.each([
    "https://chatgpt.com.evil.test/", "https://openai.com.evil.test/", "https://openai.com@evil.test/", "https://user:pw@chatgpt.com/",
    "https://evilchatgpt.com/", "https://notopenai.com/", "https://xn--chtgpt-8ya.com/", "https://chаtgpt.com/", // Cyrillic а → punycode, another host
    "http://chatgpt.com/", "https://chatgpt.com:8443/", "wss://chatgpt.com/", "javascript:alert(1)", "file:///C:/x", "data:text/html,x",
    "https://google.com/", "https://mail.google.com/", "https://apple.com/", "https://example.org/", "not a url", "",
  ])("refuses %s", url => { expect(browserSiteAllows("chatgpt", url)).toBe(false); });

  it("one preset, a generic shape", () => {
    expect(isBrowserSiteLock("chatgpt")).toBe(true);
    for (const value of ["", "ChatGPT", "whatsapp", null, 1, {}]) expect(isBrowserSiteLock(value)).toBe(false);
    expect(BROWSER_SITE_PRESETS.chatgpt.home).toBe("https://chatgpt.com/");
  });
});

describe("main's routing of a locked tab", () => {
  it("navigation: allow on the site; outside with the owner's gesture; a notice without one", () => {
    expect(siteLockNavigation("chatgpt", "https://chatgpt.com/c/1", false)).toBe("allow");
    expect(siteLockNavigation("chatgpt", "https://chatgpt.com/c/1", true)).toBe("allow");
    expect(siteLockNavigation("chatgpt", "https://example.org/", true)).toBe("outside");
    expect(siteLockNavigation("chatgpt", "https://example.org/", false)).toBe("notice");
    expect(siteLockNavigation("chatgpt", "https://openai.com@evil.test/", true)).toBe("outside");
  });
  it("popups: site or outside; first load: its own address when on the site, else home", () => {
    expect(siteLockPopup("chatgpt", "https://platform.openai.com/")).toBe("site");
    expect(siteLockPopup("chatgpt", "https://example.org/")).toBe("outside");
    expect(siteLockStart("chatgpt", "https://chatgpt.com/c/2")).toBe("https://chatgpt.com/c/2");
    expect(siteLockStart("chatgpt", "about:blank")).toBe("https://chatgpt.com/");
    expect(siteLockStart("chatgpt", "https://example.org/")).toBe("https://chatgpt.com/");
  });
});

describe("open request lock", () => {
  const open = (identity: Record<string, unknown>) => ({ op: "open", tabKey: "side", url: "https://chatgpt.com/", identity });
  it("accepts the preset on an owner identity", () => {
    expect(parseBrowserRequest(open({ browserIdentityId: "default", siteLock: "chatgpt" }))).toMatchObject({ identity: { siteLock: "chatgpt" } });
  });
  it.each([
    { browserIdentityId: "default", siteLock: "other" },
    { browserIdentityId: "default", siteLock: true },
    { siteLock: "chatgpt", agentOpened: true },
    { siteLock: "chatgpt", pendingOpen: "00000000-0000-4000-8000-000000000000" },
  ])("refuses %j", identity => { expect(() => parseBrowserRequest(open(identity))).toThrow(); });
});

describe("renderer: the ChatGPT page", () => {
  const key = "4f0bbfa0-1234-4abc-8def-0123456789ab";
  const opened = () => vi.fn(() => ({ status: "opened", instanceId: "new" }) as never);
  const base = { hostId: "local", tabKey: "no-such-opener", pool: "owner" as const, newTabKey: key };

  it("a new window on the site opens as a ChatGPT tab; off the site as a tab of the ordinary browser", () => {
    const site = opened();
    openPopupTab({ ...base, newTabUrl: "https://platform.openai.com/docs", newTabSite: "chatgpt" }, site);
    expect(site).toHaveBeenCalledWith(SITE_TAB, { url: "https://platform.openai.com/docs", tabKey: key, ownerTab: true, site: "chatgpt" }, expect.objectContaining({ focus: false }));
    const outside = opened();
    openPopupTab({ ...base, newTabUrl: "https://example.org/", newTabOutside: true }, outside);
    expect(outside).toHaveBeenCalledWith(BROWSER_TAB, { url: "https://example.org/", tabKey: key, ownerTab: true }, expect.objectContaining({ focus: true }));
    const none = opened();
    expect(openPopupTab({ ...base, newTabUrl: "https://chatgpt.com/", newTabSite: "chatgpt", newTabKey: undefined }, none)).toBeNull();
  });

  it("params and restore stay on the site, owner tabs only, always 「个人」", () => {
    expect(isBrowserKind(SITE_TAB)).toBe(true);
    expect(parseSiteParams({})).toMatchObject({ url: "https://chatgpt.com/", site: "chatgpt" });
    expect(parseSiteParams({ url: "https://example.org/" })).toMatchObject({ url: "https://chatgpt.com/" });
    expect(parseSiteParams({ url: "https://chatgpt.com/c/1" })).toMatchObject({ url: "https://chatgpt.com/c/1" });
    expect(parseSiteParams({ url: "https://chatgpt.com/", agentOpened: true, tabKey: key })).toBeNull();
    const state = initSite(parseSiteParams({ url: "https://chatgpt.com/c/1", newIdentity: true })!, null);
    expect(state).toMatchObject({ url: "https://chatgpt.com/c/1", site: "chatgpt" });
    expect(state.newIdentity).toBeUndefined();
    const restored = restoreSite({ ...state, url: "https://example.org/" } as never, 1);
    expect(restored).toMatchObject({ url: "https://chatgpt.com/", site: "chatgpt" });
    const page = sitePageOf("chatgpt");
    expect(page.home).toBe("https://chatgpt.com/");
    expect(page.allows?.("https://auth.openai.com/")).toBe(true);
    expect(page.allows?.("https://example.org/")).toBe(false);
  });
});

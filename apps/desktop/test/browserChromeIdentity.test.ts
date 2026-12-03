// Browser partitions present as plain desktop Chrome (owner P1 2026-12-03: web.whatsapp.com refused Electron's UA).
import { describe, expect, it, vi } from "vitest";
import { withGoogleChrome, applyChromeUserAgent, brandHeader, bundledChromeVersion, chromeBrands, chromeRequestHeaders, chromeUserAgent } from "../src/main/browser/chromeIdentity";

const V = "142.0.7444.59";
const ELECTRON_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Cutex/0.2.11-r308 Chrome/142.0.7444.59 Electron/44.5.1 Safari/537.36";

describe("Chrome identity of browser partitions", () => {
  it("is desktop Chrome's reduced user agent per OS, without the app or Electron", () => {
    expect(chromeUserAgent(V, "win32")).toBe("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36");
    expect(chromeUserAgent(V, "darwin")).toContain("(Macintosh; Intel Mac OS X 10_15_7)");
    expect(chromeUserAgent(V, "linux")).toContain("(X11; Linux x86_64)");
    for (const p of ["win32", "darwin", "linux"] as const) expect(chromeUserAgent(V, p)).not.toMatch(/Electron|Cutex/i);
  });

  it("lists Google Chrome, Chromium and a GREASE brand at the bundled version", () => {
    expect(brandHeader(chromeBrands(V))).toBe('"Google Chrome";v="142", "Chromium";v="142", "Not_A Brand";v="99"');
    expect(brandHeader(chromeBrands(V, true))).toBe('"Google Chrome";v="142.0.7444.59", "Chromium";v="142.0.7444.59", "Not_A Brand";v="99.0.0.0"');
  });

  it("rewrites the UA and the brand hints a request carries, and leaves other headers", () => {
    const out = chromeRequestHeaders({ "User-Agent": ELECTRON_UA, "sec-ch-ua": '"Chromium";v="142", "Not_A Brand";v="24"', "sec-ch-ua-full-version-list": '"Chromium";v="142.0.7444.59"', "sec-ch-ua-platform": '"Windows"', Accept: "*/*" }, V, "win32");
    expect(out).toEqual({
      "User-Agent": chromeUserAgent(V, "win32"),
      "sec-ch-ua": '"Chromium";v="142", "Not_A Brand";v="24", "Google Chrome";v="142"',
      "sec-ch-ua-full-version-list": '"Chromium";v="142.0.7444.59", "Google Chrome";v="142.0.7444.59"',
      "sec-ch-ua-platform": '"Windows"',
      Accept: "*/*",
    });
    // Hints the request didn't have are not added; an already-plain request is left alone.
    expect(chromeRequestHeaders({ "User-Agent": chromeUserAgent(V, "win32") }, V, "win32")).toBeNull();
  });

  it("adds Google Chrome once, keeping Chromium's GREASE brand", () => {
    expect(withGoogleChrome('"Not?A_Brand";v="24", "Chromium";v="152"')).toBe('"Not?A_Brand";v="24", "Chromium";v="152", "Google Chrome";v="152"');
    expect(withGoogleChrome('"Google Chrome";v="152"')).toBe('"Google Chrome";v="152"');
    expect(withGoogleChrome('"Other";v="1"')).toBe('"Other";v="1"');
  });
  it("sets the session's user agent and reads the bundled Chromium version", () => {
    const session = { setUserAgent: vi.fn() };
    expect(applyChromeUserAgent(session, V, "win32")).toBe(chromeUserAgent(V, "win32"));
    expect(session.setUserAgent).toHaveBeenCalledWith(chromeUserAgent(V, "win32"));
    expect(bundledChromeVersion({ chrome: V } as NodeJS.ProcessVersions)).toBe(V);
    expect(bundledChromeVersion({} as NodeJS.ProcessVersions)).toMatch(/^\d+\.0\.0\.0$/);
  });
});

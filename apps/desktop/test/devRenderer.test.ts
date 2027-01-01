import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { devRendererUrl, rendererDocument, rendererFileAllowed } from "../src/main/devRenderer";
import { lockdownProxy } from "../src/main/pluginNetwork";

describe("development renderer isolation", () => {
  const root = resolve("src/renderer");
  const file = (name: string) => pathToFileURL(resolve(root, name)).href;
  it.runIf(process.platform === "win32")("accepts Chromium's upper-case drive letter for a lower-case install path", () => {
    const lower = "d:\\cx\\renderer";
    expect(rendererDocument("file:///D:/cx/renderer/index.html?uninstall=1", lower)).toBe(true);
    expect(rendererDocument("file:///E:/cx/renderer/index.html", lower)).toBe(false);
    expect(rendererDocument("file://server/share/cx/renderer/index.html", lower)).toBe(false);
  });
  it("trusts only the app index and restricts file resources to the renderer bundle", () => {
    expect(rendererDocument(file("index.html") + "?uninstall=1#view", root)).toBe(true);
    expect(rendererDocument(file("board.html"), root)).toBe(false);
    for (const url of [file("../index.html"), file("../renderer-copy/index.html"), "file://server/share/index.html", file("assets/a") + "%2f..%2fsecret"]) {
      expect(rendererDocument(url, root)).toBe(false);
      for (const type of ["mainFrame", "subFrame", "xhr", "script", "image"]) expect(rendererFileAllowed(url, type, root)).toBe(false);
    }
    expect(rendererFileAllowed(file("assets/index.js"), "script", root)).toBe(true);
    expect(rendererFileAllowed(file("assets/index.js"), "mainFrame", root)).toBe(false);
    expect(rendererFileAllowed(file("index.html"), "subFrame", root)).toBe(false);
    for (const page of ["index", "owner-alert", "presenter", "desk-pet", "voice-media"])
      expect(rendererFileAllowed(file(`${page}.html`), "mainFrame", root)).toBe(true);
  });
  it("keeps HMR sockets out of packaged CSP", () => {
    for (const page of readdirSync(root).filter(name => name.endsWith(".html")))
      expect(readFileSync(resolve(root, page), "utf8")).not.toMatch(/wss?:\/\//);
  });
  it.each(["https://untrusted.example/", "http://127.0.0.1:5199", "file:///tmp/untrusted.html"])("ignores %s in a packaged build", value => {
    const url = devRendererUrl(true, { ELECTRON_RENDERER_URL: value });
    expect(url).toBeUndefined();
    expect(lockdownProxy(url).proxyBypassRules).toBe("<-loopback>");
  });
  it("preserves the development server and its containment exception for unpackaged runs", () => {
    const url = devRendererUrl(false, { ELECTRON_RENDERER_URL: "http://127.0.0.1:5199" });
    expect(url).toBe("http://127.0.0.1:5199");
    expect(lockdownProxy(url).proxyBypassRules).toBe("<-loopback>;127.0.0.1:5199");
    expect(devRendererUrl(false, {})).toBeUndefined();
  });
});

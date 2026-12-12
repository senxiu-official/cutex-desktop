// Owner 2026-12-11: 在系统浏览器打开 on a service tab opens the service's own loopback address (main builds it); the
// system browser never gets a *.svc.localhost proxy URL; 复制地址 copies the decoded path and query.
import { describe, expect, it } from "vitest";
import { externalUrlAllowed, serviceDirectUrl, serviceDisplayUrl } from "../src/main/browser/services";
import { serviceAddressOf, serviceTabPath } from "../src/renderer/src/lib/serviceAddress";

describe("service in the system browser (main)", () => {
  it("builds http://127.0.0.1:<port><path+query> from the service's port", () => {
    expect(serviceDirectUrl(24401, "/edit?id=40")).toBe("http://127.0.0.1:24401/edit?id=40");
    expect(serviceDirectUrl(8080, "/")).toBe("http://127.0.0.1:8080/");
  });
  it("refuses no port, bad ports and unsafe paths", () => {
    for (const port of [null, undefined, 0, -1, 70000, 1.5, "24401"]) expect(serviceDirectUrl(port, "/")).toBeNull();
    for (const path of ["//evil.example/", "edit", "/__cutex/ticket", "/a?cutex_ticket=x", "/a#b", "/a b", "/a\b"]) expect(serviceDirectUrl(24401, path)).toBeNull();
  });
  it("the generic external open refuses service proxy addresses and non-http(s)", () => {
    expect(externalUrlAllowed("https://example.org/a")).toBe(true);
    expect(externalUrlAllowed("http://127.0.0.1:24401/edit?id=40")).toBe(true);
    expect(externalUrlAllowed("http://wardrobe-review.svc.localhost:24370/edit?id=40")).toBe(false);
    expect(externalUrlAllowed("http://svc.localhost/")).toBe(false);
    expect(externalUrlAllowed("file:///C:/x")).toBe(false);
    expect(externalUrlAllowed("cutex:service/docs/")).toBe(false);
  });
});

describe("复制地址 decodes the cutex: key", () => {
  it("the tab path of a cutex:service URL is the decoded path + query", () => {
    const display = serviceDisplayUrl({ slug: "wardrobe-review", path: "/edit?id=40" });
    expect(display).toBe("cutex:service/wardrobe-review/edit%3Fid%3D40");
    expect(serviceTabPath(display)).toBe("/edit?id=40");
    expect(serviceAddressOf({ localUrl: "http://127.0.0.1:24401/", port: 24401 }, "local", { kind: "local", label: "EVA" }, serviceTabPath(display)!).address).toBe("http://127.0.0.1:24401/edit?id=40");
  });
  it("a malformed escape keeps the text as it is", () => {
    expect(serviceTabPath("cutex:service/docs/a%zz")).toBe("/a%zz");
  });
});

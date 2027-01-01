import { describe, expect, it, vi } from "vitest";
import { browserClaimOpenTarget, browserClaimOrigin, browserLocalPage, pickBrowserClaimTab, type BrowserClaimTab } from "../src/shared/browserClaim";
import { BrowserClaimAudit, planDirectClaim, type BrowserDirectClaimTab } from "../src/main/browser/claims";

const tab = (url: string, extra: Partial<BrowserClaimTab> = {}): BrowserClaimTab => ({ guestId: `g:${url}`, tabKey: `k:${url}`, url, title: url, pageGeneration: 1, pool: "owner", ...extra });

describe("claim page classification", () => {
  it("only loopback hosts and cutex services count as local pages", () => {
    for (const url of ["http://127.0.0.1:5199/", "http://localhost/x", "http://[::1]:8080/", "https://localhost/", "cutex:service/yemao/index.html", "http://docs.svc.localhost/a"])
      expect(browserLocalPage(url)).toBe(true);
    for (const url of ["https://mail.example.com/", "http://127.0.0.2/", "http://localhost.evil.com/", "http://10.0.0.1/", "file:///etc/passwd", "javascript:alert(1)", "about:blank", ""])
      expect(browserLocalPage(url)).toBe(false);
    expect(browserClaimOrigin("cutex:service/yemao/a?b")).toBe("cutex:service/yemao");
    expect(browserClaimOrigin("http://docs.svc.localhost/a")).toBe("cutex:service/docs");
    expect(browserClaimOrigin("https://mail.example.com/inbox")).toBe("https://mail.example.com");
  });
  it("prefers the urlHint's exact page, then its path, then its origin, then the agent's own service", () => {
    const tabs = [tab("https://mail.example.com/"), tab("cutex:service/mine/"), tab("http://localhost:3000/"), tab("http://localhost:3000/app/view"), tab("http://localhost:3000/app")];
    expect(pickBrowserClaimTab(tabs, "http://localhost:3000/app")?.url).toBe("http://localhost:3000/app");
    expect(pickBrowserClaimTab(tabs.slice(0, 4), "http://localhost:3000/app")?.url).toBe("http://localhost:3000/app/view");
    expect(pickBrowserClaimTab(tabs.slice(0, 3), "http://localhost:3000/other")?.url).toBe("http://localhost:3000/");
    expect(pickBrowserClaimTab(tabs, undefined, ["mine"])?.url).toBe("cutex:service/mine/");
    expect(pickBrowserClaimTab(tabs, undefined, [])).toBeUndefined();
  });
  it("opens only local targets: the hint, or the agent's only service", () => {
    expect(browserClaimOpenTarget("http://user:pw@localhost:3000/a#frag", [])).toBe("http://localhost:3000/a");
    expect(browserClaimOpenTarget("http://docs.svc.localhost/a/b", [])).toBe("cutex:service/docs/a/b");
    expect(browserClaimOpenTarget("https://mail.example.com/", ["mine"])).toBeNull();
    expect(browserClaimOpenTarget(undefined, ["mine"])).toBe("cutex:service/mine");
    expect(browserClaimOpenTarget(undefined, ["a", "b"])).toBeNull();
  });
  it("bounds the direct grant audit and separates hosts", () => {
    const audit = new BrowserClaimAudit(vi.fn());
    for (let index = 0; index < 65; index++) audit.add("local", { at: "", sessionId: String(index), agentName: "Reader", approvalId: "", reason: "direct", origin: "http://localhost", title: "" });
    expect(audit.list("local")).toHaveLength(64);
    expect(audit.list("local")[0]?.sessionId).toBe("64");
    expect(audit.list("remote")).toEqual([]);
  });
});

describe("direct claim (browser-identities-v1)", () => {
  const usable = (url: string, ok: boolean, extra: Partial<BrowserClaimTab> = {}): BrowserDirectClaimTab => ({ ...tab(url, extra), usable: ok });
  it("grants the best tab among identities open to the caller, never one it may not use", () => {
    const work = usable("https://mail.example.com/inbox", true), personal = usable("https://mail.example.com/", false);
    expect(planDirectClaim({ tabs: [personal, work], hint: "https://mail.example.com/", ownedSlugs: [] })).toEqual({ action: "grant", tab: tab("https://mail.example.com/inbox") });
    expect(planDirectClaim({ tabs: [personal], hint: "https://mail.example.com/", ownedSlugs: [] })).toEqual({ action: "none" });
  });
  it("never grants a local tab in a closed identity", () => {
    for (const pool of ["owner", "agent"] as const)
      expect(planDirectClaim({ tabs: [usable("cutex:service/mine/", false, { pool })], ownedSlugs: ["mine"] })).toEqual({ action: "open", url: "cutex:service/mine" });
    expect(planDirectClaim({ tabs: [], hint: "http://localhost:4000/x", ownedSlugs: [] })).toEqual({ action: "open", url: "http://localhost:4000/x" });
    expect(planDirectClaim({ tabs: [], hint: "https://mail.example.com/", ownedSlugs: [] })).toEqual({ action: "none" });
  });
  it("without a hint or an own service nothing matches", () => {
    expect(planDirectClaim({ tabs: [usable("https://mail.example.com/", true)], ownedSlugs: [] })).toEqual({ action: "none" });
  });
});

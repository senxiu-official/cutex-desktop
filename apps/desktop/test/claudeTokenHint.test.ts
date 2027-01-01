// @vitest-environment jsdom
// Claude access-token hint (owner 2026-12-17): a logged-in account whose quota read fails for a missing / expired access
// token reads one explanation everywhere, matched by cutex's code (r337+) or, on older hosts, by its fixed text; the
// code / text stays available for the tooltip.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async () => {
  const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
  return { useI18n: () => ({ locale: "zh-CN", t: (key: string) => (zhCN as Record<string, string>)[key] ?? key }) };
});
import { claudeAccountQuota, claudeTokenProblem, claudeTokenRaw } from "../src/shared/claudeAccounts";

const { claudeTokenHintKey, claudeTokenHintOf } = await import("../src/renderer/src/lib/claudeTokenHint");
const { pickDetails } = await import("../src/renderer/src/lib/newAgentAutoPick");
const { knownLoggedIn } = await import("../src/renderer/src/lib/claudeAccounts");
const { ClaudeTokenHintLine } = await import("../src/renderer/src/components/ClaudeTokenHint");
const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
const { en } = await import("../src/renderer/src/i18n/en");
const { quotaDetailReason } = await import("../src/renderer/src/lib/quotaPeer");

const r337 = { lastError: "Claude OAuth access token missing. Check the account's Claude Code sign-in on this host.", lastErrorCode: "claude_quota_login_required", loginDiagnostic: null };
const legacy = { lastError: "read failed for Claude account ca-mzy5a2dcvr: Claude OAuth access token missing" };

describe("claudeTokenProblem", () => {
  it("matches the code; an older host's fixed text; an observed expiry", () => {
    expect(claudeTokenProblem(r337)).toBe("missing");
    expect(claudeTokenProblem(legacy)).toBe("missing");
    expect(claudeTokenProblem({ loginDiagnostic: "loginExpired" })).toBe("expired");
    expect(claudeTokenProblem({ credentialsExpired: true })).toBe("expired"); // before r295
  });
  it("leaves other failures alone (a code that is not this one wins over the text)", () => {
    expect(claudeTokenProblem({ lastError: "HTTP 429", lastErrorCode: null })).toBeNull();
    expect(claudeTokenProblem({ lastError: legacy.lastError, lastErrorCode: "other_code" })).toBeNull();
    expect(claudeTokenProblem({ loginDiagnostic: "loginExpiring", credentialsExpired: true })).toBeNull();
    expect(claudeTokenProblem(null)).toBeNull();
  });
  it("keeps cutex's code and words for the tooltip", () => {
    expect(claudeTokenRaw(r337)).toBe(`claude_quota_login_required · ${r337.lastError}`);
    expect(claudeTokenRaw(legacy)).toBe(legacy.lastError);
    expect(claudeTokenRaw({ loginDiagnostic: "loginExpired" })).toBe("loginExpired");
  });
});

describe("every place reads the same", () => {
  it("the account row (claudeAccountQuota), the profile card (quotaDetailReason) and the hint agree", () => {
    const detail = { source: "claude", gauges: [], nativeQuota: legacy };
    expect(claudeAccountQuota(detail)).toMatchObject({ tokenProblem: "missing", tokenRaw: legacy.lastError });
    expect(quotaDetailReason(detail)).toEqual({ kind: "loginRequired" });
    expect(claudeTokenHintOf(legacy)).toEqual({ problem: "missing", raw: legacy.lastError });
    expect([claudeTokenHintKey(true), claudeTokenHintKey(null), claudeTokenHintKey(false)]).toEqual(["claudeQuota.tokenHint.loggedIn", "claudeQuota.tokenHint", "claudeQuota.tokenHint.loggedOut"]);
  });
  it("auto-pick: a quota exclusion carries the hint on the next line; other exclusions do not", () => {
    const t = (key: string, vars?: Record<string, string | number>) => (vars ? `${key}(${Object.values(vars).join(",")})` : key);
    const pick = { requested: "auto", provider: "claude", picked: "b", pickedId: "b", rule: "latest_wall", reason: "", candidates: [], excluded: [{ profile: "a", reason: "quota_stale" }, { profile: "c", reason: "not_opted_in" }] };
    const lines = pickDetails(pick as never, t as never, (name) => (name === "a" || name === "c" ? "HINT" : null));
    expect(lines).toEqual(["autoPick.detail.excluded(a,quota_stale)", "HINT", "autoPick.detail.excluded(c,not_opted_in)"]);
  });
});

// r49 review (2026-12-17): a message cannot refresh an account that is not logged in, so an account the last check found
// logged out reads the login explanation only; the refresh promise stays for logged-in and not-known accounts.
describe("a known logged-out account gets no refresh promise", () => {
  const sub = (status: object | null) => ({ kind: "subscription", status, api: null }) as never;
  const render = (loggedIn: boolean | null): string => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement("div");
    const root = createRoot(host);
    act(() => root.render(h(ClaudeTokenHintLine, { hint: { problem: "missing", raw: "claude_quota_login_required" }, loggedIn })));
    const text = host.textContent ?? "";
    act(() => root.unmount());
    return text;
  };
  it("the last check decides: logged in, logged out, or not known (never checked / the check failed)", () => {
    expect(knownLoggedIn(sub({ loggedIn: true }))).toBe(true);
    expect(knownLoggedIn(sub({ loggedIn: false }))).toBe(false);
    expect(knownLoggedIn(sub({ loggedIn: false, error: "spawn failed" }))).toBeNull();
    expect(knownLoggedIn(sub(null))).toBeNull();
  });
  it("the row / card line for a logged-out account names the login and promises no refresh", () => {
    const out = render(knownLoggedIn(sub({ loggedIn: false })));
    expect(out).toBe(zhCN["claudeQuota.tokenHint.loggedOut"]);
    expect(out).not.toContain("发一条消息");
    expect(render(true)).toContain("发一条消息");
    expect(render(null)).toContain("发一条消息");
  });
  it("the logged-out text promises no refresh in either language", () => {
    expect(zhCN["claudeQuota.tokenHint.loggedOut"]).not.toMatch(/刷新|发一条消息/);
    expect(en["claudeQuota.tokenHint.loggedOut"]).not.toMatch(/refresh|sending a message/i);
  });
});

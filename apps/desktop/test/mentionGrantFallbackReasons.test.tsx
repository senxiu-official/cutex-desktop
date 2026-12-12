// @vitest-environment jsdom
// @ shares that fall back to a plain reference say why, in six reasons (owner 2026-12-03, r297 diagnosis
// delegation-d42776), and 「仅发送引用」 after a refusal logs one downgrade record (stage, code, reason; never the text).
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${Object.values(vars).join(",")}` : key) }) }));
const logError = vi.fn(async () => {});
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => ({ mentionGrantResolve: vi.fn(), mentionGrantPrepare: vi.fn() }) }));
vi.mock("../src/renderer/src/lib/artifactOrigins", () => ({ useArtifactWhere: () => null, useChipPeerHost: () => null }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { grantFallbackReason, downgradeRecord, logDowngrade, noteSubmitRefusal } = await import("../src/renderer/src/lib/mentionGrantReasons");
const { failureText } = await import("../src/renderer/src/lib/mentionGrantMenu");
const store = await import("../src/renderer/src/lib/mentionGrantStore");
const { MentionGrantNotice } = await import("../src/renderer/src/components/MentionGrantNotice");
const { grantResourceKey } = await import("@cutex-desktop/cutex-client/mentions");

const t = (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key);
const KEY = grantResourceKey({ kind: "agent", agent: { hostId: "local", sessionId: "cutex.alice" } });
const chip = (check: Record<string, unknown>) => ({ key: KEY, resource: { kind: "agent", agent: { hostId: "local", sessionId: "cutex.alice" } }, level: "view", duration: "untilRevoked", check, failure: null });
const failed = (draft: string, code: string, check: Record<string, unknown>) => store.useMentionGrants.setState({
  drafts: { [draft]: { [KEY]: chip(check) } } as never, labels: { [KEY]: "example-director" },
  sending: { [draft]: { phase: "failed", error: { code, retryable: true }, key: KEY } } as never,
});

beforeEach(() => { logError.mockClear(); store.useMentionGrants.setState({ drafts: {}, offers: {}, labels: {}, sent: {}, grants: {}, sending: {} }); });

describe("six reasons", () => {
  it("maps host codes, check states and thrown error texts to their reason", () => {
    for (const c of ["featureUnsupported", "capability_required", "unsupported"]) expect(grantFallbackReason(c)).toBe("capability");
    for (const c of ["resourceNotFound", "archived", "notVisible"]) expect(grantFallbackReason(c)).toBe("unavailable");
    for (const c of ["denied", "peerPolicyDenied", "scopeEscalation"]) expect(grantFallbackReason(c)).toBe("denied");
    for (const c of ["peerUnavailable", "offline", "timeout", "Request timed out after 15000 ms", "fetch failed", "connect ECONNREFUSED 127.0.0.1:24270"]) expect(grantFallbackReason(c)).toBe("offline");
    expect(grantFallbackReason("receiptPending")).toBe("receiptPending");
    for (const c of ["invalidIntent", "bad mention grant preparation"]) expect(grantFallbackReason(c)).toBe("invalidIntent");
    // Codes with their own wording keep it.
    for (const c of ["staleRevision", "preparationExpired", "ownerRequired", "submissionNotFound", ""]) expect(grantFallbackReason(c)).toBeNull();
  });

  it("each reason reads differently, instead of one generic sentence", () => {
    const texts = ["featureUnsupported", "resourceNotFound", "denied", "peerUnavailable", "receiptPending", "invalidIntent"].map(c => failureText(t as never, c));
    expect(new Set(texts).size).toBe(6);
    expect(texts).toEqual(["capability", "unavailable", "denied", "offline", "receiptPending", "invalidIntent"].map(r => `mention-grants.reason.${r}`));
    expect(failureText(t as never, "Request timed out after 15000 ms")).toBe("mention-grants.reason.offline");
    expect(failureText(t as never, "staleRevision")).toBe("mention-grants.failure.staleRevision");
  });

  it("an invalidIntent with a reasonCode says which; without one, the plain 请求无效", () => {
    expect(failureText(t as never, "invalidIntent", null, "invalidFields")).toBe("mention-grants.reason.invalidIntent.invalidFields");
    expect(failureText(t as never, "invalidIntent", null, "targetHostMismatch")).toBe("mention-grants.reason.invalidIntent.targetHostMismatch");
    expect(failureText(t as never, "invalidIntent", null, "invalidArtifactLocator")).toBe("mention-grants.reason.invalidIntent.invalidArtifactLocator");
    expect(failureText(t as never, "invalidIntent", null, "somethingNew")).toBe("mention-grants.reason.invalidIntent");
    expect(failureText(t as never, "invalidIntent")).toBe("mention-grants.reason.invalidIntent");
  });

  it("the notice names the reason and shows the shared thing's name at 600", () => {
    failed("d1", "featureUnsupported", { state: "failed", code: "featureUnsupported", retryable: false });
    const box = document.createElement("div"); document.body.append(box);
    const root = createRoot(box);
    act(() => root.render(h(MentionGrantNotice, { draft: "d1", recipientHost: "local", offers: [], onRetry() {}, onReferenceOnly() {}, onShare() {} })));
    const alert = box.querySelector("[data-grant-failure]")!;
    expect(alert.getAttribute("data-grant-reason")).toBe("capability");
    expect(alert.textContent).toContain("mention-grants.reason.capability");
    const name = box.querySelector("[data-grant-failure-name]")!;
    expect(name.textContent).toBe("example-director"); expect(name.className).toContain("font-semibold");
    act(() => root.unmount()); box.remove();
  });
});

describe("the downgrade record", () => {
  it("only when a refusal is showing: stage from where it stopped, a code-shaped code, no text", () => {
    expect(downgradeRecord(store.useMentionGrants.getState(), "none")).toBeNull();
    failed("d2", "peerUnavailable", { state: "offline" });
    expect(downgradeRecord(store.useMentionGrants.getState(), "d2")).toEqual({ event: "mention-grant-downgrade", stage: "resolve", code: "peerUnavailable", reason: "offline" });
    failed("d3", "peerUnavailable", { state: "ready", existing: [], allowed: ["see"] });
    expect(downgradeRecord(store.useMentionGrants.getState(), "d3")?.stage).toBe("prepare");
    failed("d4", "denied", { state: "ready", existing: [], allowed: ["see"] });
    noteSubmitRefusal("d4");
    expect(downgradeRecord(store.useMentionGrants.getState(), "d4")).toMatchObject({ stage: "submit", reason: "denied" });
    // A thrown error's text (could quote a path) is recorded as "error", its reason kept.
    failed("d5", "connect ECONNREFUSED C:/Users/someone/secret", { state: "failed", code: "connect ECONNREFUSED C:/Users/someone/secret", retryable: true });
    expect(downgradeRecord(store.useMentionGrants.getState(), "d5")).toMatchObject({ code: "error", reason: "offline" });
    // The chip's resolve actionId and an invalidIntent's reasonCode go along (the host's check logs the same id).
    store.useMentionGrants.setState({
      drafts: { d7: { [KEY]: { ...chip({ state: "failed", code: "invalidIntent", retryable: false, reasonCode: "targetHostMismatch" }), actionId: "resolve-abc" } } } as never,
      sending: { d7: { phase: "failed", error: { code: "invalidIntent", retryable: false, reasonCode: "targetHostMismatch" }, key: KEY } } as never,
    });
    expect(downgradeRecord(store.useMentionGrants.getState(), "d7")).toEqual({ event: "mention-grant-downgrade", stage: "resolve", code: "invalidIntent", reason: "invalidIntent", reasonCode: "targetHostMismatch", actionId: "resolve-abc" });
  });

  it("「仅发送引用」 logs once through the desktop log; nothing for a plain reference", () => {
    failed("d6", "featureUnsupported", { state: "failed", code: "featureUnsupported", retryable: false });
    logDowngrade(store.useMentionGrants.getState(), "d6", logError);
    expect(logError).toHaveBeenCalledTimes(1);
    const entry = (logError.mock.calls[0] as unknown as [{ kind: string; message: string }])[0];
    expect(entry.kind).toBe("reported");
    expect(JSON.parse(entry.message)).toEqual({ event: "mention-grant-downgrade", stage: "resolve", code: "featureUnsupported", reason: "capability" });
    // A plain reference (no refusal showing) — e.g. its receipt lookup answering submissionNotFound — is not a downgrade.
    store.useMentionGrants.setState({ sending: {} });
    expect(logDowngrade(store.useMentionGrants.getState(), "d6", logError)).toBeNull();
    expect(logError).toHaveBeenCalledTimes(1);
  });
});

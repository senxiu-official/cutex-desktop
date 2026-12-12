// @vitest-environment jsdom
// An @ share of another host's agent while this host's cutex cannot reach that host (owner 2026-12-07: Remote's
// Tailscale login expired; the bar said 「主机暂时记不下这次共享」). Cross-host refusals name the host: unreachable →
// 「连不上 remote，共享没有发出」; persistenceUnavailable (what cutex r322 answers for an unreachable peer) is not read as
// 记不下 there. A same-host share keeps the storage wording. The (i) carries the host's raw code; 重试 stays.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key) }) }));
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => ({}) }));
vi.mock("../src/renderer/src/lib/artifactOrigins", () => ({ useArtifactWhere: () => null, useChipPeerHost: () => "remote" }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { failureCodeLine, failureText } = await import("../src/renderer/src/lib/mentionGrantMenu");
const store = await import("../src/renderer/src/lib/mentionGrantStore");
const { MentionGrantNotice } = await import("../src/renderer/src/components/MentionGrantNotice");
const { grantResourceKey } = await import("@cutex-desktop/cutex-client/mentions");

const t = (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key);

describe("failureText with the other host", () => {
  it("unreachable (peerUnavailable, peer_unreachable, a network error) names the host", () => {
    for (const code of ["peerUnavailable", "peer_unreachable", "offline", "fetch failed"]) expect(failureText(t, code, null, undefined, "remote")).toBe('mention-grants.failure.peerUnreachable:{"host":"remote"}');
  });
  it("persistenceUnavailable across hosts without a cause (an older host) is an unknown cause with its code, never a guess; on the same host, or with a cause (r323: a real storage failure), it is the storage wording", () => {
    expect(failureText(t, "persistenceUnavailable", null, undefined, "remote", "sqlite:14")).toBe("mention-grants.failure.persistenceUnavailable");
    expect(failureText(t, "persistenceUnavailable", null, undefined, "remote")).toBe('mention-grants.failure.peerIncomplete:{"host":"remote","code":"persistenceUnavailable"}');
    expect(failureText(t, "persistenceUnavailable", null, undefined, null)).toBe("mention-grants.failure.persistenceUnavailable");
    expect(failureText(t, "peerUnavailable")).toBe("mention-grants.reason.offline");
  });
  it("r323 codes: peerStoreUnavailable (this host's own cross-host store) and internal with its cause; an unknown code shows its cause", () => {
    expect(failureText(t, "peerStoreUnavailable", null, undefined, "remote", "peer_store_corrupt")).toBe("mention-grants.failure.peerStoreUnavailable");
    expect(failureText(t, "internal", null, undefined, "remote", "sqlite:2067")).toBe('mention-grants.failure.internal:{"code":"internal: sqlite:2067"}');
    expect(failureText(t, "internal")).toBe('mention-grants.failure.internal:{"code":"internal"}');
    expect(failureText(t, "brandNew", null, undefined, null, "why_x")).toBe('mention-grants.failure.generic:{"code":"brandNew: why_x"}');
    expect(failureCodeLine({ code: "peerUnavailable", cause: "peer_server_error", status: 503, remoteStatus: 500 })).toBe("peerUnavailable · peer_server_error · HTTP 503 · peer HTTP 500");
  });

  it("other codes keep their words; an unknown one shows itself", () => {
    expect(failureText(t, "staleRevision", null, undefined, "remote")).toBe("mention-grants.failure.staleRevision");
    expect(failureText(t, "weird_new_code", null, undefined, "remote")).toBe('mention-grants.failure.generic:{"code":"weird_new_code"}');
  });
});

describe("the bar above the input", () => {
  it("says it could not reach remote, keeps 重试, and its (i) holds the raw code and HTTP status", () => {
    const resource = { kind: "agent", agent: { hostId: "remote-host", sessionId: "cutex.kishi" } } as const;
    const key = grantResourceKey(resource);
    store.useMentionGrants.setState({
      drafts: { d: { [key]: { key, resource, level: "message", duration: "untilRevoked", check: { state: "ready" }, failure: null } } } as never,
      labels: { [key]: "岸宝@remote" },
      sending: { d: { phase: "failed", error: { code: "persistenceUnavailable", retryable: true, status: 503 }, key } } as never,
    });
    const div = document.createElement("div"); document.body.append(div);
    const root = createRoot(div);
    act(() => root.render(h(MentionGrantNotice, { draft: "d", recipientHost: "local", offers: [], onRetry: vi.fn(), onReferenceOnly: vi.fn(), onShare: vi.fn() })));
    const bar = div.querySelector("[data-grant-failure]")!;
    expect(bar.getAttribute("data-grant-failure")).toBe("persistenceUnavailable");
    expect(bar.textContent).toContain('mention-grants.failure.peerIncomplete:{"host":"remote","code":"persistenceUnavailable"}');
    expect(bar.textContent).not.toContain("failure.persistenceUnavailable");
    expect(div.querySelector("[data-grant-retry]")).not.toBeNull();
    expect(div.innerHTML).toContain("persistenceUnavailable · HTTP 503");
    act(() => root.unmount()); div.remove();
  });
});

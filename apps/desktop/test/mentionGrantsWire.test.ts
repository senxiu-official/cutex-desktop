// Mention grants v1 wire checks (cutex-client mentions/grants) and the draft rules (cutex-client mentions/grantDraft): rights per resource,
// what a send names and the standalone-link paste (the @ list's 成果 category: test/atCategories).
import { describe, expect, it } from "vitest";
import { asGrant, asGrantPage, asMentionGrantsSubmit, grantResourceKey, MENTION_GRANT_ERROR_CODES, MENTION_GRANT_FAILURE, mentionGrantFailureOf, normalizeRights, artifactLinkMarkdown, artifactLinks, chipAdds, chipBlocksSend, chipIdOf, citedKeys, defaultDuration, draftIntents, levelOf, needsApply, newChipGrant, pastedLinks, rightsOf, standaloneLink, type ChipGrant } from "@cutex-desktop/cutex-client/mentions";

const AF = "af-" + "a".repeat(32);
const ME = { hostId: "local", sessionId: "cutex.ag-me" };
const OTHER = { hostId: "remote", sessionId: "cutex.ag-other" };

describe("rights", () => {
  it("an artifact takes exactly read; an agent see plus message / delegate, sorted and deduplicated", () => {
    expect(normalizeRights("artifact", ["read"])).toEqual(["read"]);
    expect(normalizeRights("artifact", ["see"])).toBeNull();
    expect(normalizeRights("agent", ["delegate", "see", "see"])).toEqual(["see", "delegate"]);
    expect(normalizeRights("agent", ["message"])).toBeNull();
    expect(normalizeRights("agent", ["see", "read"])).toBeNull();
    expect(normalizeRights("agent", ["see", "nope"])).toBeNull();
  });
  it("levels: 可查看 / 可发消息 / 可委托 each include the ones before; read-only lasts until revoked, contact seven days with Apply", () => {
    expect(rightsOf("view", "artifact")).toEqual(["read"]);
    expect(rightsOf("message", "agent")).toEqual(["see", "message"]);
    expect(rightsOf("delegate", "agent")).toEqual(["see", "message", "delegate"]);
    expect(levelOf(["see", "message"], "agent")).toBe("message");
    expect(defaultDuration("view")).toBe("untilRevoked");
    expect(defaultDuration("delegate")).toBe("7d");
    expect(needsApply("view")).toBe(false);
    expect(needsApply("message")).toBe(true);
  });
});

describe("what a send names", () => {
  const agentChip = (patch: Partial<ChipGrant> = {}): ChipGrant => ({ ...newChipGrant({ kind: "agent", agent: OTHER }), ...patch });
  it("a checked chip that adds access becomes one intent; an existing-enough reach or 仅引用 does not", () => {
    const ready = agentChip({ check: { state: "ready", existing: [], allowed: ["see", "message", "delegate"] } });
    const enough = agentChip({ check: { state: "sufficient", existing: ["see"] } });
    const plain = agentChip({ level: "reference", check: { state: "ready", existing: [], allowed: ["see"] } });
    const cited = new Set([ready.key]);
    expect(chipAdds(ready)).toBe(true);
    expect(chipAdds(enough)).toBe(false);
    expect(chipAdds(plain)).toBe(false);
    const intents = draftIntents({ [ready.key]: ready }, cited, ME);
    expect(intents).toEqual([{ chipId: chipIdOf(ready.key), recipient: ME, resource: ready.resource, rights: ["see"], duration: "untilRevoked" }]);
    // No longer in the draft: not sent.
    expect(draftIntents({ [ready.key]: ready }, new Set(), ME)).toEqual([]);
    // The intents pass main's check.
    expect(asMentionGrantsSubmit({ version: 1, items: intents.map(intent => ({ intent })) })).not.toBeNull();
  });
  it("an unchecked, offline or disallowed chip holds the send; a level the host allows does not", () => {
    expect(chipBlocksSend(agentChip())).toBe(true);
    expect(chipBlocksSend(agentChip({ check: { state: "offline" } }))).toBe(true);
    expect(chipBlocksSend(agentChip({ level: "delegate", check: { state: "ready", existing: [], allowed: ["see"] } }))).toBe(true);
    expect(chipBlocksSend(agentChip({ level: "message", check: { state: "ready", existing: [], allowed: ["see", "message"] } }))).toBe(false);
    expect(chipBlocksSend(agentChip({ level: "reference", check: { state: "offline" } }))).toBe(false);
  });
  it("main refuses a bad batch: duplicate chips, too many, self-grant, a wrong right", () => {
    const intent = { chipId: "c1", recipient: ME, resource: { kind: "agent", agent: OTHER }, rights: ["see"], duration: "7d" };
    expect(asMentionGrantsSubmit({ version: 1, items: [{ intent }, { intent }] })).toBeNull();
    expect(asMentionGrantsSubmit({ version: 1, items: Array.from({ length: 33 }, (_, i) => ({ intent: { ...intent, chipId: `c${i}` } })) })).toBeNull();
    expect(asMentionGrantsSubmit({ version: 1, items: [{ intent: { ...intent, resource: { kind: "agent", agent: ME } } }] })).toBeNull();
    expect(asMentionGrantsSubmit({ version: 1, items: [{ intent: { ...intent, resource: { kind: "artifact", hostId: "local", artifactId: AF, version: 2 }, rights: ["see"] } }] })).toBeNull();
    expect(asMentionGrantsSubmit({ version: 1, items: [{ intent: { ...intent, duration: "1y" } }] })).toBeNull();
  });
  it("cited keys follow the chips still in the text", () => {
    const text = `see [@other](cutex:agent/${OTHER.sessionId}) and ${artifactLinkMarkdown("plan.md", AF, 3)}`;
    const keys = citedKeys(text, () => "remote", "local");
    expect(keys).toEqual(new Set([grantResourceKey({ kind: "agent", agent: OTHER }), grantResourceKey({ kind: "artifact", hostId: "local", artifactId: AF, version: 3 })]));
    expect(artifactLinks(text)[0]).toMatchObject({ label: "plan.md v3", version: 3 });
  });
});

describe("paste", () => {
  it("one canonical link on its own becomes a chip; a paragraph keeps its links as text (each can be shared)", () => {
    expect(standaloneLink(`  cutex:artifact/${AF}@4 `)).toMatchObject({ kind: "artifact", version: 4 });
    expect(standaloneLink(`[@other](cutex:agent/${OTHER.sessionId})`)).toMatchObject({ kind: "agent", id: OTHER.sessionId, name: "other" });
    expect(standaloneLink(`cutex:artifact/${AF}@latest`)).toMatchObject({ version: "latest" });
    expect(standaloneLink(`look at cutex:artifact/${AF}@4`)).toBeNull();
    expect(standaloneLink(`cutex:artifact/${AF}@4\ncutex:artifact/${AF}@5`)).toBeNull();
    expect(standaloneLink("cutex:artifact/af-nothex@4")).toBeNull();
    const block = `> quote [plan v2](cutex:artifact/${AF}@2)\n\`\`\`\ncutex:agent/${OTHER.sessionId}\n\`\`\``;
    expect(pastedLinks(block).map(l => l.kind)).toEqual(["artifact", "agent"]);
  });
  // 2026-12-14 (Ctrl+K / right-click reuse this): a bare link in prose ends at CJK punctuation, curly quotes or an
  // ellipsis, and trailing ASCII sentence punctuation is not part of it.
  it("a bare link in prose ends where the sentence does", () => {
    for (const text of [`复测单 cutex:artifact/${AF}@4。`, `“cutex:artifact/${AF}@4”`, `见cutex:artifact/${AF}@4…`, `see cutex:artifact/${AF}@4.`, `(cutex:artifact/${AF}@4), next`, `「cutex:artifact/${AF}@4」`]) {
      const [link, ...rest] = pastedLinks(text);
      expect(rest, text).toEqual([]);
      expect(link, text).toMatchObject({ kind: "artifact", artifactId: AF, version: 4, raw: `cutex:artifact/${AF}@4` });
      expect(text.slice(link!.start, link!.end)).toBe(link!.raw);
    }
    expect(standaloneLink(`cutex:artifact/${AF}@4.`)).toBeNull();
  });
  // Review 0810850a P2·3: an agent link keeps its host name as written (host names may end in punctuation or hold CJK).
  it("a bare agent link keeps a host name ending in punctuation", () => {
    for (const host of ["H.", "Mac!", "box,", "主机。", "eva:", "a…"]) {
      const raw = `cutex:agent/${OTHER.sessionId}@${host}`;
      expect(standaloneLink(raw), host).toMatchObject({ kind: "agent", id: OTHER.sessionId, host, raw });
      expect(pastedLinks(`see ${raw}`)[0], host).toMatchObject({ host, raw });
    }
    expect(standaloneLink(`[@other@H.](cutex:agent/${OTHER.sessionId}@H.)`)).toMatchObject({ host: "H.", name: "other" });
    // Linear on a long punctuation run.
    const long = `cutex:artifact/${AF}@4${".".repeat(200000)}x`;
    const t0 = performance.now();
    pastedLinks(long);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe("answers", () => {
  const grant = {
    grantId: "g1", parentId: null, depth: 0, revision: 2, recipient: ME, resource: { kind: "artifact", hostId: "local", artifactId: AF, version: 4 },
    rights: ["read"], issuer: { kind: "owner", hostId: "local" }, createdAt: "2026-11-28T01:00:00Z", expiresAt: null, revokedAt: null,
    originMessageId: "m1", state: "active", sync: "confirmed", childCount: 1,
  };
  it("a grant and a page parse; anything off is refused", () => {
    expect(asGrant(grant)).toMatchObject({ grantId: "g1", rights: ["read"] });
    expect(asGrant({ ...grant, state: "gone" })).toBeNull();
    expect(asGrantPage({ items: [grant], nextCursor: "n" })).toMatchObject({ nextCursor: "n" });
    expect(asGrantPage({ items: Array(101).fill(grant), nextCursor: null })).toBeNull();
  });
  it("a send refusal travels through the error message", () => {
    expect(mentionGrantFailureOf(new Error(`Error invoking remote method 'submit': Error: ${MENTION_GRANT_FAILURE}{"code":"peerUnavailable","retryable":true,"chipId":"chip-1"}`)))
      .toEqual({ code: "peerUnavailable", retryable: true, chipId: "chip-1" });
    expect(mentionGrantFailureOf(new Error("other"))).toBeNull();
  });
});

describe("r305 refusals", () => {
  it("a lapsed preparation, an interrupted dispatch and an unrecorded grant each have their own words (not 共享失败)", async () => {
    const { failureText } = await import("../src/renderer/src/lib/mentionGrantMenu");
    const t = ((k: string, v?: Record<string, unknown>) => (v ? `${k}:${JSON.stringify(v)}` : k)) as never;
    for (const code of ["preparationExpired", "dispatchInterrupted", "persistenceUnavailable"]) {
      expect(MENTION_GRANT_ERROR_CODES as readonly string[]).toContain(code);
      expect(failureText(t, code)).toBe(`mention-grants.failure.${code}`);
    }
    expect(failureText(t, "laterCode")).toBe('mention-grants.failure.generic:{"code":"laterCode"}');
    const refusal = mentionGrantFailureOf(new Error(MENTION_GRANT_FAILURE + JSON.stringify({ code: "persistenceUnavailable", retryable: true, status: 503 })));
    expect(refusal).toMatchObject({ code: "persistenceUnavailable", retryable: true });
  });
});

// @vitest-environment jsdom
// Ctrl+K by artifact ID (owner 2026-12-14): a whole ID in any written form resolves on the hosts and shows
// 「打开这个成果」 first, from any project; when nothing can open it the row says why.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { artifactIdQuery } from "../src/renderer/src/lib/artifactIdQuery";
import { parseArtifactRef } from "../src/shared/artifactStore";
import { DIRECT_DEBOUNCE_MS, directArtifactItems, directHidden, isDirectPending, useDirectArtifacts, withDirectArtifacts, type DirectLookup, type DirectResult, type ResolveArtifact } from "../src/renderer/src/modules/quick-switch/direct";
import type { QsScope } from "../src/renderer/src/modules/quick-switch/model";
import type { QsItem, QsSection } from "../src/renderer/src/modules/quick-switch/model";

const ID = "af-b4b1545a57ae4b0a88e07aaef8740c0f";
const t = (key: string, vars?: Record<string, string | number>) => (vars ? `${key}(${Object.entries(vars).map(([k, v]) => `${k}=${v}`).join(",")})` : key);

describe("artifactIdQuery", () => {
  it("reads every written form of a whole ID", () => {
    for (const q of [`cutex:artifact/${ID}@4`, `${ID}@4`, ` ${ID.toUpperCase().replace("AF-", "af-")}@4 `, `[复测单](cutex:artifact/${ID}@4)`, `<cutex:artifact/${ID}@4>`]) {
      expect(artifactIdQuery(q), q).toEqual({ artifactId: ID, ref: `${ID}@4` });
    }
    expect(artifactIdQuery(ID)).toEqual({ artifactId: ID, ref: `${ID}@latest` });
    expect(artifactIdQuery(ID.slice(3))).toEqual({ artifactId: ID, ref: `${ID}@latest` });
    expect(artifactIdQuery(`${ID}@latest`)?.ref).toBe(`${ID}@latest`);
  });
  // Review 0005c0c1 P2·7: Chinese quotes, brackets and an ellipsis around a pasted link are not part of the key.
  it("reads a link quoted or followed by CJK punctuation", () => {
    for (const q of [`“cutex:artifact/${ID}@4”`, `‘cutex:artifact/${ID}@4’`, `「cutex:artifact/${ID}@4」。`, `cutex:artifact/${ID}@4…`, `cutex:artifact/${ID}@4.`, `（${ID}@4）`, `“${ID}@4”`]) {
      const found = artifactIdQuery(q);
      expect(found, q).toEqual({ artifactId: ID, ref: `${ID}@4` });
      expect(parseArtifactRef(found!.ref), q).not.toBeNull();
    }
  });
  it("leaves fragments, other kinds and prose to the normal match", () => {
    for (const q of ["af-b4b1545a", `${ID}0`, `cutex:service/${ID}`, `复测单 ${ID}`, `${ID}@0`, ""]) expect(artifactIdQuery(q), q).toBeNull();
  });
});

describe("direct artifact rows", () => {
  const query = artifactIdQuery(`cutex:artifact/${ID}@4`)!;
  const ok = (hostId: string): DirectLookup => ({ hostId, state: "done", item: { ref: query.ref, ok: true, artifactId: ID, name: "复测单.md", kind: "report", version: 4, latestVersion: 5, mediaType: "text/markdown", archived: false } });
  const missing = (hostId: string): DirectLookup => ({ hostId, state: "done", item: { ref: query.ref, ok: false, error: "artifact_not_found" } });

  it("opens the version written, on the host that has it", () => {
    const [item, ...rest] = directArtifactItems(query, [missing("a"), ok("b")], t);
    expect(rest).toEqual([]);
    expect(item).toMatchObject({ id: `artifact:b:${ID}`, title: "复测单.md", target: { kind: "artifact", hostId: "b", ref: `${ID}@4` } });
    expect(item!.disabled).toBeFalsy();
    expect(item!.subtitle).toContain("quick-switch.direct.open(n=4");
  });
  it("says why when nothing can open it", () => {
    const one = (lookups: DirectLookup[]) => directArtifactItems(query, lookups, t)[0]!;
    expect(one([{ hostId: "a", state: "pending" }, missing("b")])).toMatchObject({ disabled: true, title: expect.stringContaining("quick-switch.direct.looking") });
    expect(one([missing("a"), { hostId: "b", state: "done", item: { ref: query.ref, ok: false, error: "forbidden" } }])).toMatchObject({ disabled: true, title: expect.stringContaining("direct.forbidden"), subtitle: "quick-switch.direct.forbiddenSub" });
    expect(one([missing("a")])).toMatchObject({ disabled: true, subtitle: "quick-switch.direct.notFoundSub" });
    expect(one([{ hostId: "a", state: "pending" }])).toSatisfy(isDirectPending);
    expect(one([missing("a")])).not.toSatisfy(isDirectPending);
    expect(one([])).toMatchObject({ disabled: true, subtitle: "quick-switch.direct.noHost" });
  });
  // P2·5: one host not found and another timing out (or answering nothing) is not 「都没有」.
  it("does not claim not-found while a host did not answer", () => {
    const one = (lookups: DirectLookup[]) => directArtifactItems(query, lookups, t, (hostId) => `Host ${hostId}`)[0]!;
    expect(one([missing("a"), { hostId: "b", state: "error", error: "timeout" }])).toMatchObject({ disabled: true, title: expect.stringContaining("direct.incomplete"), subtitle: "quick-switch.direct.incompleteSub(hosts=Host b,reason=timeout)" });
    expect(one([missing("a"), { hostId: "b", state: "error", error: null }])).toMatchObject({ subtitle: "quick-switch.direct.incompleteSub(hosts=Host b,reason=quick-switch.direct.noAnswer)" });
    expect(one([missing("a"), missing("b")])).toMatchObject({ subtitle: "quick-switch.direct.notFoundSub" });
  });
  // P2·8: a listed row of this ID from a host that just refused it is not shown (cached names are not access).
  it("drops listed rows of hosts that refused the ID", () => {
    const forbidden: DirectLookup = { hostId: "b", state: "done", item: { ref: query.ref, ok: false, error: "forbidden" } };
    const hidden = directHidden(query, [forbidden, ok("c")]);
    expect([...hidden]).toEqual([`artifact:b:${ID}`]);
    const listed: QsItem = { id: `artifact:b:${ID}`, kind: "artifact", title: "旧名字.md", rank: 0, target: { kind: "artifact", hostId: "b", ref: `${ID}@latest`, name: "旧名字.md" } };
    const refused = directArtifactItems(query, [forbidden], t);
    const out = withDirectArtifacts([{ id: "artifact", rows: [{ item: listed, ranges: [] }], total: 1 }], refused, "all", directHidden(query, [forbidden]));
    expect(out[0]!.rows.map((r) => r.item.title)).toEqual([expect.stringContaining("direct.forbidden")]);
  });
  it("goes first under 成果, without the same artifact twice, only in its scopes", () => {
    const listed: QsItem = { id: `artifact:b:${ID}`, kind: "artifact", title: "复测单.md", rank: 0, target: { kind: "artifact", hostId: "b", ref: `${ID}@latest`, name: "复测单.md" } };
    const other: QsItem = { id: "artifact:b:af-other", kind: "artifact", title: "x", rank: 1, target: { kind: "artifact", hostId: "b", ref: "af-other@latest", name: "x" } };
    const agent: QsItem = { id: "agent:1", kind: "agent", title: "Eva", rank: 0, target: { kind: "agent", hostId: "b", sessionId: "s" } };
    const sections: QsSection[] = [{ id: "agent", rows: [{ item: agent, ranges: [] }], total: 1 }, { id: "artifact", rows: [{ item: listed, ranges: [] }, { item: other, ranges: [] }], total: 2 }];
    const direct = directArtifactItems(query, [ok("b")], t);
    const out = withDirectArtifacts(sections, direct, "all");
    expect(out.map((s) => s.id)).toEqual(["artifact", "agent"]);
    expect(out[0]!.rows.map((r) => r.item.target)).toEqual([direct[0]!.target, other.target]);
    expect(withDirectArtifacts(sections, direct, "agent")).toEqual(sections);
    expect(withDirectArtifacts([], direct, "artifact").map((s) => s.rows.length)).toEqual([1]);
  });
});

// P2·6: only in the 全部 / 成果 scopes; a version typed digit by digit asks once, after the query settles; a ref asked
// before is not asked again while the palette is open.
describe("useDirectArtifacts", () => {
  let host: HTMLDivElement | null = null;
  afterEach(() => {
    vi.useRealTimers();
    host?.remove();
  });
  function harness(resolve: ResolveArtifact) {
    vi.useFakeTimers();
    host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const out: { last: DirectResult | null } = { last: null };
    const Probe = ({ q, scope }: { q: string; scope: QsScope }) => {
      out.last = useDirectArtifacts(q, [{ id: "a", label: "A" }, { id: "b", label: "B" }], resolve, t, scope);
      return null;
    };
    const render = (q: string, scope: QsScope = "all") => act(() => root.render(h(Probe, { q, scope })));
    return { out, render, unmount: () => act(() => root.unmount()) };
  }
  const answer: ResolveArtifact = async (_hostId, ref) => [{ ref, ok: false, error: "artifact_not_found" }];

  it("asks nothing outside its scopes", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const resolve = vi.fn(answer);
    const { out, render, unmount } = harness(resolve);
    render(`cutex:artifact/${ID}@4`, "agent");
    await act(async () => void vi.advanceTimersByTime(DIRECT_DEBOUNCE_MS * 4));
    expect(resolve).not.toHaveBeenCalled();
    expect(out.last!.items).toEqual([]);
    unmount();
  });
  it("debounces a version typed digit by digit and asks each host once per ref", async () => {
    const resolve = vi.fn(answer);
    const { out, render, unmount } = harness(resolve);
    for (const v of ["1", "12", "123", "1234"]) {
      render(`${ID}@${v}`);
      await act(async () => void vi.advanceTimersByTime(DIRECT_DEBOUNCE_MS / 3));
    }
    expect(resolve).not.toHaveBeenCalled();
    expect(out.last!.items[0]).toSatisfy(isDirectPending);
    await act(async () => void vi.advanceTimersByTime(DIRECT_DEBOUNCE_MS));
    expect(resolve.mock.calls).toEqual([["a", `${ID}@1234`], ["b", `${ID}@1234`]]);
    expect(out.last!.items[0]!.subtitle).toBe("quick-switch.direct.notFoundSub");
    // Away and back: answered already.
    render("x");
    render(`${ID}@1234`);
    await act(async () => void vi.advanceTimersByTime(DIRECT_DEBOUNCE_MS * 2));
    expect(resolve).toHaveBeenCalledTimes(2);
    unmount();
  });
});

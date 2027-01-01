// Agent mentions resolve to the agent they name (owner 2026-12-07, lib/agentLink): the session ID first (also a
// shortened `cutex.…suffix`), then the exact name on its host / in its project; ambiguous or unknown stays text.
import { describe, expect, it } from "vitest";
import { agentTextParts, resolveAgentRef, resolveAgentRefCached, type AgentRefEntry } from "../src/renderer/src/lib/agentLink";

const ID_A = "cutex.aaaaaaaa-0000-4000-8000-000000fe61cc";
const ID_B = "cutex.bbbbbbbb-0000-4000-8000-0000009bf30b";
const ID_C = "cutex.cccccccc-0000-4000-8000-00000000c0de";
const ID_D = "cutex.dddddddd-0000-4000-8000-00000000d0d0";
const entry = (id: string, name: string, hostId: string, projectId: string | null, lifecycle = "active"): AgentRefEntry =>
  ({ hostId, session: { cutexSessionId: id, displayName: name, formalAgentName: null, lifecycle } as never, row: { projectId } });
const index = new Map<string, AgentRefEntry>([
  [ID_A, entry(ID_A, "Alice", "local", "cutex-e")],
  [ID_B, entry(ID_B, "Kai", "local", null)],
  [ID_C, entry(ID_C, "Kai", "remote", "ops")],
  [ID_D, entry(ID_D, "Old", "local", "cutex-e", "retired")],
]);

describe("resolveAgentRef", () => {
  it("by full ID, on any host", () => {
    expect(resolveAgentRef(index, { id: ID_C })?.hostId).toBe("remote");
    expect(resolveAgentRef(index, { id: ID_D })?.session.lifecycle).toBe("retired");
  });
  it("a full ID not in the lists is unknown — never matched by its name", () => {
    expect(resolveAgentRef(index, { id: "cutex.eeeeeeee-0000-4000-8000-000000000000", name: "Alice" })).toBeNull();
  });
  it("a shortened ID resolves by its suffix when only one agent ends so", () => {
    expect(resolveAgentRef(index, { id: "cutex.…fe61cc" })?.session.cutexSessionId).toBe(ID_A);
    expect(resolveAgentRef(index, { id: "cutex....9bf30b" })?.session.cutexSessionId).toBe(ID_B);
  });
  it("a name: exact, within the host / project; ambiguous stays unresolved", () => {
    expect(resolveAgentRef(index, { name: "Kai" })).toBeNull();
    expect(resolveAgentRef(index, { name: "Kai", hostId: "remote" })?.session.cutexSessionId).toBe(ID_C);
    expect(resolveAgentRef(index, { name: "@Alice", projectId: "cutex-e" })?.session.cutexSessionId).toBe(ID_A);
    expect(resolveAgentRef(index, { name: "alice" })).toBeNull();
    expect(resolveAgentRef(index, { name: "Alice", projectId: "ops" })).toBeNull();
  });
  it("a live agent wins over an archived namesake", () => {
    const withOld = new Map(index).set("cutex.ffffffff-0000-4000-8000-00000000ffff", entry("cutex.ffffffff-0000-4000-8000-00000000ffff", "Old", "local", "cutex-e"));
    expect(resolveAgentRef(withOld, { name: "Old" })?.session.lifecycle).toBe("active");
  });
  it("the cached form answers the same and remembers per index", () => {
    expect(resolveAgentRefCached(index, { name: "Kai", hostId: "local" })).toBe(resolveAgentRef(index, { name: "Kai", hostId: "local" }));
    expect(resolveAgentRefCached(index, { name: "Kai", hostId: "local" })).toBe(index.get(ID_B));
  });
});

describe("agentTextParts", () => {
  it("name（cutex.…id） and name (cutex.id)", () => {
    expect(agentTextParts("主人启动了成员 audit-fixes-ui（cutex.…fe61cc）。")).toEqual([
      { kind: "text", text: "主人启动了成员 " },
      { kind: "agent", raw: "audit-fixes-ui（cutex.…fe61cc）", name: "audit-fixes-ui", id: "cutex.…fe61cc", at: false },
      { kind: "text", text: "。" },
    ]);
    expect(agentTextParts(`Started Kai (${ID_B}) now`)[1]).toMatchObject({ kind: "agent", name: "Kai", id: ID_B });
  });
  it("a bare full ID, and @name (not an e-mail; a sentence's dot is not the name's)", () => {
    expect(agentTextParts(`see ${ID_A}`)[1]).toMatchObject({ kind: "agent", id: ID_A, name: null });
    expect(agentTextParts("ask @Kai.").map((p) => p.kind === "agent" ? p.raw : p.text)).toEqual(["ask ", "@Kai", "."]);
    expect(agentTextParts("mail me at a@b.com")).toEqual([{ kind: "text", text: "mail me at a@b.com" }]);
  });
  it("plain text stays one part", () => {
    expect(agentTextParts("nothing to link (cutex)")).toEqual([{ kind: "text", text: "nothing to link (cutex)" }]);
  });
});

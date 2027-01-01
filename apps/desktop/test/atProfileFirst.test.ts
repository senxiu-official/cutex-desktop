// Owner 2026-12-11: `@Amiya` — Profile 在前 by default (typed queries too), an exact name match first in each group.
import { describe, expect, it } from "vitest";
import { atEntries, exactMatchFirst, agentMentionCandidates, type MentionHost } from "@cutex-desktop/cutex-client/mentions";
import { migrateAtMentionOrder } from "../src/renderer/src/lib/prefs";

describe("@ list order default", () => {
  it("an order stored before the change becomes 「Profile 在前」; a choice made after it stays", () => {
    expect(migrateAtMentionOrder(undefined, undefined)).toBe("profiles");
    expect(migrateAtMentionOrder("agents", undefined)).toBe("profiles");
    expect(migrateAtMentionOrder("profiles", undefined)).toBe("profiles");
    expect(migrateAtMentionOrder("agents", 1)).toBe("agents");
    expect(migrateAtMentionOrder("profiles", 1)).toBe("profiles");
  });

  it("the order applies with a typed query", () => {
    const list = atEntries("all", "profiles", { agents: ["Amiya-model-review", "Amiya"], profilesPreview: ["P:Amiya"], profilesAll: ["P:Amiya"], projects: [], files: [] });
    expect(list.entries.map((e) => e.kind)).toEqual(["profile", "agent", "agent"]);
  });
});

describe("exact name first", () => {
  it("moves exact (case-insensitive) matches to the front, keeping the rest in order", () => {
    expect(exactMatchFirst(["Amiya-model-review", "Amiya", "Amiya-shoes-2", "amiya"], "Amiya", (n) => [n])).toEqual(["Amiya", "amiya", "Amiya-model-review", "Amiya-shoes-2"]);
    expect(exactMatchFirst(["b", "a"], "", (n) => [n])).toEqual(["b", "a"]);
  });

  it("agent candidates: the agent named Amiya before Amiya-model-review", () => {
    const session = (id: string, name: string) => ({ cutexSessionId: id, displayName: name, formalAgentName: name, visible: true, lifecycle: "active", runtime: { status: "offline" } });
    const host: MentionHost = { id: "local", label: "HOST-A", connected: true, sidebar: { active: [session("cutex.ag-review", "Amiya-model-review"), session("cutex.ag-amiya", "Amiya"), session("cutex.ag-shoes", "Amiya-shoes-2")] as never } };
    expect(agentMentionCandidates([host], "local", "cutex.ag-me", "Amiya").map((c) => c.name)).toEqual(["Amiya", "Amiya-model-review", "Amiya-shoes-2"]);
  });
});

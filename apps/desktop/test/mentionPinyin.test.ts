import { beforeAll, describe, expect, it } from "vitest";
import type { SessionResource } from "@cutex-desktop/protocol";
import { agentMentionCandidates, agentMentionInsert, literalMentionFirst, type MentionHost } from "@cutex-desktop/cutex-client/mentions";
import { loadPinyin, pinyinUnits, type PinyinLib } from "../src/renderer/src/lib/pinyin";
import { mentionPinyinPrefix } from "../src/renderer/src/lib/useMentionPinyin";
import { peerMentionCandidates, type PeerDirectory } from "../src/renderer/src/lib/peerMentions";

let lib: PinyinLib;
beforeAll(async () => {
  lib = (await loadPinyin())!;
  expect(lib).toBeTruthy();
});

describe("agent mention pinyin prefixes", () => {
  it.each(["xiaoai", "XA", "Xiao", "xAi", "xiaoa", "xi"])("matches 小爱 with %s", query => {
    expect(mentionPinyinPrefix(query, lib)("小爱")).toBe(true);
  });

  it("starts at the first unit, accepts either reading and keeps Latin letters and digits", () => {
    expect(mentionPinyinPrefix("ai", lib)("小爱")).toBe(false);
    expect(mentionPinyinPrefix("xiaai", lib)("小爱")).toBe(false);
    expect(mentionPinyinPrefix("chongq", lib)("重庆")).toBe(true);
    expect(mentionPinyinPrefix("ZQ", lib)("重庆")).toBe(true);
    expect(mentionPinyinPrefix("cutex-XA-3", lib)("cutex-小爱-3")).toBe(true);
    expect(mentionPinyinPrefix("ca3", lib)("cutex-Alice-3")).toBe(false);
  });

  it("also starts at dash or underscore boundaries, including later segments", () => {
    const xa = mentionPinyinPrefix("xa", lib);
    expect(xa("PA-小爱")).toBe(true);
    expect(xa("cutex-小爱-3")).toBe(true);
    expect(mentionPinyinPrefix("XiaoAi", lib)("团队-PA_小爱")).toBe(true);
    expect(mentionPinyinPrefix("Xai", lib)("PA_小爱")).toBe(true);
    expect(mentionPinyinPrefix("zhongq", lib)("a-b-重庆")).toBe(true);
    expect(xa("PA小爱")).toBe(false);
    expect(xa("PA.小爱")).toBe(false);
    expect(xa("PA-大小爱")).toBe(false);
    expect(mentionPinyinPrefix("ai", lib)("PA-小爱")).toBe(false);
  });
});

it("evicts the least recently used reading without losing the rest of the cache", () => {
  const hot = pinyinUnits("常用", lib);
  const cold = pinyinUnits("旧名", lib);
  for (let i = 0; i < 3998; i++) pinyinUnits("cache-" + i, lib);
  expect(pinyinUnits("常用", lib)).toBe(hot);
  pinyinUnits("新名", lib);
  expect(pinyinUnits("常用", lib)).toBe(hot);
  expect(pinyinUnits("旧名", lib)).not.toBe(cold);
});

const session = (id: string, displayName: string, fields = {}) =>
  ({ cutexSessionId: "cutex.ag-" + id, displayName, ...fields }) as SessionResource;
const hosts: MentionHost[] = [
  { id: "local", label: "Local", connected: true, sidebar: {
    active: [session("one", "小爱", { displayNameOverride: "小爱", formalAgentName: "cutex-Alice-3" }),
      session("two", "Alias", { formalAgentName: "小艾" }), session("three", "Alias2", { threadName: "小安" })],
    hostRows: { self: { projectId: "p", kind: "Agent" }, "cutex.ag-one": { projectId: "p", kind: "Agent" } },
  } },
  { id: "other", label: "Remote", connected: true, sidebar: { active: [session("four", "XA-team"), session("five", "小爱")] } },
];
const dirs: PeerDirectory[] = [{ peerId: "far", label: "Far", connectedHere: false,
  agents: ["小爱", "XA-bot"].map((name, i) => ({ cutexSessionId: "cutex.ag-peer" + i, name, short: "p" + i, status: "idle", runtime: "codex" })),
}];

it("matches display, formal and thread names across projects and hosts, without changing inserted identities", () => {
  const candidates = (query: string, limit = 50) =>
    agentMentionCandidates(hosts, "local", "self", query, limit, [], undefined, mentionPinyinPrefix(query, lib));
  expect(candidates("xa", 1)[0]?.name).toBe("XA-team");
  const ids = candidates("xa").map(c => c.id);
  expect(ids.slice(0, 2)).toEqual(["cutex.ag-four", "cutex.ag-one"]);
  expect(ids.slice(2).sort()).toEqual(["cutex.ag-five", "cutex.ag-three", "cutex.ag-two"]);
  expect(agentMentionInsert(candidates("xiaoai")[0]!, "local")).toBe("[@cutex-Alice-3](cutex:agent/cutex.ag-one)");
  expect(candidates("alICe-3").map(c => c.id)).toEqual(["cutex.ag-one"]);
  expect(candidates("ag-two").map(c => c.id)).toEqual(["cutex.ag-two"]);
  expect(candidates("ca3")).toEqual([]);
});

it("keeps direct results during loading and before pinyin across peer directories", () => {
  const literal = agentMentionCandidates(hosts, "local", "self", "xa");
  expect(literal.map(c => c.name)).toEqual(["XA-team"]);
  const prefix = mentionPinyinPrefix("xa", lib);
  const connected = agentMentionCandidates(hosts, "local", "self", "xa", 50, [], undefined, prefix);
  const peers = peerMentionCandidates(dirs, "xa", [], undefined, 20, prefix);
  expect(peers.map(c => c.label)).toEqual(["XA-bot@Far", "小爱@Far"]);
  expect([...connected, ...peers].sort(literalMentionFirst).slice(0, 3).map(c => c.label))
    .toEqual(["XA-team@Remote", "XA-bot@Far", "小爱"]);
  expect(peerMentionCandidates(dirs, "xa", [], undefined, 1, prefix)).toEqual(peers.slice(0, 1));
});

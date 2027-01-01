// cutex's agent identity event (r336 long-session cache, memory/identity_note.rs): one 「身份已更新 · 当前：…」 line,
// nothing inferred about what changed (Director 2026-12-15, review of 4a51fcc6); unknown fields (nested too) as written;
// only by the metadata cutex sets, never the text alone (lib/agentIdentity).
import { describe, expect, it } from "vitest";
import { identityDetails, identityLine, isIdentityEvent, parseIdentity, type AgentIdentity } from "../src/renderer/src/lib/agentIdentity";
import { systemInputLine, type SystemInputContext } from "../src/renderer/src/lib/systemInputLine";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";

const TERMS: Record<string, Record<string, string>> = { zh: { director: "主管", operator: "副主管", agent: "智能体" }, en: { director: "director", operator: "deputy", agent: "agent" } };
const t = (words: Record<string, string>) => (key: string, vars: Record<string, string | number> = {}) => {
  const terms = TERMS[words === zhCN ? "zh" : "en"]!;
  return (words[key] ?? key)
    .replace(/\{\{([A-Za-z]+)\}\}/g, (_all, name: string) => { const w = terms[name.toLowerCase()] ?? name; return name[0] === name[0]!.toUpperCase() ? w[0]!.toUpperCase() + w.slice(1) : w; })
    .replace(/\{(\w+)\}/g, (all, name: string) => (name in vars ? String(vars[name]) : all));
};
const zh = t(zhCN) as Parameters<typeof identityLine>[0];
const english = t(en) as Parameters<typeof identityLine>[0];
const text = (fields: Record<string, unknown>, guidance = "") => `Current Cutex agent identity\n${JSON.stringify(fields)}${guidance ? `\n\n${guidance}` : ""}`;
const project = { id: "cutex-e", name: "cutex-desktop" };
const MEMBER = { sessionId: "cutex.eva", name: "eva-draft", project, role: "member", profile: { name: "Sol", defaultModel: "gpt-5.5", defaultReasoning: "medium" } };
const DIRECTOR = { ...MEMBER, name: "Eva", role: "Director of project cutex-desktop" };
const id = (fields: Record<string, unknown>, guidance = ""): AgentIdentity => parseIdentity(text(fields, guidance))!;

describe("agent identity event", () => {
  it("reads account first, preserving legacy events and unknown details under their original paths", () => {
    const { profile, ...base } = DIRECTOR;
    const current = id({ ...base, account: profile });
    expect(current).toEqual(id(DIRECTOR));
    expect(current).toEqual(id({ ...DIRECTOR, account: null }));
    expect(current).toEqual(id({ ...base, account: profile, profile: { name: "old" } }));
    expect(identityLine(zh, current)).toContain("账号 Sol");
    expect(id({ ...base, account: { ...profile, future: 1 } }).extra).toEqual([["account.future", 1]]);
    expect(id({ ...base, account: "unknown" }).extra).toEqual([["account", "unknown"]]);
  });

  it("only by cutex's own metadata: the raw source, the type, and passive or no delivery key", () => {
    const ok = { sourceKind: "service", sourceId: "cutex-agent-identity", eventType: "agent_identity", delivery: "passive", hasDelivery: true };
    expect(isIdentityEvent(ok)).toBe(true);
    // Native / Claude history projections leave the key out.
    expect(isIdentityEvent({ ...ok, delivery: undefined, hasDelivery: false })).toBe(true);
    for (const delivery of [null, false, 1, {}, "soon", "interrupt"]) expect(isIdentityEvent({ ...ok, delivery }), String(delivery)).toBe(false);
    expect(isIdentityEvent({ ...ok, sourceKind: "agent" })).toBe(false);
    // The raw source decides, not a view's display sender (another service with a view naming cutex-agent-identity).
    expect(isIdentityEvent({ ...ok, sourceId: "Other Service" })).toBe(false);
    expect(isIdentityEvent({ ...ok, sourceId: null })).toBe(false);
    expect(isIdentityEvent({ ...ok, eventType: "message" })).toBe(false);
  });

  it("parses the header and one JSON line (guidance after it ignored); anything else is not an identity", () => {
    expect(id(DIRECTOR, "As Director, route member delegations.")).toMatchObject({ name: "Eva", role: "Director of project cutex-desktop", project: { id: "cutex-e", name: "cutex-desktop" }, profile: { name: "Sol" }, extra: [] });
    expect(parseIdentity(`{"name":"x"}`)).toBeNull();
    expect(parseIdentity("Current Cutex agent identity\n{broken")).toBeNull();
    expect(parseIdentity("Current Cutex agent identity\n[1]")).toBeNull();
  });

  it("each row says who the agent is now, nothing more (no inferred rename / appointment / unchanged)", () => {
    expect(identityLine(zh, id(MEMBER))).toBe("身份已更新 · 当前：eva-draft · cutex-desktop 的成员 · 账号 Sol");
    expect(identityLine(zh, id(DIRECTOR))).toBe("身份已更新 · 当前：Eva · cutex-desktop 的主管 · 账号 Sol");
    expect(identityLine(english, id(DIRECTOR))).toBe("Identity updated · now: Eva · Director of cutex-desktop · Account Sol");
    expect(identityLine(zh, id({ ...MEMBER, role: "operator of project cutex-desktop" }))).toBe("身份已更新 · 当前：eva-draft · cutex-desktop 的副主管 · 账号 Sol");
    for (const role of ["operator", "deputy", "Deputy", "Deputy Agent"]) {
      expect(identityLine(english, id({ ...MEMBER, role: `${role} of project cutex-desktop` })), role).toBe("Identity updated · now: eva-draft · Deputy of cutex-desktop · Account Sol");
    }
    expect(identityLine(zh, id({ ...MEMBER, project: null, role: "independent agent", profile: null }))).toBe("身份已更新 · 当前：eva-draft · 独立智能体");
    expect(identityLine(zh, id({ ...MEMBER, role: "auditor of project X" }))).toBe("身份已更新 · 当前：eva-draft · auditor of project X · 账号 Sol");
    expect(identityLine(zh, id({}))).toBe("身份已更新");
    // No change words at all: the event does not say what changed.
    expect(Object.keys(zhCN).filter((k) => k.startsWith("agentIdentity.change.") || k === "agentIdentity.unchanged")).toEqual([]);
  });

  it("unknown fields, nested ones too, show by path as written", () => {
    const fields = { ...DIRECTOR, workspace: "D:/x", project: { ...project, newKey: "omega" }, profile: { ...DIRECTOR.profile, future: { tier: "omega" } } };
    expect(identityDetails(zh, id(fields))).toBe("名称：Eva\n角色：cutex-desktop 的主管\n项目：cutex-desktop\n账号：Sol · gpt-5.5 · medium\n会话：cutex.eva\nworkspace: D:/x\nproject.newKey: omega\nprofile.future: {\"tier\":\"omega\"}");
    expect(identityDetails(zh, id({ ...MEMBER, project: "p-raw", profile: 3 }))).toContain("project: p-raw\nprofile: 3");
  });

  it("「接下来」: a cutex-sender record with cutex's identity id; or its details.notice", () => {
    const ctx: SystemInputContext = { t: zh as SystemInputContext["t"], nameOf: (x) => x, labelAt: () => "09:00", now: 0 };
    expect(systemInputLine({ text: text(DIRECTOR), complete: true, notice: null, trust: "identity" }, ctx)).toBe("身份已更新 · 当前：Eva · cutex-desktop 的主管 · 账号 Sol");
    expect(systemInputLine({ text: text(DIRECTOR).replace(/\n/g, " ").slice(0, 80), complete: false, notice: null, trust: "identity" }, ctx)).toBe("身份已更新");
    expect(systemInputLine({ text: "hello", complete: true, notice: null, trust: "identity" }, ctx)).toBeNull();
    expect(systemInputLine({ text: "", complete: false, notice: { kind: "agentIdentity", code: "agent_identity", ...DIRECTOR }, trust: null }, ctx)).toBe("身份已更新 · 当前：Eva · cutex-desktop 的主管 · 账号 Sol");
    expect(systemInputLine({ text: text(DIRECTOR), complete: true, notice: null, trust: null }, ctx)).toBeNull();
  });
});

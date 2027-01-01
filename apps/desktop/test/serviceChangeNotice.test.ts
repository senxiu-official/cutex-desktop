// Owner 2026-12-28: after five edits to a service's settings, 「接下来 · 待读留言」 and its hover showed five rows of raw
// `{"actor":…,"type":"SERVICE_CHANGED"}`. cutex's service notices (services/change_notice.rs, sender `cutex-services`,
// schemaVersion 1 = one service, 2 = one actor's edits to several services merged) read as one sentence in the owner's
// language, their changes in the details; another cutex body that is JSON with a `type` reads as 「系统消息 · TYPE」 and
// never as JSON. Only that sender id is read as a service notice.
import { describe, expect, it } from "vitest";
import { serviceChange, SERVICE_CHANGE_SOURCE, systemJson } from "@cutex-desktop/cutex-client/systemEvents";
import { serviceNoticeTexts } from "../src/renderer/src/lib/serviceNoticeTexts";
import { systemInputDetails, systemInputLine, type SystemInput, type SystemInputContext } from "../src/renderer/src/lib/systemInputLine";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";

const t = (words: Record<string, string>) => (key: string, vars: Record<string, string | number> = {}) => {
  const owner = words === zhCN ? "主人" : "owner";
  const agent = words === zhCN ? "智能体" : "agent";
  return (words[key] ?? key).replace(/{{owner}}/g, owner).replace(/{{agent}}/g, agent).replace(/\{(\w+)\}/g, (all, name: string) => (name in vars ? String(vars[name]) : all));
};
const names: Record<string, string> = { "sess-lead": "Lead", "sess-mika": "Mika" };
const ctx = (words: Record<string, string> = zhCN): SystemInputContext =>
  ({ t: t(words) as SystemInputContext["t"], nameOf: (id) => names[id] ?? id, labelAt: () => "09:00", now: Date.parse("2026-12-28T00:00:00Z") });
const textCtx = (words: Record<string, string> = zhCN) => ({ nameOf: (id: string) => names[id] ?? id, labelAt: () => "09:00", t: t(words) });

const OWNER = { kind: "owner", name: "owner", id: null };
const GIFT = { slug: "gift-pick", name: "工具·礼包上架选择", projectId: "p1" };
const idle = (before: string, after: string, at = "2026-12-28T01:00:00Z") => ({ action: "update", at, before: { idleStopPreset: before }, after: { idleStopPreset: after } });
const v1 = (changes: unknown[], actor: unknown = OWNER, service: unknown = GIFT) =>
  JSON.stringify({ schemaVersion: 1, type: "SERVICE_CHANGED", service, actor, changes });
const v2 = (services: { service: unknown; changes: unknown[] }[], actor: unknown = OWNER) =>
  JSON.stringify({ schemaVersion: 2, type: "SERVICE_CHANGED", actor, services, noticeIds: ["n1", "n2"] });
const parse = (text: string) => serviceChange({ text, sourceId: SERVICE_CHANGE_SOURCE });
const summary = (text: string, words: Record<string, string> = zhCN) => serviceNoticeTexts(t(words) as never, textCtx(words), parse(text)!).summary;

describe("serviceChange (cutex SERVICE_CHANGED)", () => {
  it("reads schemaVersion 1 and 2, as is or after a Message Type envelope", () => {
    const one = parse(v1([idle("forever", "24h")]));
    expect(one?.actor).toEqual({ kind: "owner", name: "owner", id: null });
    expect(one?.services).toEqual([{ slug: "gift-pick", name: "工具·礼包上架选择", projectId: "p1", changes: [{ action: "update", at: "2026-12-28T01:00:00.000Z", before: { idleStopPreset: "forever" }, after: { idleStopPreset: "24h" }, reason: null, withheld: [] }] }]);
    expect(parse(v2([{ service: GIFT, changes: [idle("forever", "24h")] }, { service: { slug: "b", name: "B" }, changes: [{ action: "restart", at: "2026-12-28T01:00:05Z", before: {}, after: {} }] }]))?.services.map((s) => s.slug)).toEqual(["gift-pick", "b"]);
    expect(parse(`Message Type: SERVICE_CHANGED\nPayload:\n${v1([idle("forever", "1h")])}`)?.services[0]?.changes[0]?.after).toEqual({ idleStopPreset: "1h" });
  });

  it("only from cutex-services, only SERVICE_CHANGED, only a payload it can read", () => {
    const text = v1([idle("forever", "24h")]);
    expect(serviceChange({ text, sourceId: "sess-mika" })).toBeNull();
    expect(serviceChange({ text, sourceId: null })).toBeNull();
    expect(serviceChange({ text, sourceId: SERVICE_CHANGE_SOURCE, eventType: "OTHER" })).toBeNull();
    expect(parse(text.replace("SERVICE_CHANGED", "SERVICE_GONE"))).toBeNull();
    expect(parse(text.replace('"schemaVersion":1', '"schemaVersion":3'))).toBeNull();
    expect(parse(v1([]))).toBeNull();
    expect(parse(v1([{ at: "x" }]))).toBeNull();
    expect(parse(v1([idle("forever", "24h")], { kind: "owner" }))).toBeNull();
    expect(parse(JSON.stringify({ schemaVersion: 2, type: "SERVICE_CHANGED", actor: OWNER, services: [] }))).toBeNull();
    expect(parse(text.slice(0, 80))).toBeNull();
  });

  it("systemJson: a JSON object with a string type, whole or after an envelope; nothing else", () => {
    expect(systemJson('{"type":"FOO_DONE","n":1}')).toEqual({ type: "FOO_DONE", payload: { type: "FOO_DONE", n: 1 } });
    expect(systemJson('Message Type: FOO_DONE\nPayload:\n{"type":"FOO_DONE"}')?.type).toBe("FOO_DONE");
    expect(systemJson('{"n":1}')).toBeNull();
    expect(systemJson('{"type":3}')).toBeNull();
    expect(systemJson("[1,2]")).toBeNull();
    expect(systemJson("plain words")).toBeNull();
    expect(systemJson('{"type":"FOO",')).toBeNull();
  });
});

describe("serviceNoticeTexts", () => {
  it("one field: the owner's example sentence, and in English", () => {
    expect(summary(v1([idle("forever", "24h")]))).toBe("主人把「工具·礼包上架选择」的自动休眠从「不休眠」改为「24 小时」");
    expect(summary(v1([idle("forever", "24h")]), en)).toMatch(/^The owner changed .*工具·礼包上架选择.* from .*never.* to .*24 hours/i);
  });

  it("an agent actor by its name on this host; several fields; actions; several changes; several services", () => {
    const mika = { kind: "agent", name: "cutex.mika", id: "sess-mika" };
    expect(summary(v1([{ action: "restart", at: "2026-12-28T01:00:00Z", before: {}, after: {} }], mika))).toBe("Mika重启了「工具·礼包上架选择」");
    expect(summary(v1([{ action: "update", at: "2026-12-28T01:00:00Z", before: { port: 1, path: "/a" }, after: { port: 2, path: "/b" } }]))).toBe("主人修改了「工具·礼包上架选择」的端口、路径");
    expect(summary(v1([idle("forever", "24h"), idle("24h", "7d", "2026-12-28T01:00:10Z")]))).toBe("主人对「工具·礼包上架选择」做了 2 项更改");
    const four = ["A", "B", "C", "D"].map((name) => ({ service: { slug: name.toLowerCase(), name }, changes: [idle("forever", "1h")] }));
    expect(summary(v2(four))).toBe("主人更改了 4 个服务：「A」、「B」、「C」等");
    expect(summary(v1([{ action: "teleport", at: null, before: {}, after: {} }]))).toBe("主人对「工具·礼包上架选择」执行了 teleport");
  });

  it("the details list each change: time, what, before → after, reason, withheld fields", () => {
    const text = v1([{ action: "update", at: "2026-12-28T01:00:00Z", before: { idleStopPreset: "forever", ownerCutexSessionId: "sess-lead" }, after: { idleStopPreset: "24h", ownerCutexSessionId: "sess-mika" }, reason: "save quota", withheldFields: ["command"] }]);
    const { details } = serviceNoticeTexts(t(zhCN) as never, textCtx(), parse(text)!);
    expect(details.split("\n")).toEqual([
      "主人修改了「工具·礼包上架选择」的自动休眠、所属智能体",
      "",
      "09:00 · 修改设置",
      "  自动休眠：「不休眠」→「24 小时」",
      "  所属智能体：「Lead」→「Mika」",
      "  原因：save quota",
      "  未显示：启动命令（对方可能已不能管理这个服务）",
    ]);
    expect(details).not.toContain("{");
  });
});

describe("system inputs from cutex-services and other cutex senders", () => {
  const whole = (text: string, trust: SystemInput["trust"]): SystemInput => ({ text, complete: true, notice: null, trust });
  it("a service notice: its sentence, its details; cutex's 80-character preview gives only the kind", () => {
    const text = v1([idle("forever", "24h")]);
    expect(systemInputLine(whole(text, "service"), ctx())).toBe("主人把「工具·礼包上架选择」的自动休眠从「不休眠」改为「24 小时」");
    expect(systemInputDetails(whole(text, "service"), ctx())).toMatch(/^主人把.*\n\n09:00 · 修改设置\n  自动休眠：「不休眠」→「24 小时」$/);
    expect(systemInputLine({ text: text.slice(0, 80), complete: false, notice: null, trust: "service" }, ctx())).toBe("服务变更");
    expect(systemInputDetails({ text: text.slice(0, 80), complete: false, notice: null, trust: "service" }, ctx())).toBeNull();
  });

  it("an unknown typed body: 「系统消息 · TYPE」 and the JSON pretty-printed in the details; plain text stays as written", () => {
    const text = '{"type":"QUOTA_SHIFTED","account":"a"}';
    expect(systemInputLine(whole(text, "system"), ctx())).toBe("系统消息 · QUOTA_SHIFTED");
    expect(systemInputLine(whole(text, "system"), ctx(en))).toBe("System message · QUOTA_SHIFTED");
    expect(systemInputDetails(whole(text, "system"), ctx())).toBe(`系统消息 · QUOTA_SHIFTED\n\n${JSON.stringify(JSON.parse(text), null, 2)}`);
    expect(systemInputLine(whole("The build finished.", "system"), ctx())).toBeNull();
    expect(systemInputDetails(whole("The build finished.", "system"), ctx())).toBeNull();
    // A service-looking body from anyone else is never read as a service notice.
    expect(systemInputLine(whole(v1([idle("forever", "24h")]), null), ctx())).toBeNull();
    expect(systemInputLine(whole(v1([idle("forever", "24h")]), "system"), ctx())).toBe("系统消息 · SERVICE_CHANGED");
  });
});

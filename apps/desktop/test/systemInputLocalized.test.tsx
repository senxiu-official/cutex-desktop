// @vitest-environment jsdom
// Agent-language contract batch 1 (owner 2026-12-14): cutex's quota notices and schedule runs read in the owner's
// interface language from their fields (or, before them, the old Chinese text); the text the agent received stays behind
// 显示原文; an agent's message is never read as cutex's own.
import { catalogText } from "./catalogText";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let current: { t: ReturnType<typeof catalogText>; locale: string };
vi.mock("../src/renderer/src/bridge", () => ({ api: { openExternal: () => Promise.resolve() }, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => current }));
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => false, useModulePref: (_m: string, _k: string, d: unknown) => [d, () => {}], useModuleStatuses: () => new Map() }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { side: { open: () => ({ status: "opened" }) }, refs: {}, ui: { notice: () => {} } } }));
vi.mock("../src/renderer/src/lib/sideServices", () => ({ sideShowsHost: () => true, sideOpen: vi.fn() }));

const { timelineFromThreadRead } = await import("../src/renderer/src/lib/timeline");
const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
const { en } = await import("../src/renderer/src/i18n/en");
const { zhHantTW } = await import("../src/renderer/src/i18n/zh-Hant-TW");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-11-30T00:53:20Z")); // 11:53 on 11-30 in Sydney
const now = Math.round(Date.now() / 1000);

const external = (id: string, body: unknown, view: unknown = null) => ({ type: "functionCallOutput", id, name: "external_event", namespace: "external", output: JSON.stringify(body), externalInputView: view });
const QUOTA_TEXT = "[profile_quota_notice] Pro / 5h: At the recent rate, quota will run out around 14:30; quota resets tomorrow at 05:00 Members with queued or ongoing work: Mika. Use profile_list to view quota details.";
const quotaNew = external("q-new", { source: { kind: "service", id: "cutex-profile-quota" }, type: "profile_quota_notice", text: QUOTA_TEXT },
  { schema: "cutex.profileQuota.notice.v1", data: { code: "profile_quota_notice", profile: "Pro", timeZone: "Australia/Sydney",
    windows: [{ id: "five_hour", label: "5h", state: "runsOut", remainingPercentTenths: 120, runsOutAt: "2026-11-30T14:30:00+11:00", resetAt: "2026-12-01T05:00:00+11:00" }],
    members: [{ id: "mika", name: "Mika" }] } });
const LEGACY = "[额度提醒] Pro / 每周：剩余约 8.0%。 当前有工作排队或进行中的成员：Mika。可用 profile_list 查看。";
const quotaOld = external("q-old", { source: { kind: "service", id: "cutex.profile-quota" }, type: "profile_quota_notice", text: LEGACY });
const quotaFromAgent = external("q-agent", { source: { kind: "agent", id: "mika" }, type: "message", text: LEGACY });
const SCHEDULE_TEXT = "Message Type: ALARM\nPayload:\n[scheduled_task] Originally scheduled for 2026-11-29T22:00:00.000+00:00 (UTC).\n\n检查 IFM。";
const scheduleNew = external("s-new", { source: { kind: "service", id: "Cutex Alarm" }, type: "alarm", text: SCHEDULE_TEXT },
  { schema: "cutex.alarm.v1", data: { sourceName: "Cutex Alarm", kind: "schedule", code: "scheduled_task", scheduleId: "s1", runId: "r1", scheduledAt: "2026-11-29T22:00:00.000Z", body: "检查 IFM。" } });
const OP_TEXT = "Message Type: NOTICE\nSender: Cutex Operation Service\nPayload:\nThe owner changed runtime settings for member Mika: Fast mode off → on (effective on subsequent turns). Audit #a1b2c3d4e5f6.";
const operation = external("op-new", { source: { kind: "service", id: "Cutex Operation Service" }, type: "operation_changed", text: OP_TEXT },
  { schema: "cutex.operation.changed.v1", data: { code: "operation_changed", batchId: "b1", auditId: "a1b2c3d4e5f6", actorKind: "owner", subjectId: "cutex.…e5f6", subjectName: "Mika", projectId: "p", audience: "subject", count: 1,
    changes: [{ change: "liveSettings", settings: [{ field: "fast", before: "off", after: "on" }] }] } });
const GRANT_TEXT = "Message Type: ALARM\nPayload:\n[safety_grant_once] The owner approved this command for one use within 10 minutes.\ngit push origin main";
const grant = external("grant-new", { source: { kind: "service", id: "Cutex Alarm" }, type: "alarm", text: GRANT_TEXT },
  { schema: "cutex.alarm.v1", data: { sourceName: "Cutex Alarm", kind: "safetyGrant", code: "safety_grant_once", blockId: "blk", grantSeconds: 600, validMinutes: 10, startsOnRead: false, hardExpiresAt: null, command: "git push origin main" } });
const grantOld = external("alarm-approval-grant-old", { source: { kind: "service", id: "Cutex Alarm" }, type: "alarm", text: "Message Type: ALARM\nPayload:\n主人已批准一次：git push（5 分钟内有效，仅此一次）" });
const delayed = external("delayed", { source: { kind: "service", id: "cutex-profile-quota" }, type: "profile_quota_notice", text: `[maintenance_delayed delayMinutes=12] Delivery was delayed by about 12 minutes for cutex maintenance.\n${LEGACY}` });
// Owner 2026-12-15: a routing review and an approval decision from cutex; the same text from an agent stays its message.
const ROUTING_TEXT = `[Project routing approval requested]
{"projectId":"desktop","approvalId":"routing-approval-f733","revision":1,"requestDigest":"sha256:1","delegationId":"ask-f733","requester":{"hostId":"mock","id":"lead"},"target":{"hostId":"mock","id":"mika"},"briefPreview":"把发布说明翻成英文。"}
Review this local project member delegation with delegation_routing.`;
const routing = external("alarm-approval-routing", { source: { kind: "service", id: "Cutex Alarm" }, type: "ALARM", text: `Message Type: ALARM
Payload:
${ROUTING_TEXT}` });
const routingFromAgent = external("routing-agent", { source: { kind: "agent", id: "mika" }, type: "message", text: ROUTING_TEXT });
const DECISION_TEXT = "[cutex approvals] The owner denied appr-91 (Run git push on main). Owner's note: wait for review. Do not retry the same call; choose another way or ask the owner.";
const decision = external("alarm-approval-decision", { source: { kind: "service", id: "Cutex Alarm" }, type: "ALARM", text: `Message Type: ALARM
Payload:
${DECISION_TEXT}` });
const decisionFromAgent = external("decision-agent", { source: { kind: "agent", id: "mika" }, type: "message", text: DECISION_TEXT });
// Review of d6d8de96 (P1): the same texts in an alarm an agent set (an ordinary alarm id, no fields) stay that alarm.
const ALARM_SRC = { kind: "service", id: "Cutex Alarm" };
const routingAgentAlarm = external("alarm-agent-1", { source: ALARM_SRC, type: "ALARM", text: `Message Type: ALARM
Payload:
${ROUTING_TEXT}` });
const decisionAgentAlarm = external("alarm-agent-2", { source: ALARM_SRC, type: "ALARM", text: `Message Type: ALARM
Payload:
${DECISION_TEXT}` });
const grantAgentAlarm = external("alarm-agent-3", { source: ALARM_SRC, type: "alarm", text: `Message Type: ALARM
Payload:
主人已批准一次：git push（5 分钟内有效，仅此一次）` });
// A generic alarm view does not make its text a review; a routingApprovalRequest view does, from its fields.
const routingGenericView = external("alarm-agent-4", { source: ALARM_SRC, type: "ALARM", text: `Message Type: ALARM
Payload:
${ROUTING_TEXT}` }, { schema: "cutex.alarm.v1", data: { sourceName: "Cutex Alarm", kind: "alarm", code: "alarm" } });
const routingFields = external("alarm-fields", { source: ALARM_SRC, type: "ALARM", text: `Message Type: ALARM
Payload:
(review)` },
  { schema: "cutex.alarm.v1", data: { kind: "routingApprovalRequest", code: "routing_approval_request", projectId: "desktop", approvalId: "routing-approval-fields", revision: 1, requestDigest: "d", delegationId: "ask-9", requester: { id: "lead" }, target: { id: "mika" }, briefPreview: "从字段来。" } });
const thread = (items: unknown[]) => timelineFromThreadRead({ thread: { id: "th", turns: [{ id: "t1", status: "completed", startedAt: now - 60, completedAt: now - 30, items }] } } as never);

describe("cutex's own events in the interface language", { timeout: 30_000 }, () => {
  let node: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    node = document.createElement("div");
    document.body.append(node);
    root = createRoot(node);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
  });
  const render = async (items: unknown[], words: Record<string, string>) => {
    const locale = words === zhCN ? "zh-CN" : words === zhHantTW ? "zh-Hant-TW" : "en";
    current = { locale, t: catalogText(words, locale) };
    const { TimelineBody } = await import("../src/renderer/src/components/Timeline");
    await act(async () => root.render(h(TimelineBody, { timeline: thread(items), version: 1, sessionId: "eva", nameOf: (id: string) => id })));
  };
  const summaries = () => [...node.querySelectorAll("[data-testid=system-tip-summary]")].map((el) => el.textContent);

  it("projects authenticated PA notices in both directions and keeps service receipts independent of a member", async () => {
    const code = "personal_assistant_cross_host_notice";
    const source = { kind: "service", id: "cutex-personal-assistants" };
    const notice = (role: string, kind: string, body: string) => external("recv-" + role, { source, eventType: code, text: "private payload" }, {
      schema: "cutex.personal-assistant-cross-host-notice.v1",
      data: { kind, code, body, source: { role, instanceId: "ci-" + "a".repeat(32), hostLabel: "Remote", sessionId: "cutex.00000000-0000-0000-0000-00000000000b", displayName: "Orbit" } },
    });
    const cases = [notice("personalAssistant", "crossHostDirectorRequest", "Check the plan"), notice("director", "remoteDirectorResponse", "Reviewed"),
      notice("service", "remoteRevisionResult", "Revision recorded")];
    await render(cases, zhCN);
    const rows = node.querySelectorAll("[data-peer-notice]");
    expect(rows).toHaveLength(3);
    expect(rows[0]!.textContent).toContain("来自 Remote 的 Orbit");
    expect(rows[0]!.textContent).toContain("助理请求 · Check the plan");
    expect(rows[1]!.textContent).toContain("来自 Remote 的 Orbit");
    expect(rows[1]!.textContent).toContain("助理请求更新 · Reviewed");
    expect(rows[2]!.querySelector('[data-tip="来自 Remote"]')?.textContent).toBe("TethysUNE 系统通知");
    expect(rows[2]!.textContent).not.toContain("Orbit");
    expect(node.querySelector("[data-peer-notice] [role=link]")).toBeNull();
    expect(node.innerHTML).not.toContain("private payload");
    await render(cases, en);
    expect(node.textContent).toContain("From Orbit on Remote");
    expect(node.querySelector('[data-peer-notice] [data-tip="From Remote"]')?.textContent).toBe("TethysUNE system notice");
  });

  it("preserves the verified member of an unlabelled offline peer without naming the host or adding a link", async () => {
    const code = "personal_assistant_cross_host_notice";
    const instanceId = "ci-" + "d".repeat(32);
    const sessionId = "cutex.00000000-0000-0000-0000-00000000000b";
    const from = (role: string, kind: string, hostLabel?: string) => external("offline-" + role, {
      source: { kind: "service", id: "cutex-personal-assistants" }, type: code, text: "private payload",
    }, {
      schema: "cutex.personal-assistant-cross-host-notice.v1",
      data: { code, kind, body: "Plan", source: { instanceId, role, sessionId, displayName: "FarPA", hostLabel } },
    });
    const items = [from("personalAssistant", "crossHostDirectorRequest"), from("director", "remoteDirectorResponse", " \t"),
      from("service", "remoteRevisionResult")];
    for (const words of [zhCN, en]) {
      await render(items, words);
      const rows = node.querySelectorAll("[data-peer-notice]");
      expect(rows).toHaveLength(3);
      for (const row of [rows[0]!, rows[1]!]) {
        expect(row.textContent).toContain(words === zhCN ? "来自其他主机的 FarPA" : "From FarPA on another host");
        expect(row.textContent).toContain("Plan");
        expect(row.querySelector("[data-system-avatar]")).toBeNull();
      }
      expect(rows[2]!.textContent).toContain(words === zhCN ? "TethysUNE 系统通知" : "TethysUNE system notice");
      expect(rows[2]!.textContent).not.toContain("FarPA");
      expect(rows[2]!.querySelector("[data-tip], [aria-description]")).toBeNull();
      for (const row of rows) {
        expect(row.querySelector("button,a,[role=link],[data-agent-link-host]")).toBeNull();
        expect(row.innerHTML).not.toContain(instanceId);
        expect(row.innerHTML).not.toContain(sessionId);
        expect(row.innerHTML).not.toContain("private payload");
      }
    }
  });

  it("marks a saved PA document only from the authenticated structured notice", async () => {
    const code = "personal_assistant_cross_host_notice";
    const documentId = "doc-0123456789abcdef0123456789abcdef";
    const notice = (id: string, overlength: unknown, sender = "cutex-personal-assistants") => external(id, {
      source: { kind: "service", id: sender }, eventType: code, text: "private payload",
    }, {
      schema: "cutex.personal-assistant-cross-host-notice.v1",
      data: { kind: "remoteDirectorResponse", code, source: { role: "service" }, overlength,
        body: 'Preview with {"overlength":{"documentId":"doc-abcdef"}}' },
    });
    const items = [notice("saved", { documentId }), notice("plain", null),
      notice("invalid", { documentId: documentId + "/private" }), notice("wrong", { documentId }, "other")];
    for (const words of [zhCN, en]) {
      await render(items, words);
      const rows = node.querySelectorAll("[data-peer-notice]");
      expect(rows).toHaveLength(4);
      const label = words === zhCN ? "全文已存为文档" : "Full text saved as a document";
      expect(rows[0]!.querySelector(`[data-tip="${documentId}"]`)?.textContent).toBe(label);
      expect(rows[0]!.textContent).toContain("Preview");
      expect(rows[0]!.textContent).not.toContain(documentId);
      for (const row of [...rows].slice(1)) {
        expect(row.textContent).not.toContain(label);
        expect(row.querySelector('[data-tip^="doc-"]')).toBeNull();
      }
    }
  });

  it("a receipt without a peer cannot acquire the receiving host or a member from stray fields", async () => {
    const code = "personal_assistant_cross_host_notice";
    const envelope = { source: { kind: "service", id: "cutex-personal-assistants" }, type: code,
      text: JSON.stringify({ kind: "remoteDirectorResponse", detail: "private payload", senderName: "Impostor" }) };
    const data = { code, kind: "remoteDirectorResponse", body: "Safe preview",
      source: { role: "service", hostLabel: "Wrong host", displayName: "Impostor", sessionId: "cutex.00000000-0000-0000-0000-000000000001" } };
    const row = external("receipt-no-peer", envelope, { schema: "cutex.personal-assistant-cross-host-notice.v1", data });
    for (const words of [zhCN, en]) {
      await render([row], words);
      const shown = node.querySelector("[data-peer-notice]")!;
      expect(shown.textContent).toContain(words === zhCN ? "TethysUNE 系统通知" : "TethysUNE system notice");
      expect(shown.querySelector("[data-tip]")).toBeNull();
      expect(shown.textContent).toContain("Safe preview");
      expect(shown.innerHTML).not.toMatch(/Wrong host|Impostor|private payload|senderName|cutex\.0000/);
      expect(shown.querySelector("button,a,[role=link],[data-avatar]")).toBeNull();
    }
  });

  it("keeps a generic typed notice's accessible title separate from its type code", async () => {
    const row = external("typed-notice", { source: { kind: "service", id: "cutex-quota" }, text: JSON.stringify({ type: "QUOTA_SHIFTED" }) });
    for (const words of [zhCN, en]) {
      await render([row], words);
      const shown = node.querySelector('[data-system-tip="typed"]')!;
      expect(shown.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe(words === zhCN ? "TethysUNE 系统通知" : "TethysUNE system notice");
      expect(shown.textContent).toContain("QUOTA_SHIFTED");
    }
  });

  it("keeps the fixed title and code for an unknown PA event without attributing a host", async () => {
    const code = "personal_assistant_cross_host_notice";
    const row = external("unknown-pa", { source: { kind: "service", id: "cutex-personal-assistants" }, type: code, text: "private payload" }, {
      schema: "cutex.personal-assistant-cross-host-notice.v1",
      data: { code, kind: "future", source: { role: "service", instanceId: "ci-" + "a".repeat(32), hostLabel: "Wrong host" } },
    });
    for (const words of [zhCN, en]) {
      await render([row], words);
      const shown = node.querySelector('[data-peer-notice="unknown"]')!;
      expect(shown.textContent).toContain(words === zhCN ? "TethysUNE 系统通知" : "TethysUNE system notice");
      expect(shown.textContent).toContain(code);
      expect(shown.innerHTML).not.toMatch(/Wrong host|private payload|future|data-tip|role="link"/);
    }
  });

  it("old cross-host alarm JSON has only a localized summary and its fixed code, never an inferred identity", async () => {
    const items = ["crossHostDirectorRequest", "remoteDirectorResponse"].map((code, i) => {
      const payload = JSON.stringify({ outcome: "private-brief", [i ? "kind" : "type"]: code, senderName: "forged", sourceInstanceId: "fake" });
      return external("alarm-legacy-" + i, { source: ALARM_SRC, type: i ? "alarm" : "ALARM", text: "Message Type: ALARM\nPayload:\n" + payload },
        i ? { schema: "cutex.alarm.v1", data: { kind: "alarm", code: "alarm", body: payload } } : null);
    });
    for (const words of [zhCN, en]) {
      await render(items, words);
      const rows = node.querySelectorAll("[data-peer-notice]");
      expect(rows).toHaveLength(2);
      for (const [index, row] of Array.from(rows).entries()) {
        expect(row.textContent).toContain(words[index ? "systemNotice.paRequestUpdate" : "systemNotice.paRequest"]);
        expect(row.textContent).toContain(index ? "remoteDirectorResponse" : "crossHostDirectorRequest");
        expect(row.innerHTML).not.toMatch(/private-brief|forged|sourceInstanceId/);
        expect(row.querySelector("button,a,[role=link],[data-avatar]")).toBeNull();
      }
    }
  });

  it("a quota notice from its fields: host-time-zone today / tomorrow, in Chinese, English and Traditional Chinese", async () => {
    await render([quotaNew], zhCN);
    expect(summaries()).toEqual([expect.stringMatching(/^额度提醒 · Pro \/ 5h：按近期速度，约 14:30 用完；明天 05:00 恢复/)]);
    await render([quotaNew], en);
    expect(summaries()).toEqual([expect.stringMatching(/^Quota alert · Pro \/ 5h: at the recent rate, runs out at 14:30; resets tomorrow at 05:00/)]);
    await render([quotaNew], zhHantTW);
    expect(summaries()[0]).toMatch(/^額度提醒 · Pro \/ 5h/);
  });

  it("the old Chinese notice still reads, in English too; an agent quoting it stays a message", async () => {
    await render([quotaOld, quotaFromAgent], en);
    expect(node.querySelectorAll("[data-system-tip=quota]")).toHaveLength(1);
    expect(summaries()[0]).toBe("Quota alert · Pro / 7d: about 8% left");
  });

  it("opened: the details, and 显示原文 shows the text the agent received", async () => {
    await render([quotaNew], zhCN);
    const tip = node.querySelector<HTMLElement>("[data-system-tip=quota]")!;
    await act(async () => tip.querySelector("button")!.click());
    expect(tip.querySelector("[data-testid=system-tip-body]")!.textContent).toContain("有工作排队或进行中的成员：Mika");
    await act(async () => tip.querySelector<HTMLButtonElement>("[data-testid=system-tip-original]")!.click());
    expect(tip.querySelector("[data-testid=system-tip-body]")!.textContent).toContain(QUOTA_TEXT);
  });

  it("a schedule run from its fields: the kind and due time in the interface language; the English header only in 原文", async () => {
    await render([scheduleNew], en);
    const tip = node.querySelector<HTMLElement>("[data-system-tip=schedule]")!;
    expect(summaries()[0]).toMatch(/^Scheduled task · 检查 IFM · due /);
    await act(async () => tip.querySelector("button")!.click());
    expect(tip.querySelector("[data-testid=system-tip-body]")!.textContent).toBe("检查 IFM。显示原文".replace("显示原文", en["systemTip.showRaw"]));
    await act(async () => tip.querySelector<HTMLButtonElement>("[data-testid=system-tip-original]")!.click());
    expect(tip.querySelector("[data-testid=system-tip-body]")!.textContent).toContain("[scheduled_task] Originally scheduled for");
  });

  it("batch 2: a member operation notice from its fields, with the settings change, in English and Chinese", async () => {
    await render([operation], zhCN);
    expect(summaries()[0]).toBe("成员操作 · 主人调整了成员 Mika 的模型或运行设置；后续回合生效");
    await render([operation], en);
    const tip = node.querySelector<HTMLElement>("[data-system-tip=operation]")!;
    expect(summaries()[0]).toBe("Member operation · The owner changed the model or runtime settings of member Mika (effective on subsequent turns)");
    await act(async () => tip.querySelector("button")!.click());
    expect(tip.querySelector("[data-testid=system-tip-body]")!.textContent).toContain("Fast mode: off → on");
    expect(tip.querySelector("[data-testid=system-tip-body]")!.textContent).toContain("Audit #a1b2c3d4e5f6");
  });

  it("batch 2: a one-time safety grant from its fields and from the older Chinese text", async () => {
    await render([grant, grantOld, grantAgentAlarm], en);
    expect(node.querySelectorAll("[data-system-tip=safetyGrant]")).toHaveLength(2);
    expect(summaries().slice(0, 2)).toEqual(["One-time approval · git push origin main", "One-time approval · git push"]);
    const tip = node.querySelector<HTMLElement>("[data-system-tip=safetyGrant]")!;
    await act(async () => tip.querySelector("button")!.click());
    expect(tip.querySelector("[data-testid=system-tip-body]")!.textContent).toMatch(/^The owner approved this command for one use within 10 minutes/);
  });

  it("batch 2: a maintenance-delayed message keeps its row and says the delay in one line", async () => {
    await render([delayed], en);
    expect(node.querySelectorAll("[data-system-tip=quota]")).toHaveLength(1);
    expect(node.querySelector("[data-maintenance-delayed]")!.textContent).toBe("Delivered about 12 min late because of TethysUNE Core maintenance");
  });

  it("12-15: a routing review from cutex is its compact row with 显示原文; an agent quoting one stays its message", async () => {
    await render([routing, routingFromAgent, routingAgentAlarm, routingGenericView, routingFields], zhCN);
    // The row is lazy (Suspense): wait for it. Two: cutex's approvals message and the one with its fields; the agent's
    // copy, the alarm an agent set and the generic alarm view stay what they are.
    await vi.waitFor(() => expect(node.querySelectorAll("[data-testid=routing-approval-alarm]")).toHaveLength(2), { timeout: 10_000 });
    expect([...node.querySelectorAll<HTMLElement>("[data-testid=routing-approval-alarm]")].map((e) => e.dataset.approvalId)).toEqual(["routing-approval-f733", "routing-approval-fields"]);
    const rows = node.querySelectorAll<HTMLElement>("[data-testid=routing-approval-alarm]");
    await act(async () => rows[0]!.querySelector("button")!.click());
    expect(rows[0]!.querySelector("[data-testid=routing-alarm-raw]")).toBeNull();
    await act(async () => rows[0]!.querySelector<HTMLButtonElement>("[data-testid=routing-alarm-original]")!.click());
    expect(rows[0]!.querySelector("[data-testid=routing-alarm-raw]")!.textContent).toContain('"approvalId":"routing-approval-f733"');
  });

  it("12-15: an approval decision from cutex reads in the interface language; from an agent it stays as written", async () => {
    await render([decision, decisionFromAgent, decisionAgentAlarm], en);
    expect(node.querySelectorAll("[data-system-tip=approvalDecision]")).toHaveLength(1);
    expect(summaries()[0]).toBe("Approval result · the owner declined · Run git push on main · Owner's note: wait for review.");
    expect(node.textContent).toContain("The owner denied appr-91"); // the alarm an agent set, as written
    await render([decision], zhCN);
    expect(summaries()).toEqual(["审批结果 · 主人已拒绝 · Run git push on main · 主人备注：wait for review."]);
  });

  it("12-15 (review of 3334a28d): an old denial whose note split is not certain shows only the decision; 原文 keeps the text", async () => {
    const TEXT = "[cutex approvals] The owner denied apr-1 (run x). Owner's note: please resubmit (seen)). Do not retry the same call; choose another way or ask the owner.";
    await render([external("alarm-approval-ambiguous", { source: ALARM_SRC, type: "ALARM", text: `Message Type: ALARM\nPayload:\n${TEXT}` })], zhCN);
    expect(summaries()).toEqual(["审批结果 · 主人已拒绝"]);
    const tip = node.querySelector<HTMLElement>("[data-system-tip=approvalDecision]")!;
    await act(async () => tip.querySelector("button")!.click());
    expect(tip.textContent).not.toContain("主人备注");
    await act(async () => tip.querySelector<HTMLButtonElement>("[data-testid=system-tip-original]")!.click());
    expect(tip.querySelector("[data-testid=system-tip-body]")!.textContent).toContain(TEXT);
  });

  it("r336: cutex's agent identity event is one 「身份已更新」 tip with 显示原文; an agent sending the same text stays its message", async () => {
    const IDENTITY = `Current Cutex agent identity\n${JSON.stringify({ sessionId: "cutex.eva", name: "Eva", project: { id: "p", name: "cutex-desktop" }, role: "member", profile: { name: "Sol", defaultModel: null, defaultReasoning: null } })}`;
    const cutexIdentity = external("agent-identity-1", { source: { kind: "service", id: "cutex-agent-identity" }, type: "agent_identity", delivery: "passive", text: IDENTITY });
    const agentCopy = external("agent-copy", { source: { kind: "agent", id: "mika" }, type: "message", text: IDENTITY });
    const otherService = external("alarm-identity", { source: ALARM_SRC, type: "ALARM", text: `Message Type: ALARM\nPayload:\n${IDENTITY}` });
    // Review of 4a51fcc6: abnormal metadata — another service whose view names cutex-agent-identity, an explicit null delivery.
    const viewSender = external("view-sender", { source: { kind: "service", id: "Other Service" }, type: "agent_identity", text: IDENTITY }, { schema: "x.v1", data: { senderId: "cutex-agent-identity" } });
    const nullDelivery = external("null-delivery", { source: { kind: "service", id: "cutex-agent-identity" }, type: "agent_identity", delivery: null, text: IDENTITY });
    await render([cutexIdentity, agentCopy, otherService, viewSender, nullDelivery], zhCN);
    const tips = node.querySelectorAll<HTMLElement>("[data-system-tip=agentIdentity]");
    expect(tips).toHaveLength(1);
    expect(summaries()[0]).toBe("身份已更新 · 当前：Eva · cutex-desktop 的成员 · 账号 Sol");
    await act(async () => tips[0]!.querySelector("button")!.click());
    expect(tips[0]!.querySelector("[data-testid=system-tip-body]")!.textContent).toContain("名称：Eva");
    expect(tips[0]!.textContent).not.toContain('"sessionId"');
    await act(async () => tips[0]!.querySelector<HTMLButtonElement>("[data-testid=system-tip-original]")!.click());
    expect(tips[0]!.querySelector("[data-testid=system-tip-body]")!.textContent).toContain('"sessionId":"cutex.eva"');
    await render([cutexIdentity], en);
    expect(summaries()[0]).toBe("Identity updated · now: Eva · Member of cutex-desktop · Account Sol");
  });

  it("r336 (review of 4a51fcc6): each identity row says only its own identity, in any load order; a projection without delivery still counts", async () => {
    const at = (name: string, role: string) => `Current Cutex agent identity\n${JSON.stringify({ sessionId: "cutex.eva", name, project: { id: "p", name: "cutex-desktop" }, role, profile: null })}`;
    // Native / Claude history projections leave delivery out.
    const a = external("agent-identity-a", { source: { kind: "service", id: "cutex-agent-identity" }, type: "agent_identity", text: at("A", "member") });
    const b = external("agent-identity-b", { source: { kind: "service", id: "cutex-agent-identity" }, type: "agent_identity", text: at("B", "Director of project cutex-desktop") });
    const fork = external("agent-identity-fork", { source: { kind: "service", id: "cutex-agent-identity" }, type: "agent_identity", text: at("Parent", "member").replace("cutex.eva", "cutex.parent") });
    const lines = { a: "身份已更新 · 当前：A · cutex-desktop 的成员", b: "身份已更新 · 当前：B · cutex-desktop 的主管", fork: "身份已更新 · 当前：Parent · cutex-desktop 的成员" };
    await render([a, b], zhCN);
    expect(summaries()).toEqual([lines.a, lines.b]);
    // Earlier history loaded after the newer page (it lands later in the entry map): the same words.
    const b2 = external("agent-identity-b2", { source: { kind: "service", id: "cutex-agent-identity" }, type: "agent_identity", text: at("B", "Director of project cutex-desktop") });
    await render([b, a, b2], zhCN);
    expect(summaries()).toEqual([lines.b, lines.a, lines.b]);
    // A Claude fork's copied parent identity, then the child's own: no 「改名」.
    await render([fork, b], zhCN);
    expect(summaries()).toEqual([lines.fork, lines.b]);
  });
});

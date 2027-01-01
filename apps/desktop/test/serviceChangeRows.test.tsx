// @vitest-environment jsdom
// Owner 2026-12-28: a SERVICE_CHANGED notice in a conversation read as raw JSON. From `cutex-services` it is one 服务变更
// line (the JSON behind 显示原文); another cutex body that is JSON with a `type` is 「系统消息 · TYPE」; an agent's JSON
// body stays as written.
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }) }));
vi.mock("../src/renderer/src/store", () => ({
  useApp: Object.assign((selector: (state: Record<string, unknown>) => unknown) => selector({ sidebar: null }), { getState: () => ({ sidebar: null }) }),
  sidebarOf: () => null,
}));
vi.mock("../src/renderer/src/lib/conversationScope", () => ({
  useConvHost: () => "local",
  useConvScope: () => null,
  convHostOf: () => "local",
  convFeaturesOf: () => ({ has: () => false }),
}));
vi.mock("../src/renderer/src/lib/chatTimes", async (importOriginal) => ({ ...(await importOriginal<object>()), useChatTimeOptions: () => ({}) }));
vi.mock("../src/renderer/src/lib/prefs", () => ({ useUiPrefs: () => ({ agentMessages: "compact" }) }));
vi.mock("../src/renderer/src/lib/userLayoutToggle", () => ({ useUserLayoutToggle: () => (action: () => void) => action() }));
vi.mock("../src/renderer/src/lib/wakeBusyWaitView", () => ({ useWakeHint: () => null }));
vi.mock("../src/renderer/src/lib/agentMessageStore", () => ({ useAgentMessage: () => null }));
vi.mock("../src/renderer/src/components/MessageSettlementControl", () => ({ MessageSettlementControl: () => null }));
vi.mock("../src/renderer/src/components/SystemAvatar", () => ({
  SenderAvatar: () => h("span", { "data-testid": "sender-avatar", className: "shrink-0" }),
}));

const { BusMessage } = await import("../src/renderer/src/components/BusMessage");

const SERVICE = JSON.stringify({
  schemaVersion: 1, type: "SERVICE_CHANGED", service: { slug: "gift-pick", name: "Gift pick" }, actor: { kind: "owner", name: "owner", id: null },
  changes: [{ action: "update", at: "2026-12-28T01:00:00Z", before: { idleStopPreset: "forever" }, after: { idleStopPreset: "24h" } }],
});
const render = (senderId: string, text: string, sourceKind: string | null = null) => renderToStaticMarkup(h(BusMessage, {
  direction: "in", name: senderId, mode: null, text, senderId, sourceKind, onContextMenu: () => {},
}));

describe("SERVICE_CHANGED and typed cutex bodies in a conversation", () => {
  it("from cutex-services: one 服务变更 line, no JSON in the row", () => {
    const html = render("cutex-services", SERVICE, "service");
    expect(html).toContain('data-system-tip="serviceChange"');
    expect(html).toContain("serviceNotice.set");
    expect(html).not.toContain("&quot;schemaVersion&quot;");
  });

  it("another cutex sender's typed JSON: 「系统消息 · TYPE」", () => {
    const html = render("cutex-quota", '{"type":"QUOTA_SHIFTED","account":"a"}', "service");
    expect(html).toContain('data-system-tip="typed"');
    expect(html).toContain('systemTip.typed{&quot;type&quot;:&quot;QUOTA_SHIFTED&quot;}');
  });

  it("the same JSON from an agent stays as written", () => {
    const html = render("sess-mika", SERVICE);
    expect(html).not.toContain("data-system-tip");
    expect(html).toContain("SERVICE_CHANGED");
  });
});

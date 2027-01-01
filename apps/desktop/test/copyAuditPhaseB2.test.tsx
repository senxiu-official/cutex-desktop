// @vitest-environment jsdom
// UI copy audit phase B (owner 2026-12-07), batches 2 / 3 / 6: states the copy alone could not tell apart — an unknown
// saved-password count, the tab's actual identity when handing it over, unknown codes kept next to generic words,
// a first task / project whose outcome is unconfirmed, tool calls that are not business results.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { browserClaimConfirmText } = await import("../src/renderer/src/modules/approvals/browserClaimConfirm");
const { browserErrorText, browserOutcomeUnconfirmed, browserRawCode } = await import("../src/renderer/src/lib/browserErrorText");
const { passwordErrorText } = await import("../src/renderer/src/modules/browser/passwordUi");
const { codeAndMessage } = await import("../src/renderer/src/lib/codeAndMessage");
const { firstTaskOutcomeUnknown } = await import("../src/renderer/src/lib/newAgentSteps");
const { stepAction } = await import("../src/renderer/src/lib/paChat");
const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
const { en } = await import("../src/renderer/src/i18n/en");

const t = (key: string, vars?: Record<string, string | number>) => (vars ? `${key}${JSON.stringify(vars)}` : key);
const words = (catalog: Record<string, string>) => (key: string, vars: Record<string, string | number> = {}) =>
  catalog[key]!.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? `{${name}}`));

describe("tab hand-over confirmation by the tab's actual identity (approvals.browser.confirmClaim)", () => {
  it("an agent-pool tab: the agent's own identity, none of the owner's logins", () => {
    expect(browserClaimConfirmText({ pool: "agent" }, { name: "小爱", tab: "Mail" })[0]).toBe("approvals.browser.confirmClaimAgentPool");
  });
  it("an owner tab of a named identity names it; otherwise the neutral sentence", () => {
    expect(browserClaimConfirmText({ pool: "owner", identity: { kind: "owner", id: "1a2b3c4d", name: "工作邮箱" } }, { name: "小爱", tab: "Mail" }))
      .toEqual(["approvals.browser.confirmClaimOwner", { name: "小爱", tab: "Mail", identity: "工作邮箱" }]);
    expect(browserClaimConfirmText({ pool: "owner" }, { name: "小爱", tab: "Mail" })[0]).toBe("approvals.browser.confirmClaim");
  });
  it("the words exist in zh-CN and en, the agent-pool one without 「你的登录」 as something the agent uses", () => {
    for (const key of ["approvals.browser.confirmClaimOwner", "approvals.browser.confirmClaimAgentPool"]) {
      expect(zhCN[key as keyof typeof zhCN]).toBeTruthy();
      expect(en[key as keyof typeof en]).toBeTruthy();
    }
    expect(zhCN["approvals.browser.confirmClaimAgentPool"]).toContain("不含你的登录信息");
  });
});

describe("unknown codes stay visible next to the generic words (R2)", () => {
  it("a browser code the app does not know is inlined; a known one is not; free text never is", () => {
    expect(browserErrorText(t as never, new Error("brand_new_refusal"))).toBe(`unknownCode.with{"words":"browser.error.unknown","code":"brand_new_refusal"}`);
    expect(browserErrorText(t as never, new Error("permission_denied"))).toBe("browser.error.permission");
    expect(browserErrorText(t as never, new Error("Something the page said <b>here</b>"))).toBe("browser.error.unknown");
    expect(browserRawCode(new Error("Error invoking remote method 'x': Error: weird_code"))).toBe("weird_code");
  });
  it("a password refusal: known reasons as words, an unknown code next to 未能完成密码操作", () => {
    expect(passwordErrorText(t as never, new Error("auth_cancelled"))).toBe("browser.password.error.auth_cancelled");
    expect(passwordErrorText(t as never, new Error("vault_torn"))).toBe(`unknownCode.with{"words":"browser.password.error.failed","code":"vault_torn"}`);
  });
  it("an MCP error: the raw code with its message, once", () => {
    expect(codeAndMessage({ code: "registry_locked", message: "busy" })).toBe("registry_locked: busy");
    expect(codeAndMessage({ code: "registry_locked", message: "registry_locked: busy" })).toBe("registry_locked: busy");
    expect(codeAndMessage({ code: "other", message: "socket hang up" })).toBe("socket hang up");
    expect(codeAndMessage({ code: "only_code", message: "" })).toBe("only_code");
  });
  it("a save whose outcome is unknown is told apart from a refusal", () => {
    expect(browserOutcomeUnconfirmed(new Error("outcome_unknown"))).toBe(true);
    expect(browserOutcomeUnconfirmed(new Error("transport_error"))).toBe(true);
    expect(browserOutcomeUnconfirmed(new Error("permission_denied"))).toBe(false);
    expect(browserOutcomeUnconfirmed(new Error("request_conflict"))).toBe(false);
  });
});

describe("new agent: the first task's send failed vs unconfirmed", () => {
  it("a coded refusal is a failure; no code or a timeout is unconfirmed", () => {
    expect(firstTaskOutcomeUnknown(new Error("session_not_found: no such session"))).toBe(false);
    expect(firstTaskOutcomeUnknown(new Error("fetch failed"))).toBe(true);
    expect(firstTaskOutcomeUnknown(new Error("request_timed_out: slow"))).toBe(true);
  });
});

describe("personal assistant chat: tool calls are not business results (bugs §8)", () => {
  const tool = (server: string, name: string) => ({ kind: "tool", id: "x", turnId: "t", item: { type: "mcpToolCall", id: "x", server, tool: name, status: "completed" } }) as never;
  it("only a booking word makes a booking step; bookmarks, notebooks and sort orders do not", () => {
    expect(stepAction(tool("resy", "book_table")).action).toBe("booking");
    expect(stepAction(tool("opentable", "make_reservation")).action).toBe("booking");
    expect(stepAction(tool("browser", "bookmarks_add")).action).not.toBe("booking");
    expect(stepAction(tool("jupyter", "notebook_run")).action).not.toBe("booking");
  });
  it("the finished words say a tool was called, never that the booking / message / reminder happened", () => {
    for (const action of ["booking", "messageSend", "messageReply", "reminderSet", "reminderCancel", "notifyOwner", "createMember"]) {
      expect(zhCN[`paChat.step.${action}.done` as keyof typeof zhCN]).toMatch(/^调用了/);
      expect(en[`paChat.step.${action}.done` as keyof typeof en]).toMatch(/^Called /);
    }
  });
});

describe("删除身份: an unknown saved-password count is never shown as 0 (bugs §6)", () => {
  let div: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  beforeEach(() => { div = document.createElement("div"); document.body.append(div); root = createRoot(div); });
  afterEach(() => { act(() => root.unmount()); div.remove(); });
  const identity = { id: "1a2b3c4d", name: "工作邮箱", color: "#36f", icon: null, isDefault: false, openTabs: 2, revision: 1 } as never;

  it("null: the unknown sentence (every saved password still goes); a number: the count", async () => {
    const { IdentityConfirmDialog } = await import("../src/renderer/src/modules/browser/IdentityDialogs");
    await act(async () => root.render(h(IdentityConfirmDialog, { identity, kind: "remove", passwords: null, onClose() {}, onDone() {} })));
    const text = () => document.querySelector("[data-identity-confirm-text]")!.textContent!;
    expect(text()).toContain("browser.identity.page.removeConfirmUnknown");
    await act(async () => root.render(h(IdentityConfirmDialog, { identity, kind: "remove", passwords: 0, onClose() {}, onDone() {} })));
    expect(text()).toContain("browser.identity.page.removeConfirm{");
    expect(text()).toContain(`"passwords":0`);
  });
  it("the zh-CN sentences: the unknown one says so and still says all saved passwords are removed", () => {
    const zh = words(zhCN as never);
    expect(zh("browser.identity.page.removeConfirmUnknown", { name: "工作邮箱", n: 2 })).toContain("所有已保存密码都将被永久清除");
    expect(zh("browser.identity.page.removeConfirmUnknown", { name: "工作邮箱", n: 2 })).toContain("数量未知");
    expect(zh("browser.identity.page.removeConfirm", { name: "工作邮箱", n: 2, passwords: 3 })).toContain("全部 3 个已保存密码");
  });
});

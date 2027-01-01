// @vitest-environment jsdom
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrowserEvent, BrowserSendConfirmView } from "../src/shared/browser";
import { I18nProvider, loadLocale, type Locale } from "../src/renderer/src/i18n";
import { BrowserSendConfirm } from "../src/renderer/src/modules/browser/BrowserSendConfirm";
import {
  ensureSendConfirms, forgetSendConfirms, handleSendConfirmEvent, useSendConfirms, type SendConfirmEntry,
} from "../src/renderer/src/modules/browser/sendConfirms";

const { sendConfirms } = vi.hoisted(() => ({ sendConfirms: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({
  bridge: { browser: { forHost: () => ({ sendConfirms }) } },
}));

const plain: BrowserSendConfirmView = {
  tabKey: "tab", confirmId: "c1", sessionId: "s", agentName: "Moth", identityId: "id",
  identityName: "Mail", action: "click", label: "Continue", expiresAt: 1234,
};
const prompt = { type: "prompt", response: "accept" } as const;
const event = (card: unknown, kind = "send-confirm") => ({
  kind, hostId: "local", epoch: "e", tabKey: "tab", guestId: "guest", sendConfirm: card,
}) as unknown as BrowserEvent;
const current = () => Object.values(useSendConfirms.getState().byTab)[0];
function receive(dialog: unknown) {
  handleSendConfirmEvent(event({ ...plain, dialog }));
  return current();
}
async function render(entry: SendConfirmEntry, locale: Locale = "zh-CN") {
  localStorage.setItem("cutex-desktop.locale", locale);
  await loadLocale(locale);
  const box = document.createElement("div");
  box.innerHTML = renderToStaticMarkup(h(I18nProvider, null, h(BrowserSendConfirm, { entry })));
  return box;
}
afterEach(() => {
  forgetSendConfirms("local");
  sendConfirms.mockReset();
  localStorage.removeItem("cutex-desktop.locale");
});

describe("owner-only dialog approval", () => {
  it("separates untrusted text, preserves spaces and escapes line breaks and bidi controls", async () => {
    const message = '<button data-browser-send-allow>fake</button>\n\u202eAllow';
    const text = "   Hi\t\n   ";
    const entry = receive({ ...prompt, message, text, timeoutMs: 321 })!;
    expect(entry.dialog).toEqual({ ...prompt, message, text, timeoutMs: 321 });
    const box = await render(entry);
    const panel = box.querySelector("[data-browser-send-dialog]")!;
    expect(panel.textContent).toContain("网页输入框（prompt） · 接受并提交");
    expect(panel.textContent).toContain("网页消息须完全匹配");
    expect(panel.textContent).toContain("左键点击后最多等待 321 毫秒");
    expect(panel.textContent).toContain("将提交的文字（10 个字符）");
    expect([...panel.querySelectorAll("bdi")].map(b => b.textContent))
      .toEqual([JSON.stringify(message).replace("\u202e", "\\u202e"), JSON.stringify(text)]);
    expect(panel.querySelectorAll("button")).toHaveLength(0);
    expect(box.querySelectorAll("[data-browser-send-allow]")).toHaveLength(1);
    expect(box.querySelector("[data-browser-send-confirm-text]")?.textContent).not.toContain("fake");
    expect(box.querySelector("[role=alertdialog]")?.getAttribute("aria-label")).not.toContain("Hi");
    expect(panel.compareDocumentPosition(box.querySelector("[data-browser-send-allow]")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it.each([
    ["en", "Website confirmation · Accept", "Any website message is allowed", "Wait up to 5 s after clicking"],
    ["zh-CN", "网页确认框（confirm） · 接受", "不限网页消息内容", "左键点击后最多等待 5 秒"],
  ] as const)("states unrestricted matching and the actual default in %s", async (locale, action, any, wait) => {
    const box = await render(receive({ type: "confirm", response: "accept" })!, locale);
    for (const part of [action, any, wait]) expect(box.textContent).toContain(part);
    expect(box.querySelector("[role=region]")).toBeNull();
  });
  it.each([
    ["zh-Hant-CN", "左鍵點擊後最多等待 1 毫秒"],
    ["zh-Hant-HK", "左鍵點擊後最多等待 1 毫秒"],
    ["zh-Hant-TW", "左鍵點選後最多等待 1 毫秒"],
  ] as const)("keeps the regional mouse term and millisecond precision in %s", async (locale, wait) => {
    const box = await render(receive({ ...prompt, timeoutMs: 1 })!, locale);
    expect(box.textContent).toContain(wait);
  });
  it.each([[999, "999 ms"], [1000, "1 s"], [1001, "1.001 s"]] as const)(
    "uses the correct wait unit for %s ms", async (timeoutMs, expected) => {
      const box = await render(receive({ ...prompt, timeoutMs })!, "en");
      expect(box.textContent).toContain("Wait up to " + expected + " after clicking");
    });
  it("quotes fillers, invisible controls and supplementary tags as reversible JSON in both fields", async () => {
    const value = "前\u115f\u1160\u3164\uffa0\u2800\u034f\u200d\u2066\u061c\u{e0061}\u{e007f}🦋后";
    const quoted = '"前\\u115f\\u1160\\u3164\\uffa0\\u2800\\u034f\\u200d\\u2066\\u061c\\udb40\\udc61\\udb40\\udc7f🦋后"';
    const box = await render(receive({ ...prompt, message: value, text: value })!);
    expect([...box.querySelectorAll("bdi")].map(b => b.textContent)).toEqual([quoted, quoted]);
    expect(JSON.parse(quoted)).toBe(value);
  });
  it("distinguishes empty matching and empty input from omitted values", async () => {
    const chinese = await render(receive({ ...prompt, timeoutMs: 1250 })!);
    expect(chinese.textContent).toContain("将提交网页预填的默认文字（批准前看不到内容）");
    expect(chinese.textContent).toContain("左键点击后最多等待 1.25 秒");
    const omitted = await render(receive(prompt)!, "en");
    expect(omitted.textContent).toContain("The website’s default text will be submitted. You can’t see it before approval.");
    const empty = await render(receive({ ...prompt, message: "", text: "" })!, "en");
    expect(empty.textContent).not.toContain("default text");
    expect(empty.textContent).toContain("must match exactly");
    expect([...empty.querySelectorAll("bdi")].map(b => b.textContent)).toEqual(['""', '""']);
    const spaces = await render(receive({ ...prompt, text: "    " })!);
    expect(spaces.querySelector("bdi")?.textContent).toBe('"    "');
    expect(spaces.textContent).toContain("4 个字符");
  });
  it.each(["alert", "prompt", "confirm"])("can show dismiss on an otherwise gated %s click", async type => {
    const panel = (await render(receive({ type, response: "dismiss", message: "Question" })!, "en"))
      .querySelector("[data-browser-send-dialog]")!;
    expect(panel.textContent).toContain("Dismiss");
    expect(panel.textContent).not.toContain("submit");
    expect(panel.querySelectorAll("bdi")).toHaveLength(1);
  });
  it("restores full 4096-code-point fields into separate bounded scroll regions and drops them when answered", async () => {
    const dialog = { ...prompt, message: "🧪".repeat(4095) + "?", text: "🦋".repeat(4095) + " " };
    sendConfirms.mockResolvedValue([{ ...plain, dialog }]);
    ensureSendConfirms("local", "e");
    await vi.waitFor(() => expect(current()?.dialog).toEqual(dialog));
    expect(current()!.dialog).not.toBe(dialog);
    const box = await render(current()!);
    const regions = [...box.querySelectorAll<HTMLElement>("[role=region]")];
    expect(regions.map(r => r.textContent)).toEqual([JSON.stringify(dialog.message), JSON.stringify(dialog.text)]);
    for (const r of regions) {
      expect(r.tabIndex).toBe(0);
      expect(r.className).toContain("overflow-y-auto");
      expect(r.className).toContain("whitespace-break-spaces");
      expect(r.className).toContain("max-h-");
    }
    handleSendConfirmEvent(event({ confirmId: plain.confirmId, outcome: "allowed" }, "send-confirm-ended"));
    expect(current()).toBeUndefined();
  });
  it.each([
    null, undefined, [], { ...prompt, timeoutMs: 0 }, { ...prompt, timeoutMs: 5001 },
    { ...prompt, timeoutMs: "50" }, { ...prompt, timeoutMs: 2.25 },
    { ...prompt, type: "beforeunload" }, { ...prompt, response: "other" }, { ...prompt, message: null },
    { ...prompt, type: "confirm", text: "" }, { ...prompt, response: "dismiss", text: "" },
    { ...prompt, message: "a".repeat(4097) }, { ...prompt, text: "🙂".repeat(4097) }, { ...prompt, extra: true },
  ])("rejects malformed policy #%# without displaying a generic approval", policy => {
    expect(receive(policy)).toBeUndefined();
  });
  it("refuses dialog details on keypress and leaves ordinary clicks and keys unchanged", async () => {
    handleSendConfirmEvent(event({ ...plain, action: "press", key: "Enter", dialog: prompt }));
    expect(current()).toBeUndefined();
    for (const raw of [plain, { ...plain, action: "press", key: "Enter" }]) {
      handleSendConfirmEvent(event(raw));
      expect(current()).not.toHaveProperty("dialog");
      const box = await render(current()!);
      expect(box.querySelector("[data-browser-send-dialog]")).toBeNull();
      expect(box.querySelector("[data-browser-send-allow]")).not.toBeNull();
    }
  });
});

import { describe, expect, it } from "vitest";
import type { CommitTarget } from "@cutex-desktop/browser-cdp";
import { classifySend, matchesSendTarget, sendTargetFacts, SEND_LEXICON } from "../src/main/browser/sendGate";

const none: CommitTarget = { tag: null, type: null, role: null, name: null, editable: null, formOwner: null, formHasSubmit: null, formTextFields: null };
const target = (fields: Partial<CommitTarget>): CommitTarget => ({ ...none, ...fields });
const click = { kind: "click", ref: "r" } as const;
const press = (key: string) => ({ kind: "press", ref: "r", key }) as const;
const textInput = (fields: Partial<CommitTarget> = {}) =>
  target({ tag: "input", type: "text", role: "textbox", editable: true, formOwner: true, formHasSubmit: false, formTextFields: 1, ...fields });

describe("send gate classification", () => {
  const reading = (name: string, child?: string) => sendTargetFacts({
    url: "https://example.test/", pageGeneration: 4, documentEpoch: 2, navigation: 3,
    target: child === undefined ? target({ backendNodeId: 56, tag: "button", role: "button", name })
      : target({ backendNodeId: 56, tag: "span", name: child, ancestors: [target({ tag: "button", role: "button", name })] }),
  });
  it.each([
    ["支付 ¥10", "支付 ¥1000"], ["删除草稿", "删除账户"], ["发送给 Alice", "发送给 Bob"],
    ["Delete draft", "Delete account"], ["确认付款 ¥99", "确认取消订单"], ["购买 30", "购买 3"],
    ["支付 ¥10 (59)", "支付 ¥10 (58)"], ["发送 (59)", "发送 58s"], ["发送给 Alice (59)", "发送给 Bob (58)"],
    ["发送 (59)", "发送  (58)"], ["发送 (59) 完成", "发送 (58) 完成"],
    ["确认预约 14:30", "确认预约 09:30"], ["删除订单 (100245)", "删除订单 (100201)"], ["支付 (100)", "支付 (10)"],
    ["发送 (59)", "发送 (58)"], ["Send 59s", "Send 58s"], ["发送 59 秒", "发送 58 秒"],
    ["发送 1:00", "发送 0:59"], ["购买 (30)", "购买 (3)"],
  ])("expires a button or ancestor approval for %s → %s", (before, after) => {
    for (const child of [undefined, "icon"]) {
      expect(matchesSendTarget(reading(before, child), reading(before, child))).toBe(true);
      expect(matchesSendTarget(reading(before, child), reading(after, child))).toBe(false);
      expect(matchesSendTarget(reading(after, child), reading(before, child))).toBe(false);
    }
  });
  it("checks the hit child's label as well as the ancestor button", () => {
    expect(matchesSendTarget(reading("发送", "(59)"), reading("发送", "(58)"))).toBe(false);
    expect(matchesSendTarget(reading("发送", "Alice"), reading("发送", "Bob"))).toBe(false);
    expect(matchesSendTarget(reading("发送", "59"), reading("发送", "58"))).toBe(false);
    expect(matchesSendTarget(null, null)).toBe(false);
  });
  it("click on a submit control", () => {
    expect(classifySend(click, target({ tag: "input", type: "submit", role: "button", name: "Go" }))).toEqual({ action: "click", label: "Go" });
    expect(classifySend(click, target({ tag: "input", type: "image", role: "button", formOwner: false }))).toEqual({ action: "click", label: "image" });
    expect(classifySend(click, target({ tag: "button", type: "submit", role: "button", name: "Go", formOwner: true }))).toEqual({ action: "click", label: "Go" });
    // No accessible name: the fixed description stands in for the label.
    expect(classifySend(click, target({ tag: "button", type: "submit", role: "button", name: "", formOwner: true }))).toEqual({ action: "click", label: "submit" });
  });
  it("submit button without a form owner, and type=button in a form, are not sends", () => {
    expect(classifySend(click, target({ tag: "button", type: "submit", role: "button", name: "Go", formOwner: false }))).toBeNull();
    expect(classifySend(click, target({ tag: "button", type: "button", role: "button", name: "Go", formOwner: true, formHasSubmit: true }))).toBeNull();
    expect(classifySend(click, target({ tag: "button", type: "reset", role: "button", name: "Clear", formOwner: true }))).toBeNull();
  });
  it("Enter in a form text field with a submit button, or as its only text field", () => {
    expect(classifySend(press("Enter"), textInput({ name: "Search", formHasSubmit: true, formTextFields: 3 })))
      .toEqual({ action: "press", label: "Search", key: "Enter" });
    expect(classifySend(press("Enter"), textInput({ name: "", type: "email" }))).toEqual({ action: "press", label: "email", key: "Enter" });
    for (const type of ["search", "url", "tel", "password", "number"])
      expect(classifySend(press("Enter"), textInput({ type }))).not.toBeNull();
  });
  it("Enter in a form with two text fields and no submit button, outside a form, or in a non-text input is not a send", () => {
    expect(classifySend(press("Enter"), textInput({ formTextFields: 2, formHasSubmit: false }))).toBeNull();
    expect(classifySend(press("Enter"), textInput({ formOwner: false, formHasSubmit: false, formTextFields: 0 }))).toBeNull();
    expect(classifySend(press("Enter"), textInput({ type: "checkbox", role: "checkbox", editable: false, formHasSubmit: true }))).toBeNull();
    expect(classifySend(press("Enter"), textInput({ formOwner: null, formHasSubmit: null, formTextFields: null }))).toBeNull();
  });
  it("confirms plain Enter in editors, leaves Shift+Enter for newlines and recognises Ctrl/Meta+Enter", () => {
    const textarea = target({ tag: "textarea", role: "textbox", editable: true, formOwner: true, formHasSubmit: true, name: "Message" });
    expect(classifySend(press("Enter"), textarea)).toMatchObject({ action: "press", key: "Enter" });
    expect(classifySend(press("Shift+Enter"), textarea)).toBeNull();
    expect(classifySend(press("Control+Enter"), textarea)).toEqual({ action: "press", label: "Message", key: "Ctrl+Enter" });
    expect(classifySend(press("Ctrl+Enter"), textarea)).toEqual({ action: "press", label: "Message", key: "Ctrl+Enter" });
    expect(classifySend(press("Meta+Enter"), textarea)).toEqual({ action: "press", label: "Message", key: "Meta+Enter" });
    expect(classifySend(press("Cmd+Return"), textarea)).toEqual({ action: "press", label: "Message", key: "Meta+Enter" });
    const editor = target({ tag: "div", role: "generic", editable: true, name: "" });
    for (const field of [editor, target({ tag: "div", role: "textbox" })]) {
      expect(classifySend(press("Enter"), field)).not.toBeNull();
      expect(classifySend(press("Shift+Enter"), field)).toBeNull();
    }
    expect(classifySend(press("Ctrl+Enter"), editor)).toEqual({ action: "press", label: "div", key: "Ctrl+Enter" });
    expect(classifySend(press("Meta+Enter"), target({ tag: "div", role: "textbox", editable: null, name: "Reply" }))).not.toBeNull();
    expect(classifySend(press("Meta+Enter"), textInput({ formOwner: false }))).not.toBeNull();
    expect(classifySend(press("Ctrl+Enter"), target({ tag: "button", type: "button", role: "button", editable: false, name: "Go" }))).toBeNull();
    expect(classifySend(press("Ctrl+Space"), editor)).toBeNull();
  });
  it("buttons and links named by the lexicon, on click and on plain Enter / Space", () => {
    const icon = target({ tag: "button", type: "button", role: "button", name: "Send", formOwner: false });
    expect(classifySend(click, icon)).toEqual({ action: "click", label: "Send" });
    expect(classifySend(click, target({ role: "link", name: "Open", ancestors: [icon] }))).toEqual({ action: "click", label: "Send" });
    expect(classifySend(press("Enter"), icon)).toEqual({ action: "press", label: "Send", key: "Enter" });
    expect(classifySend(press(" "), icon)).toEqual({ action: "press", label: "Send", key: "Space" });
    expect(classifySend(press("Space"), icon)).toEqual({ action: "press", label: "Send", key: "Space" });
    expect(classifySend(press("Shift+Enter"), icon)).toBeNull();
    expect(classifySend(press("Tab"), icon)).toBeNull();
    expect(classifySend(click, target({ tag: "a", role: "link", name: " 删除 " }))).toEqual({ action: "click", label: "删除" });
    expect(classifySend(click, target({ tag: "div", role: "button", name: "发送消息" }))).toEqual({ action: "click", label: "发送消息" });
    expect(classifySend(click, target({ tag: "button", role: "button", name: "Delete draft" }))).not.toBeNull();
    expect(classifySend(click, target({ tag: "button", role: "button", name: "  PLACE ORDER  " }))).toBeNull();
    expect(classifySend(click, target({ tag: "button", role: "button", name: "Order now" }))).not.toBeNull();
    expect(classifySend(click, target({ tag: "button", role: "button", name: "Pay" }))).not.toBeNull();
    expect(classifySend(click, target({ tag: "button", role: "button", name: "Send\n message" }))).toEqual({ action: "click", label: "Send message" });
    for (const word of SEND_LEXICON) expect(classifySend(click, target({ role: "button", name: word }))).not.toBeNull();
  });
  it("latin prefixes need a word boundary; 下一步 and other words are not recognised", () => {
    for (const name of ["Postpone", "Sending options", "Payment methods", "Ordering", "Replying", "Deleted items", "下一步", "继续", "Next", ""])
      expect(classifySend(click, target({ tag: "button", type: "button", role: "button", name }))).toBeNull();
    expect(classifySend(click, target({ tag: "button", role: "button", name: "Post" }))).not.toBeNull();
    expect(classifySend(click, target({ tag: "button", role: "button", name: "Send…" }))).not.toBeNull();
  });
  it("other roles, nameless icon buttons and other actions are not recognised", () => {
    expect(classifySend(click, target({ tag: "div", role: "generic", name: "Send" }))).toBeNull();
    expect(classifySend(click, target({ tag: "button", type: "button", role: "button", name: "" }))).toBeNull();
    expect(classifySend(click, target({ tag: "button", type: "button", role: "button", name: null }))).toBeNull();
    expect(classifySend(click, null)).toBeNull();
    const send = target({ tag: "button", type: "submit", role: "button", name: "Send", formOwner: true });
    expect(classifySend({ kind: "fill", ref: "r", text: "x" }, send)).toBeNull();
    expect(classifySend({ kind: "hover", ref: "r" }, send)).toBeNull();
    expect(classifySend({ kind: "select", ref: "r", by: "value", values: ["a"] }, send)).toBeNull();
    expect(classifySend({ kind: "scroll", direction: "down" }, send)).toBeNull();
  });
  it("Enter / Space on a submit control is a send", () => {
    const submit = target({ tag: "button", type: "submit", role: "button", name: "Go", formOwner: true });
    expect(classifySend(press("Enter"), submit)).toEqual({ action: "press", label: "Go", key: "Enter" });
    expect(classifySend(press(" "), submit)).toEqual({ action: "press", label: "Go", key: "Space" });
  });
  it("caps the label at 120 code points", () => {
    const name = `Send ${"😀".repeat(200)}`;
    const result = classifySend(click, target({ role: "button", name }))!;
    expect(Array.from(result.label)).toHaveLength(120);
  });
});

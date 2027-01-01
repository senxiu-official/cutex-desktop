// @vitest-environment jsdom
// P0 2026-12-28 「输入的时候经常被打断」: only the owner's own action moves the focus. Something that arrives by itself
// (an agent's approval / question card) never takes the keys while the owner types in the composer
// (lib/ownerTyping.ts, components/InteractionDock.tsx Card, Conversation's composer hold). The browser side of the
// same report is in browserCoControl.test.ts (provider.focusReturn), browserCarrier.test.ts (disableDialogs) and
// multiWindowP5.test.ts (the webview give-back on the agent's release).
import { act, createElement as h, useLayoutEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../src/renderer/src/i18n", () => ({ translate: (key: string) => key, useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("../src/renderer/src/components/ApprovalSource", () => ({ ApprovalSource: () => null }));
import { InteractionDock } from "../src/renderer/src/components/InteractionDock";
import type { PendingRequest } from "../src/renderer/src/lib/interactions";
import { focusIsFree, noteOwnerKeystroke, OWNER_TYPING_IDLE_MS, ownerTypingRecently, useOwnerTypingHold, watchOwnerTyping } from "../src/renderer/src/lib/ownerTyping";

const question = (id = 4): PendingRequest => ({ id, method: "item/tool/requestUserInput", params: { isBlocking: true,
  questions: [{ id: "q0", header: "Choice", question: "Pick one", isOther: false, isSecret: false, options: [{ label: "Yes", description: "" }, { label: "No", description: "" }] }] } });
const scope = { hostId: "local", sessionId: "s1", threadId: "t1" } as never;

let host: HTMLDivElement, root: Root, composer: HTMLTextAreaElement;
/** jsdom lays nothing out: an element counts as shown when it has this flag. */
const shown = new WeakSet<Element>();
let epoch = Date.now();
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.spyOn(performance, "now").mockImplementation(() => Date.now()); // the keystroke clock follows the fake one
  // Keystrokes are remembered per document across tests: each test's clock starts an hour after the last one's.
  vi.setSystemTime(epoch += 3_600_000);
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
    return (shown.has(this) ? [{ width: 1, height: 1 }] : []) as unknown as DOMRectList;
  });
  composer = document.createElement("textarea"); shown.add(composer); document.body.append(composer);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount()); host.remove(); composer.remove();
  vi.useRealTimers(); vi.restoreAllMocks();
});
const card = () => host.querySelector<HTMLElement>("[tabindex='-1']")!;
const replies = vi.fn();
const dock = (pending: PendingRequest[], takeFocus = true) =>
  act(() => root.render(h(InteractionDock, { pending, optionsV1: true, draftScope: scope, onReply: replies, takeFocus })));
const freeText = (id: number): PendingRequest => ({ id, method: "item/tool/requestUserInput", params: { isBlocking: true,
  questions: [{ id: "q0", header: "Name", question: "Which one?", isOther: false, isSecret: false, options: null }] } });
const approval = (id: number): PendingRequest => ({ id, method: "item/commandExecution/requestApproval", params: { kind: "command", threadId: "t1", turnId: "u1",
  itemId: `cmd${id}`, startedAtMs: 0, environmentId: null, command: "rm -rf build", cwd: "/tmp", reason: "probe", availableDecisions: ["accept", "decline", "cancel"] } });
const setValue = (input: HTMLInputElement, text: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const enter = () => act(() => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true })); });
const typing = () => { composer.focus(); noteOwnerKeystroke(document); };

describe("owner typing (lib/ownerTyping.ts)", () => {
  it("counts only the owner's own keystrokes in text fields, for OWNER_TYPING_IDLE_MS", () => {
    const doc = document.implementation.createHTMLDocument("t");
    watchOwnerTyping(doc);
    // Script-made key events (an agent's, a page's) are not the owner's typing.
    doc.body.append(doc.createElement("textarea"));
    doc.querySelector("textarea")!.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
    expect(ownerTypingRecently(doc)).toBe(false);
    noteOwnerKeystroke(doc, doc.querySelector("textarea"));
    expect(ownerTypingRecently(doc)).toBe(true);
    vi.advanceTimersByTime(OWNER_TYPING_IDLE_MS - 10);
    expect(ownerTypingRecently(doc)).toBe(true);
    vi.advanceTimersByTime(20);
    expect(ownerTypingRecently(doc)).toBe(false);
  });
  it("the focus is free only when it is nowhere, gone, hidden or already inside", () => {
    const own = document.createElement("div"), inner = document.createElement("button");
    own.append(inner); document.body.append(own);
    (document.activeElement as HTMLElement | null)?.blur();
    expect(focusIsFree(document, own)).toBe(true);
    composer.focus();
    expect(focusIsFree(document, own)).toBe(false);
    shown.delete(composer);
    expect(focusIsFree(document, own)).toBe(true);
    inner.focus();
    expect(focusIsFree(document, own)).toBe(true);
    own.remove();
  });
  it("the composer hold starts only when the trigger arrives during typing, and ends once they stop", () => {
    let hold: boolean[] = [];
    let set!: (value: boolean) => void;
    function Probe() { const [trigger, setTrigger] = useState(false); set = setTrigger;
      const value = useOwnerTypingHold(trigger, document);
      useLayoutEffect(() => { hold.push(value); }); // what was committed (painted), not discarded renders
      return null; }
    act(() => root.render(h(Probe)));
    typing();
    act(() => set(true));
    // Decided during the render that saw the trigger: never one committed frame with the composer hidden.
    expect(hold).toEqual([false, true]);
    for (let i = 0; i < 4; i++) { act(() => { vi.advanceTimersByTime(500); }); noteOwnerKeystroke(document); }
    expect(hold.at(-1)).toBe(true);
    act(() => { vi.advanceTimersByTime(OWNER_TYPING_IDLE_MS + 300); });
    expect(hold.at(-1)).toBe(false);
    // A trigger while not typing holds nothing.
    hold = []; act(() => set(false)); act(() => set(true));
    expect(hold.at(-1)).toBe(false);
  });
});

describe("an approval / question card arriving by itself (InteractionDock)", () => {
  it("while the owner types, the composer keeps the focus; after they stop the card does not take it from a visible field", () => {
    typing();
    dock([question()]);
    expect(document.activeElement).toBe(composer);
    act(() => { vi.advanceTimersByTime(OWNER_TYPING_IDLE_MS + 500); });
    expect(document.activeElement).toBe(composer);
  });
  it("replacing the composer (hidden by the card): it waits until the owner stops typing, then takes the focus", () => {
    typing();
    dock([question()]);
    shown.delete(composer); // Conversation hides the composer block once the hold ends
    act(() => { vi.advanceTimersByTime(OWNER_TYPING_IDLE_MS - 300); });
    expect(document.activeElement).toBe(composer);
    act(() => { vi.advanceTimersByTime(800); });
    expect(document.activeElement).toBe(card());
  });
  it("with the focus nowhere it takes it at once (keyboard answers stay available)", () => {
    composer.blur();
    dock([question()]);
    expect(document.activeElement).toBe(card());
  });
  it("each next card (a second request, a re-render) leaves the owner's field alone", () => {
    typing();
    dock([question(4)]);
    dock([question(5), question(4)]);
    dock([question(5)]);
    act(() => { vi.advanceTimersByTime(OWNER_TYPING_IDLE_MS + 500); });
    expect(document.activeElement).toBe(composer);
  });
  it("answering a card in its text field: the next card takes the focus at once (review P3)", () => {
    replies.mockClear();
    composer.blur();
    dock([freeText(6)]);
    const field = host.querySelector("input")!;
    field.focus(); setValue(field, "alpha");
    noteOwnerKeystroke(document, field);
    expect(ownerTypingRecently(document)).toBe(true);
    // The owner submits it: their typing there is done.
    act(() => { field.form!.requestSubmit(); });
    expect(replies).toHaveBeenCalledOnce();
    expect(ownerTypingRecently(document)).toBe(false);
    dock([question(7)]);
    expect(document.activeElement).toBe(card());
  });
  it("a card that goes away while the owner types in it hands the next one — an approval — no Enter (review P2)", () => {
    replies.mockClear();
    composer.blur();
    dock([freeText(8)]);
    const field = host.querySelector("input")!;
    field.focus(); setValue(field, "half an answ");
    noteOwnerKeystroke(document, field);
    // Answered on another device / the turn was interrupted: A is gone unsubmitted; B is a command approval.
    dock([approval(9)]);
    expect(document.activeElement).not.toBe(card());
    enter();
    expect(replies).not.toHaveBeenCalled();
    // Once the owner has stopped, B takes the focus as usual.
    act(() => { vi.advanceTimersByTime(OWNER_TYPING_IDLE_MS + 500); });
    expect(document.activeElement).toBe(card());
    expect(replies).not.toHaveBeenCalled();
  });
  it("a dock that may not take focus (a side chat's, or the hold) never moves it", () => {
    composer.blur();
    dock([question()], false);
    expect(document.activeElement).toBe(document.body);
  });
});

// @vitest-environment jsdom
// The composer's pending owner notices (owner 2026-12-08): a click opens the notice in the panel above the composer
// without jumping; 「跳到这条消息」 inside it is the only jump; 「+N」 switches the panel; a notice that takes no reply
// offers the card's own actions (知道了, a safety block's 批准一次 / 不批准). components/PendingOwnerNotes.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OwnerNotification } from "@cutex-desktop/protocol";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fx = vi.hoisted(() => ({
  byId: {} as Record<string, unknown>,
  focusOwnerNote: vi.fn(),
  ownerNotifyAct: vi.fn(async () => ({ ok: true })),
  safetyCheckAct: vi.fn(async () => ({ ok: true })),
  menu: [] as Array<{ label: string; title?: string; onSelect(): void }>,
  replyBusy: undefined as undefined | ((busy: boolean) => void),
}));
vi.mock("../src/renderer/src/lib/ownerNotifyStore", () => ({
  useHostOwnerNotes: () => fx.byId,
  focusOwnerNote: fx.focusOwnerNote,
  ownerNotifyAct: fx.ownerNotifyAct,
  safetyCheckAct: fx.safetyCheckAct,
}));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ openMenuAbove: (_el: HTMLElement, entries: typeof fx.menu) => { fx.menu = entries; } }));
vi.mock("../src/renderer/src/lib/conversationScope", async () => ({ ConversationScope: (await import("react")).createContext(null), useConvScope: () => null, convNotify: () => {} }));
vi.mock("../src/renderer/src/lib/time", () => ({ useClock: () => 0, formatWhen: () => "3 days ago", formatAbsolute: () => "2026-12-05 09:00" }));
vi.mock("../src/renderer/src/components/Markdown", () => ({ Markdown: ({ text }: { text: string }) => h("p", { "data-md": "" }, text) }));
// The reply box's own behaviour is OwnerReplyBox's; here: its record, the panel's actions beside it, and the send lock.
vi.mock("../src/renderer/src/components/OwnerReplyBox", () => ({
  OwnerReplyBox: ({ record, actions, locked, onBusy }: { record: { notificationId: string }; actions?: unknown; locked?: boolean; onBusy?(busy: boolean): void }) => {
    fx.replyBusy = onBusy;
    return h("div", null, h("textarea", { "data-reply-box": record.notificationId }), actions as never, h("button", { "data-send": "", disabled: !!locked }));
  },
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string) => key }) }));
vi.mock("../src/renderer/src/lib/resizeHub", () => ({ sharedResizeObserver: () => ({ observe() {}, disconnect() {} }) }));

const { PendingOwnerNotes } = await import("../src/renderer/src/components/PendingOwnerNotes");

const base = { agentId: "s", level: "info", channels: ["desktop"], origin: "agent", state: "open", needsReply: false } as const;
const note = (id: string, extra: Partial<OwnerNotification>): OwnerNotification =>
  ({ ...base, notificationId: id, createdAt: "2026-12-05T09:00:00Z", text: `${id} text\nsecond line`, ...extra }) as OwnerNotification;
const reply = note("ntf-reply", { needsReply: true, createdAt: "2026-11-01T09:00:00Z" });
const message = note("ntf-message", {});
const safety = note("ntf-safety", {
  origin: "system",
  safetyBlock: { blockId: "sb-1", threadId: "t-1", itemId: "i-1", toolName: "Bash", command: "rm -f $X/*", reason: "possibly empty variable", state: "blocked", blockedAt: "2026-12-05T09:00:00Z", grantSeconds: 1800, expiresAt: null },
} as Partial<OwnerNotification>);

let root: Root, host: HTMLDivElement;
beforeEach(() => {
  fx.byId = {}; fx.menu = [];
  fx.focusOwnerNote.mockClear(); fx.ownerNotifyAct.mockClear(); fx.safetyCheckAct.mockClear();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });
const render = (...notes: OwnerNotification[]) => {
  fx.byId = Object.fromEntries(notes.map((n) => [n.notificationId, n]));
  act(() => root.render(h(PendingOwnerNotes, { sessionId: "s", hostId: "local" })));
};
const line = () => host.querySelector<HTMLButtonElement>("[data-pending-line]")!;
const panel = () => host.querySelector<HTMLElement>("[data-pending-reply-panel]");

describe("pending owner notices above the composer", () => {
  it("a click opens the notice in the panel without jumping; a second click closes it", () => {
    render(reply);
    expect(line().title).toBe("ownerNotify.pending.expand\n2026-12-05 09:00");
    act(() => line().click());
    expect(fx.focusOwnerNote).not.toHaveBeenCalled();
    expect(panel()?.getAttribute("data-pending-note")).toBe("ntf-reply");
    expect(panel()!.textContent).toContain("ownerNotify.pending.awaitsReply");
    expect(panel()!.querySelector("[data-md]")!.textContent).toBe("ntf-reply text\nsecond line");
    expect(panel()!.querySelector("[data-reply-box='ntf-reply']")).not.toBeNull();
    expect(line().getAttribute("aria-expanded")).toBe("true");
    act(() => line().click());
    expect(panel()).toBeNull();
    expect(fx.focusOwnerNote).not.toHaveBeenCalled();
  });
  it("「跳到这条消息」 in the panel is the only jump", () => {
    render(reply);
    act(() => line().click());
    act(() => panel()!.querySelector<HTMLButtonElement>("[data-pending-jump]")!.click());
    expect(fx.focusOwnerNote).toHaveBeenCalledExactlyOnceWith("s", "ntf-reply", "local");
  });
  it("回复 opens the same panel; Esc and the close button close it", () => {
    render(reply);
    act(() => host.querySelector<HTMLButtonElement>("[data-pending-reply]")!.click());
    expect(panel()?.getAttribute("data-pending-note")).toBe("ntf-reply");
    act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(panel()).toBeNull();
    act(() => line().click());
    act(() => panel()!.querySelector<HTMLButtonElement>("[data-pending-close]")!.click());
    expect(panel()).toBeNull();
  });
  it("「+N」 opens the chosen notice in the panel and switches between them, never jumping", () => {
    render(reply, message);
    act(() => host.querySelector<HTMLButtonElement>("[data-pending-more]")!.click());
    expect(fx.menu.map((entry) => entry.title)).toEqual(["ownerNotify.pending.expand", "ownerNotify.pending.expand"]);
    act(() => fx.menu[1]!.onSelect());
    expect(panel()?.getAttribute("data-pending-note")).toBe("ntf-message");
    act(() => fx.menu[0]!.onSelect());
    expect(panel()?.getAttribute("data-pending-note")).toBe("ntf-reply");
    expect(fx.focusOwnerNote).not.toHaveBeenCalled();
  });
  it("a message that takes no reply offers 知道了 (the card's action); once read the panel goes", async () => {
    render(message);
    act(() => line().click());
    expect(panel()!.querySelector("[data-reply-box]")).toBeNull();
    const ack = panel()!.querySelector<HTMLButtonElement>("[data-pending-ack]")!;
    expect(ack.textContent).toBe("ownerNotify.ack");
    await act(async () => { ack.click(); });
    expect(fx.ownerNotifyAct).toHaveBeenCalledWith(message, "ack", undefined, "local");
    // Read elsewhere (or by that click): no longer pending, the panel closes by itself.
    render({ ...message, state: "acknowledged" });
    expect(host.querySelector("[data-pending-owner-notes]")).toBeNull();
  });
  it("a stopped command shows the command and 批准一次 / 不批准 (the card's decision)", async () => {
    render(safety, reply);
    act(() => line().click());
    expect(panel()?.getAttribute("data-pending-note")).toBe("ntf-safety");
    expect(panel()!.querySelector("[data-safety-command]")!.textContent).toBe("rm -f $X/*");
    await act(async () => { panel()!.querySelector<HTMLButtonElement>("[data-pending-grant]")!.click(); });
    expect(fx.safetyCheckAct).toHaveBeenCalledWith(safety, "grant", "local");
    // Decided elsewhere: the next notice leads and the panel is gone.
    render(reply);
    expect(panel()).toBeNull();
  });
  // Owner 2026-12-09: 不回复 used to need 跳到这条消息 and the card.
  it("a notice that takes a reply offers the card's 知道了 (unread) and 不回复 beside the reply box; 不回复 closes the panel", async () => {
    render(reply, message);
    act(() => line().click());
    const ack = panel()!.querySelector<HTMLButtonElement>("[data-pending-ack]")!;
    const dismiss = panel()!.querySelector<HTMLButtonElement>("[data-pending-dismiss]")!;
    expect(ack.textContent).toBe("ownerNotify.ack");
    expect(dismiss.textContent).toBe("ownerNotify.dismiss");
    expect(dismiss.title).toBe("ownerNotify.dismissHint");
    expect(dismiss.className).toContain("text-muted");
    // While a reply is sending neither competes with it.
    act(() => fx.replyBusy!(true));
    expect([ack.disabled, dismiss.disabled]).toEqual([true, true]);
    act(() => fx.replyBusy!(false));
    expect([ack.disabled, dismiss.disabled]).toEqual([false, false]);
    // While 不回复 runs, 发送 waits.
    let finish!: (value: { ok: boolean }) => void;
    fx.ownerNotifyAct.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }) as never);
    act(() => dismiss.click());
    expect(fx.ownerNotifyAct).toHaveBeenCalledWith(reply, "dismiss", undefined, "local");
    expect(panel()!.querySelector<HTMLButtonElement>("[data-send]")!.disabled).toBe(true);
    await act(async () => { finish({ ok: true }); });
    expect(panel()).toBeNull();
  });
  it("read but unanswered: only 不回复 beside the reply box; a refused 不回复 keeps the panel", async () => {
    render({ ...reply, state: "acknowledged" });
    act(() => line().click());
    expect(panel()!.querySelector("[data-pending-ack]")).toBeNull();
    fx.ownerNotifyAct.mockImplementationOnce(async () => ({ ok: false, error: { code: "notification_closed", message: "" } }) as never);
    await act(async () => { panel()!.querySelector<HTMLButtonElement>("[data-pending-dismiss]")!.click(); });
    expect(panel()?.getAttribute("data-pending-note")).toBe("ntf-reply");
  });
});

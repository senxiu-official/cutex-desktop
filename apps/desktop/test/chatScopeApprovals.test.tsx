// @vitest-environment jsdom
// 对话和查看 (chat) devices and approval cards (owner 2026-12-24, audit56-1b F4; cutex chat-scope-session-approvals):
// on a host with the feature a chat device answers one command or file change (accept / acceptForSession / decline /
// cancel); lasting rules and the permission request say on hover that they need 完全控制 and do nothing when pressed or
// keyed; on an older host every approval choice says so. A full device (or an unknown scope) is unchanged.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CommandExecutionApprovalDecision } from "@cutex-desktop/protocol/codex/v2";

vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));

const { InteractionDock } = await import("../src/renderer/src/components/InteractionDock");
const { approvalReach, choiceBlock, toInteraction, CHAT_SCOPE_SESSION_APPROVALS_FEATURE } = await import("../src/renderer/src/lib/interactions");
type PendingRequest = import("../src/renderer/src/lib/interactions").PendingRequest;

const NEW_HOST = new Set([CHAT_SCOPE_SESSION_APPROVALS_FEATURE]);
const OLD_HOST = new Set<string>();

const command = (availableDecisions?: CommandExecutionApprovalDecision[]): PendingRequest => ({
  id: 7,
  method: "item/commandExecution/requestApproval",
  params: { threadId: "t", turnId: "u", itemId: "i", command: "rm -rf build", cwd: "/w", ...(availableDecisions ? { availableDecisions } : {}) },
});
const fileChange: PendingRequest = { id: 8, method: "item/fileChange/requestApproval", params: { threadId: "t", turnId: "u", itemId: "i", claudePermissionRules: ["Edit(src/**)"] } };
const permissions: PendingRequest = { id: 9, method: "item/permissions/requestApproval", params: { threadId: "t", turnId: "u", itemId: "i", reason: "network", cwd: "/w", permissions: { network: { enabled: true } } } };
const RULE: CommandExecutionApprovalDecision = { acceptWithExecpolicyAmendment: { execpolicy_amendment: ["rm"] } };

describe("approvalReach / choiceBlock", () => {
  it("the owner's full device answers all; chat and read devices and senders are narrowed as the host says", () => {
    const owner = (scope: "full" | "chat" | "read" | null) => ({ scope, isOwner: true });
    const sender = (scope: "full" | "chat" | "read" | null) => ({ scope, isOwner: false });
    expect(approvalReach(owner("full"), NEW_HOST)).toBe("all");
    expect(approvalReach(owner(null), OLD_HOST)).toBe("all");
    expect(approvalReach(owner("chat"), NEW_HOST)).toBe("session");
    expect(approvalReach(owner("chat"), OLD_HOST)).toBe("none");
    // A side chat's cards: cutex answers them for full devices only, whatever the host's version.
    expect(approvalReach(owner("chat"), NEW_HOST, true)).toBe("sideChat");
    expect(approvalReach(owner("full"), NEW_HOST, true)).toBe("all");
    // A 只查看 device answers nothing anywhere.
    expect(approvalReach(owner("read"), NEW_HOST)).toBe("read");
    expect(approvalReach(sender("read"), OLD_HOST)).toBe("read");
    // A user with send rights who is not the owner: single decisions on a newer host; an older host lets a full device answer all.
    expect(approvalReach(sender("full"), NEW_HOST)).toBe("sender");
    expect(approvalReach(sender("chat"), NEW_HOST)).toBe("sender");
    expect(approvalReach(sender("full"), OLD_HOST)).toBe("all");
    expect(approvalReach(sender("chat"), OLD_HOST)).toBe("none");
  });

  it("a sender: single decisions pass; lasting rules and permission requests are the owner's", () => {
    const cmd = toInteraction(command(["accept", "acceptForSession", RULE, "decline", "cancel"]));
    if (cmd.kind !== "approval") throw new Error("approval");
    expect(cmd.choices.map((c) => choiceBlock("sender", cmd.request.method, c))).toEqual([null, null, "owner", null, null]);
    const perm = toInteraction(permissions);
    if (perm.kind !== "approval") throw new Error("approval");
    expect(perm.choices.map((c) => choiceBlock("sender", perm.request.method, c))).toEqual(["owner", "owner", "owner"]);
    expect(cmd.choices.map((c) => choiceBlock("read", cmd.request.method, c))).toEqual(["read", "read", "read", "read", "read"]);
  });

  it("a chat device on a newer host: the four single decisions pass; rules and permission requests need full", () => {
    const cmd = toInteraction(command(["accept", "acceptForSession", RULE, "decline", "cancel"]));
    if (cmd.kind !== "approval") throw new Error("approval");
    expect(cmd.choices.map((c) => choiceBlock("session", cmd.request.method, c))).toEqual([null, null, "rule", null, null]);
    const file = toInteraction(fileChange);
    if (file.kind !== "approval") throw new Error("approval");
    expect(file.choices.map((c) => [c.label, choiceBlock("session", file.request.method, c)])).toEqual([["accept", null], ["acceptForSession", null], ["acceptForProject", "rule"], ["decline", null]]);
    const perm = toInteraction(permissions);
    if (perm.kind !== "approval") throw new Error("approval");
    expect(perm.choices.map((c) => choiceBlock("session", perm.request.method, c))).toEqual(["permissions", "permissions", "permissions"]);
  });

  it("an older host blocks every choice; a full device none", () => {
    const cmd = toInteraction(command());
    if (cmd.kind !== "approval") throw new Error("approval");
    expect(cmd.choices.map((c) => choiceBlock("none", cmd.request.method, c))).toEqual(["host", "host", "host"]);
    expect(cmd.choices.map((c) => choiceBlock("all", cmd.request.method, c))).toEqual([null, null, null]);
  });
});

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = host = null;
});

function mount(request: PendingRequest, reach: import("../src/renderer/src/lib/interactions").ApprovalReach) {
  const onReply = vi.fn();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root!.render(h(InteractionDock, { pending: [request], reach, runtime: null, onReply })));
  const buttons = [...host.querySelectorAll<HTMLButtonElement>("button")];
  const card = host.querySelector<HTMLElement>("[tabindex='-1']")!;
  const key = (k: string) => act(() => { card.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })); });
  return { onReply, buttons, key, note: () => host!.querySelector("[data-interaction-scope-note]") };
}

describe("InteractionDock with a reach", () => {
  it("a chat device on a newer host: 允许 answers; the rule choice explains and does nothing on click or its number key", () => {
    const { onReply, buttons, key, note } = mount(command(["accept", RULE, "decline"]), "session");
    expect(buttons.map((b) => b.getAttribute("data-disabled-reason"))).toEqual([null, "interaction.scope.rule", null]);
    expect(buttons[1]!.getAttribute("aria-disabled")).toBe("true");
    act(() => buttons[1]!.click());
    key("2");
    expect(onReply).not.toHaveBeenCalled();
    expect(note()).toBeNull();
    act(() => buttons[0]!.click());
    expect(onReply).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }), { result: { decision: "accept" } });
    key("Escape");
    expect(onReply).toHaveBeenLastCalledWith(expect.objectContaining({ id: 7 }), { result: { decision: "decline" } });
  });

  it("the permission request on a chat device: every choice blocked, one note on the card, Esc grants and declines nothing", () => {
    const { onReply, buttons, key, note } = mount(permissions, "session");
    expect(buttons.every((b) => b.getAttribute("data-disabled-reason") === "interaction.scope.permissions")).toBe(true);
    expect(note()?.textContent).toBe("interaction.scope.permissions");
    key("Escape");
    key("Enter");
    act(() => buttons[2]!.click());
    expect(onReply).not.toHaveBeenCalled();
  });

  it("a chat device on an older host: every choice names the host's version; no key hints", () => {
    const { onReply, buttons, key, note } = mount(command(), "none");
    expect(buttons.every((b) => b.getAttribute("data-disabled-reason") === "interaction.scope.host")).toBe(true);
    expect(note()?.textContent).toBe("interaction.scope.host");
    // Nothing to pick: no key hints at all.
    expect(host!.querySelector("[data-interaction-keys]")).toBeNull();
    key("1");
    key("Escape");
    expect(onReply).not.toHaveBeenCalled();
  });

  it("a side chat on a chat device: every approval choice says it needs full control", () => {
    const { onReply, buttons, key, note } = mount(command(), "sideChat");
    expect(buttons.every((b) => b.getAttribute("data-disabled-reason") === "interaction.scope.sideChat")).toBe(true);
    expect(note()?.textContent).toBe("interaction.scope.sideChat");
    key("1");
    key("Escape");
    expect(onReply).not.toHaveBeenCalled();
  });

  it("the highlight starts on the first choice that can be sent; Enter on a closed one sends nothing", () => {
    const { onReply, buttons, key } = mount(command([RULE, "accept", "decline"]), "session");
    // The rule (first) is closed: Enter answers 允许, the first open choice.
    key("Enter");
    expect(onReply).toHaveBeenLastCalledWith(expect.objectContaining({ id: 7 }), { result: { decision: "accept" } });
    onReply.mockClear();
    // Move the highlight back onto the rule: Enter there sends nothing.
    key("ArrowUp");
    key("Enter");
    expect(onReply).not.toHaveBeenCalled();
    expect(buttons[0]!.className).toContain("ring-2");
  });

  it("a 只查看 device: every approval choice says so; a question card is read-only with the reason", () => {
    const { onReply, buttons, key, note } = mount(command(), "read");
    expect(buttons.every((b) => b.getAttribute("data-disabled-reason") === "interaction.scope.read")).toBe(true);
    expect(note()?.textContent).toBe("interaction.scope.read");
    key("Enter");
    expect(onReply).not.toHaveBeenCalled();
    act(() => root!.unmount());
    host!.remove();
    const question: PendingRequest = { id: 11, method: "item/tool/requestUserInput", params: { threadId: "t", turnId: "u", itemId: "i", isBlocking: true, autoResolutionMs: null, questions: [{ id: "q", header: "H", question: "Q?", isOther: false, isSecret: false, options: [{ label: "A", description: "" }] }] } };
    const second = mount(question, "read");
    expect(host!.querySelector("[data-dock-readonly]")?.getAttribute("data-dock-readonly")).toBe("scope");
    expect(host!.querySelector("[data-dock-readonly]")?.hasAttribute("inert")).toBe(true);
    expect(second.note()?.textContent).toBe("interaction.scope.read");
  });

  it("a side chat on a chat device: a question or MCP prompt is read-only with the reason; nothing answers", () => {
    const elicitation: PendingRequest = { id: 12, method: "mcpServer/elicitation/request", params: { threadId: "t", turnId: null, serverName: "srv", mode: "form", message: "Fill", requestedSchema: { type: "object", properties: {} } } };
    const { onReply, buttons, note } = mount(elicitation, "sideChat");
    expect(note()?.textContent).toBe("interaction.scope.sideChat");
    expect(host!.querySelector("[data-dock-readonly]")?.getAttribute("data-dock-readonly")).toBe("scope");
    act(() => buttons[0]?.click());
    expect(onReply).not.toHaveBeenCalled();
  });

  it("a sender on a newer host: the rule choice says only the owner may save it", () => {
    const { onReply, buttons } = mount(command(["accept", RULE, "decline"]), "sender");
    expect(buttons.map((b) => b.getAttribute("data-disabled-reason"))).toEqual([null, "interaction.scope.owner", null]);
    act(() => buttons[1]!.click());
    expect(onReply).not.toHaveBeenCalled();
  });

  it("a full device: unchanged, every choice answers", () => {
    const { onReply, buttons } = mount(command(["accept", RULE, "decline"]), "all");
    expect(buttons.some((b) => b.hasAttribute("data-disabled-reason"))).toBe(false);
    act(() => buttons[1]!.click());
    expect(onReply).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }), { result: { decision: RULE } });
  });
});

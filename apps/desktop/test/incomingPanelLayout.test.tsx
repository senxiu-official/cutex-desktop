// @vitest-environment jsdom
// docs/ui item-with-actions §6「原因码对照」: how each letter state shows in the incoming-review panel — actions under
// the bubble while any can act (a blocked one keeps its reason, reachable by keyboard), a result Tag once none can.
import { act, createElement, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IncomingItem } from "../src/shared/incomingReview";
import { IncomingPanel } from "../src/renderer/src/modules/conversation/IncomingPanel";

const fx = vi.hoisted(() => ({ items: [] as unknown[], hold: "off", busy: false, review: null as unknown, manage: true,
  say: (key: string, vars?: Record<string, unknown>) => vars?.code !== undefined ? `${key}(${String(vars.code)})` : key }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: fx.say, locale: "zh-CN" }), translate: fx.say }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: vi.fn() }));
vi.mock("../src/renderer/src/lib/agentPause", () => ({ noteAgentPause: vi.fn() }));
vi.mock("../src/renderer/src/lib/delegationStore", () => ({ refreshDelegation: vi.fn() }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Toggle: ({ checked, label, ...rest }: { checked: boolean; label?: string } & Record<string, unknown>) => createElement("button", { type: "button", role: "switch", "aria-checked": checked, "aria-label": label, ...Object.fromEntries(Object.entries(rest).filter(([k]) => k.startsWith("data-"))) }),
  Select: ({ value, label }: { value: string; label?: string }) => createElement("select", { "aria-label": label, value, readOnly: true }),
}));
vi.mock("../src/renderer/src/modules/conversation/IncomingBubble", () => ({
  IncomingBubble: ({ content, tag, actions }: { content: string; tag?: ReactNode; actions?: ReactNode }) =>
    createElement("div", { "data-bubble": content }, tag, createElement("div", { "data-actions": "" }, actions)),
}));
vi.mock("../src/renderer/src/store", () => ({
  useApp: Object.assign((read: (s: object) => unknown) => read({}), { getState: () => ({ notify: vi.fn(), refreshHostSidebar: vi.fn() }) }),
  sidebarOf: () => ({ active: [{ cutexSessionId: "a", displayName: "A" }] }),
  viewOf: () => undefined,
}));
vi.mock("../src/renderer/src/lib/incomingReview", () => ({
  useIncoming: () => ({ enabled: true, busy: fx.busy, page: { items: fx.items, review: fx.review, permissions: { manage: fx.manage }, hold: { mode: fx.hold, revision: "h" }, pendingCount: fx.items.length, localSenderHostId: "local" } }),
  changeIncoming: vi.fn(), moreIncoming: vi.fn(),
}));

const allow = { allowed: true };
function letter(id: string, patch: Partial<IncomingItem> = {}): IncomingItem {
  return { inputId: id, revision: "1", origin: "revertPause", kind: "message", status: "pending", sender: null, receivedAt: "2026-12-13T12:00:00Z",
    summary: id, contentAvailable: true, readEvidence: "unclaimed", actions: { release: allow, abandon: allow, retain: allow }, ...patch };
}

let root: Root;
let host: HTMLElement;
const row = (id: string) => host.querySelector<HTMLElement>(`[data-incoming-item="${id}"]`)!;
const actions = (id: string) => row(id).querySelector<HTMLElement>("[data-actions]")!;
function render() {
  act(() => root.render(createElement(IncomingPanel, { hostId: "local", sessionId: "a", visible: true } as ComponentProps<typeof IncomingPanel>)));
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fx.busy = false;
  fx.hold = "off";
  fx.review = null;
  fx.manage = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("incoming letters (item with actions)", () => {
  it("keeps release… and discard under the bubble, with the kind as a Tag, no rule between letters", () => {
    fx.items = [letter("p")];
    render();
    const drop = actions("p").querySelector<HTMLButtonElement>("[data-incoming-drop]")!;
    const release = actions("p").querySelector<HTMLButtonElement>("[data-incoming-release]")!;
    expect(release.textContent).toBe("conversation.incoming.releaseOpen");
    expect(release.querySelector("svg")).toBeNull();
    expect(drop.className).toContain("text-danger-text");
    expect(release.hasAttribute("aria-disabled") || drop.hasAttribute("aria-disabled")).toBe(false);
    expect(row("p").textContent).toContain("conversation.incoming.message");
    expect(row("p").className).not.toContain("border-b");
  });
  it("swaps the buttons for a result Tag once nothing can act: handled, already read (reason in ⓘ), unknown status", () => {
    fx.items = [
      letter("done", { status: "released" }), letter("gone", { status: "abandoned" }),
      letter("read", { status: "possiblyRead", readEvidence: "enteredContext", actions: { release: { allowed: false, reason: "possiblyRead" }, abandon: { allowed: false, reason: "possiblyRead" }, retain: allow } }),
      letter("odd", { status: "archived_later" }),
    ];
    render();
    for (const id of ["done", "gone", "read", "odd"]) expect(actions(id).querySelector("button")).toBeNull();
    expect(actions("done").textContent).toBe("conversation.incoming.released");
    expect(actions("gone").textContent).toBe("conversation.incoming.abandoned");
    expect(actions("read").textContent).toBe("conversation.incoming.read");
    expect(actions("read").querySelector("[data-info-mark]")?.getAttribute("data-tip")).toBe("conversation.incoming.blocked");
    expect(actions("odd").textContent).toBe("conversation.incoming.otherStatus(archived_later)");
  });
  it("blocks only the action that cannot run and says why on hover and focus; unknown reasons name their code", () => {
    fx.items = [
      letter("lost", { contentAvailable: false }),
      letter("new", { actions: { release: allow, abandon: { allowed: false, reason: "new_reason" }, retain: allow } }),
    ];
    render();
    const lostRelease = actions("lost").querySelector<HTMLButtonElement>("[data-incoming-release]")!;
    expect(lostRelease.getAttribute("aria-disabled")).toBe("true");
    expect(lostRelease.getAttribute("data-tip")).toBe("conversation.incoming.unavailableRelease");
    expect(lostRelease.disabled).toBe(false);
    expect(actions("lost").querySelector("[data-incoming-drop]")!.hasAttribute("aria-disabled")).toBe(false);
    const newDrop = actions("new").querySelector<HTMLButtonElement>("[data-incoming-drop]")!;
    expect(newDrop.getAttribute("aria-description")).toBe("conversation.incoming.otherReason(new_reason)");
  });
  it("a temporary block (a request in flight) keeps both buttons, greyed with the reason, and a press does nothing", () => {
    fx.items = [letter("p")];
    fx.busy = true;
    render();
    for (const sel of ["[data-incoming-drop]", "[data-incoming-release]"]) {
      const button = actions("p").querySelector<HTMLButtonElement>(sel)!;
      expect(button.getAttribute("data-tip")).toBe("conversation.incoming.busy");
      act(() => button.click());
    }
    expect(host.querySelector("[data-incoming-editing]")).toBeNull();
  });
  it("opens the release form below the letter with its own cancel and confirm", () => {
    fx.items = [letter("p")];
    render();
    act(() => actions("p").querySelector<HTMLButtonElement>("[data-incoming-release]")!.click());
    expect(actions("p").querySelector("button")).toBeNull();
    const form = row("p").querySelector<HTMLElement>("[data-incoming-editing='release']")!;
    expect(form.querySelector("textarea")).not.toBeNull();
    expect(form.querySelector("[data-incoming-confirm='release']")?.textContent).toBe("conversation.incoming.release");
  });
  it("the hold sits in one row with the settings Select and its explanation in ⓘ", () => {
    fx.items = [];
    render();
    const hold = host.querySelector<HTMLElement>("[data-incoming-hold]")!;
    const toggle = hold.querySelector("button")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(hold.querySelector("select")).toBeNull();
    fx.hold = "all";
    render();
    expect(hold.querySelector("[data-hold-scope]")?.textContent).toBe("conversation.incoming.all");
    act(() => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fx.hold = "off";
    render();
    expect(hold.querySelector("select")?.getAttribute("aria-label")).toBe("conversation.incoming.hold");
    expect(hold.querySelector("[data-info-mark]")?.getAttribute("data-tip")).toBe("conversation.incoming.offHint");
    expect(host.textContent).not.toContain("conversation.incoming.offHint");
  });
});

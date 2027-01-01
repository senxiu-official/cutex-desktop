// @vitest-environment jsdom
// 编辑信息 with the badge colour popover open (review of 71b20080a, P2): Escape closes only the popover — the dialog,
// and what was typed in it, stays — and the popover takes focus so Tab walks the colours, not the rest of the dialog.
// The real Popover: the bug lived between its document listener and the dialog's own key handler.
import { act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentInfo, AgentInfoOptions } from "../src/renderer/src/lib/avatar";
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "zh-CN" }) }));
vi.mock("../src/renderer/src/lib/agentLook", () => ({ useAgentLook: () => ({ hostId: "local", style: { kind: "letter" }, isDirector: false, family: "codex" }) }));
vi.mock("../src/renderer/src/lib/avatarStyleAssign", () => ({ shownStyleAvatar: () => null }));
vi.mock("../src/renderer/src/lib/prefs", () => ({ useUiPrefs: () => ({ portraitPacks: [] }) }));
vi.mock("../src/renderer/src/lib/contextMenu", async (importOriginal) => ({ ...(await importOriginal<object>()), closeDialog: () => {} }));
vi.mock("../src/renderer/src/components/Avatar", () => ({ Avatar: () => h("span") }));
vi.mock("../src/renderer/src/components/EmojiGrid", () => ({ EmojiGrid: () => null }));
vi.mock("../src/renderer/src/components/DirectorAvatarGrid", () => ({ DirectorAvatarGrid: () => null }));
vi.mock("../src/renderer/src/components/PortraitPackGrid", () => ({ PortraitPackGrid: () => null }));
vi.mock("../src/renderer/src/components/settings/ProfilePictureCrop", () => ({ ProfilePictureCrop: () => null }));
vi.mock("../src/renderer/src/components/BadgeTintPicker", () => ({ BadgeTintPicker: () => h("div", { "data-tint-picker": "" }, h("button", { type: "button", "data-tint": "a" }), h("button", { type: "button", "data-tint": "b" })) }));
// The name history stays loading: its expander is open (aria-expanded) with nothing to wait for.
vi.mock("../src/renderer/src/lib/agentRename", async () => {
  const shared = await import("../src/shared/agentRename");
  return { formalNameProblem: shared.formalNameProblem, newRenameRequest: () => ({}), sendRename: () => new Promise(() => {}), nameHistory: () => new Promise(() => {}),
    sessionOf: () => null, holderNames: () => [], scopeProjectName: () => "" };
});
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Toggle: ({ checked, onChange, label }: { checked: boolean; onChange(v: boolean): void; label?: string }) => h("button", { type: "button", role: "switch", "aria-checked": checked, "aria-label": label, onClick: () => onChange(!checked) }),
  InfoTip: ({ children }: { children: ReactNode }) => h("span", null, children),
  Segmented: ({ options, onChange }: { options: { value: string; label: string }[]; onChange(v: string): void }) =>
    h("div", null, options.map((o) => h("button", { key: o.value, type: "button", "data-seg": o.value, onClick: () => onChange(o.value) }, o.label))),
}));
import { AgentInfoDialog } from "../src/renderer/src/components/AgentInfoDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const resolved = vi.fn();
beforeEach(() => { resolved.mockClear(); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const INITIAL: AgentInfo = { avatar: null, note: null, badge: null, memoryInjection: true, autoOnlineOnBoot: false };
const escape = (target: Element) => act(() => { target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
const panel = () => document.querySelector("[data-tint-picker]");

it("Escape with the badge colour open closes only the colours; the next Escape cancels the dialog", () => {
  act(() => root.render(h(AgentInfoDialog, { name: "Agent", seed: "agent", color: null, initial: INITIAL, resolve: resolved,
    options: { editName: false, realName: "Agent", combineColor: false, editBadge: true, badgeTintHex: true } as AgentInfoOptions })));
  const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="info.badgeTint"]')!;
  act(() => { trigger.focus(); trigger.click(); });
  expect(panel()).toBeTruthy();
  // Focus moves into the colours, and Tab stays there.
  expect(panel()!.contains(document.activeElement)).toBe(true);
  // From inside the colours, and from the trigger (where focus sat before the fix).
  escape(document.activeElement!);
  expect(panel()).toBeNull();
  expect(resolved).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(trigger);
  act(() => trigger.click());
  escape(trigger);
  expect(panel()).toBeNull();
  expect(resolved).not.toHaveBeenCalled();
  escape(trigger);
  expect(resolved).toHaveBeenCalledWith(null);
});

// Review of 8b0bdc5e1: the name history is an inline expander, not a popover — Escape there still cancels, on either
// layout and with the expander hidden in the narrow 头像 tab.
for (const narrow of [false, true]) it(`Escape with the name history open cancels the dialog (${narrow ? "narrow, from the 头像 tab" : "wide"})`, () => {
  const width = window.innerWidth;
  if (narrow) Object.defineProperty(window, "innerWidth", { configurable: true, value: 560 });
  try {
    act(() => root.render(h(AgentInfoDialog, { name: "Agent", seed: "agent", color: null, initial: INITIAL, resolve: resolved,
      options: { editName: true, realName: "nova", ownName: "nova", rename: { host: "local", sessionId: "cutex.a", revision: 1 }, combineColor: false, editBadge: true, badgeTintHex: true } as AgentInfoOptions })));
    const toggle = host.querySelector<HTMLButtonElement>("[data-testid=agent-own-name] button[aria-controls]")!;
    act(() => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(toggle.getAttribute("aria-controls")!)).toBe(host.querySelector("[data-testid=agent-name-history]"));
    if (narrow) act(() => host.querySelector<HTMLButtonElement>("[data-seg=avatar]")!.click());
    escape(narrow ? host.querySelector("[data-agent-info]")! : toggle);
    expect(resolved).toHaveBeenCalledWith(null);
  } finally { Object.defineProperty(window, "innerWidth", { configurable: true, value: width }); }
});

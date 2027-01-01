// @vitest-environment jsdom
// 编辑信息's layout (owner 2026-12-18, direction A; .claude/previews/agent-edit-panel): two columns in a wide panel —
// names, badge, note and the run switches on the left, the avatar on the right — with 确定 / 取消 in a footer outside
// the scrolling body; under 40rem two tabs, the everyday fields first; errors show in the footer on either tab; the
// r318 badge colour range sits behind one swatch; the badge count sits in the field.
import { act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentInfo, AgentInfoOptions } from "../src/renderer/src/lib/avatar";
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, v?: Record<string, unknown>) => (v ? `${key}:${JSON.stringify(v)}` : key), locale: "zh-CN" }) }));
vi.mock("../src/renderer/src/lib/agentLook", () => ({ useAgentLook: () => ({ hostId: "local", style: { kind: "letter" }, isDirector: false, family: "codex" }) }));
vi.mock("../src/renderer/src/lib/avatarStyleAssign", () => ({ shownStyleAvatar: () => null }));
vi.mock("../src/renderer/src/lib/prefs", () => ({ useUiPrefs: () => ({ portraitPacks: [] }) }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ closeDialog: () => {} }));
vi.mock("../src/renderer/src/components/Avatar", () => ({ Avatar: () => h("span") }));
vi.mock("../src/renderer/src/components/EmojiGrid", () => ({ EmojiGrid: () => null }));
vi.mock("../src/renderer/src/components/DirectorAvatarGrid", () => ({ DirectorAvatarGrid: () => null }));
vi.mock("../src/renderer/src/components/PortraitPackGrid", () => ({ PortraitPackGrid: () => null }));
vi.mock("../src/renderer/src/components/settings/ProfilePictureCrop", () => ({ ProfilePictureCrop: () => null }));
vi.mock("../src/renderer/src/components/BadgeTintPicker", () => ({ BadgeTintPicker: ({ hex }: { hex?: boolean }) => h("div", { "data-tint-picker": hex ? "hex" : "named" }) }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Toggle: ({ checked, onChange, label, size: _s, reason: _r, ...rest }: { checked: boolean; onChange(v: boolean): void; label?: string; size?: string; reason?: string } & Record<string, unknown>) => h("button", { type: "button", role: "switch", "aria-checked": checked, "aria-label": label, ...rest, onClick: () => onChange(!checked) }),
  InfoTip: ({ id, children }: { id: string; children: ReactNode }) => h("span", { id, "data-info-tip": "" }, children),
  Segmented: ({ value, options, onChange }: { value: string; options: { value: string; label: string }[]; onChange(v: string): void }) =>
    h("div", { "data-segmented": "" }, options.map((o) => h("button", { key: o.value, type: "button", "data-seg": o.value, "aria-pressed": o.value === value, onClick: () => onChange(o.value) }, o.label))),
}));
// The popover: its trigger, and its content once the trigger is pressed.
vi.mock("../src/renderer/src/components/Menu", async () => {
  const { useState } = await import("react");
  return {
    Popover: ({ trigger, children, triggerLabel }: { trigger: ReactNode; children: (close: () => void) => ReactNode; triggerLabel?: string }) => {
      const [open, setOpen] = useState(false);
      return h("span", null, h("button", { type: "button", "aria-label": triggerLabel, "data-popover-trigger": "", onClick: () => setOpen(!open) }, trigger), open ? children(() => setOpen(false)) : null);
    },
  };
});
// The 启动锁 switch reads the store and writes at once (test/ownerStartLock*.test.tsx); here only where it sits.
vi.mock("../src/renderer/src/components/OwnerStartLockSwitch", () => ({ OwnerStartLockSwitch: ({ sessionId, name }: { sessionId: string; name: string }) => h("input", { type: "checkbox", "data-testid": "agent-info-start-lock", "data-session": sessionId, "data-name": name }) }));
// The lock write's state (lib/ownerStartLock): what the switch would show under it.
const lockFx = vi.hoisted(() => ({ write: {} as { pending?: boolean; error?: string; unknown?: boolean } }));
vi.mock("../src/renderer/src/lib/ownerStartLock", () => ({ useStartLockWrite: () => lockFx.write }));
import { AgentInfoDialog } from "../src/renderer/src/components/AgentInfoDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const resolved = vi.fn();
const width = window.innerWidth;
beforeEach(() => { lockFx.write = {}; resolved.mockClear(); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); Object.defineProperty(window, "innerWidth", { configurable: true, value: width }); });

const INITIAL: AgentInfo = { avatar: null, note: null, badge: null, memoryInjection: true, autoOnlineOnBoot: false };
const draw = (options: Partial<AgentInfoOptions> = {}, initial: AgentInfo = INITIAL) =>
  act(() => root.render(h(AgentInfoDialog, { name: "Agent", seed: "agent", color: null, initial, options: { editName: true, realName: "Agent", combineColor: false, editBadge: true, ...options } as AgentInfoOptions, resolve: resolved })));
const q = (s: string) => host.querySelector<HTMLElement>(s);
// The sections on screen (a tab not shown stays mounted but hidden).
const sections = () => [...host.querySelectorAll<HTMLElement>("[data-agent-info-section]")].filter((s) => !s.hidden).map((s) => s.getAttribute("data-agent-info-section"));
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === text)!;
const type = (input: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});

describe("编辑信息 layout", () => {
  it("two forms keep every field label and hint inside its own instance", () => {
    act(() => root.render(<>{["eva", "alden"].map(name => (
      <AgentInfoDialog key={name} embedded name={name} seed={name} color={null} initial={INITIAL} resolve={resolved}
        options={{ editName: true, realName: name, combineColor: false, editBadge: true } as AgentInfoOptions} />
    ))}</>));
    const forms = host.querySelectorAll("[data-agent-info-section=basics]");
    expect(forms).toHaveLength(2);
    for (const form of forms) {
      const labels = form.querySelectorAll("label[for]");
      expect(labels).toHaveLength(5);
      for (const label of labels) expect(form.contains((label as HTMLLabelElement).control)).toBe(true);
      for (const field of form.querySelectorAll("[aria-describedby]")) {
        for (const id of field.getAttribute("aria-describedby")!.split(" ")) expect(form.contains(document.getElementById(id))).toBe(true);
      }
    }
  });

  it("wide: both columns, the everyday fields together on the left, 确定 in a footer outside the scrolling body", () => {
    draw();
    expect(q("[data-agent-info]")!.getAttribute("data-layout")).toBe("wide");
    expect(sections()).toEqual(["basics", "avatar"]);
    expect(q("[data-agent-info-tabs]")).toBeNull();
    const basics = q("[data-agent-info-section=basics]")!;
    for (const field of ["alias", "badge", "note", "memory", "auto-online"]) expect(basics.querySelector(`[data-testid=agent-info-${field}]`), field).toBeTruthy();
    const footer = q("[data-agent-info-footer]")!;
    expect(footer.contains(button("dialog.ok"))).toBe(true);
    expect(footer.parentElement).toBe(q("[data-agent-info]"));
    expect(q(".overflow-y-auto")!.contains(footer)).toBe(false);
    // The switches' explanations sit behind ⓘ.
    expect(basics.querySelector("[data-info-tip]")).toBeTruthy();
  });

  it("主人启动锁 sits with the run switches only when the caller passes it (capability, owner, not archived)", () => {
    draw();
    expect(q("[data-testid=agent-info-start-lock]")).toBeNull();
    draw({ startLock: { host: "local", sessionId: "agent", name: "Agent" } });
    const run = q("[data-agent-info-run]")!;
    expect(run.querySelector("[data-testid=agent-info-start-lock]")!.getAttribute("data-session")).toBe("agent");
    // With the lock on offer, 开机自动上线 says the lock wins.
    expect(run.textContent).toContain("agent-config.autoOnline.hintWithLock");
    // Its own block even when the agent has no other run switch.
    draw({ startLock: { host: "local", sessionId: "agent", name: "Agent" } }, { avatar: null, note: null, badge: null });
    expect(q("[data-agent-info-run] [data-testid=agent-info-start-lock]")).toBeTruthy();
  });

  it("narrow: two tabs, the everyday fields first; an error shows in the footer on either tab", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 560 });
    draw();
    expect(q("[data-agent-info]")!.getAttribute("data-layout")).toBe("narrow");
    expect([...host.querySelectorAll("[data-agent-info-tabs] [data-seg]")].map((b) => b.getAttribute("data-seg"))).toEqual(["basics", "avatar"]);
    expect(sections()).toEqual(["basics"]);
    type(q("[data-testid=agent-info-badge]") as HTMLInputElement, "too long");
    act(() => q("[data-agent-info-tabs] [data-seg=avatar]")!.click());
    expect(sections()).toEqual(["avatar"]);
    act(() => button("dialog.ok").click());
    expect(resolved).not.toHaveBeenCalled();
    expect(q("[data-agent-info-footer] [role=alert]")!.textContent).toBe("info.badgeHint");
  });

  it("narrow: a 启动锁 failure stays in sight on the 头像 tab (footer), once — not twice with 基本信息 shown", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 560 });
    lockFx.write = { error: "agent-config.startLock.error.denied" };
    draw({ startLock: { host: "local", sessionId: "agent", name: "Agent" } });
    const footerLock = () => q("[data-agent-info-footer] [data-testid=agent-info-start-lock-footer-error]");
    // 基本信息 shown: the switch's own line carries it.
    expect(footerLock()).toBeNull();
    act(() => q("[data-agent-info-tabs] [data-seg=avatar]")!.click());
    expect(sections()).toEqual(["avatar"]);
    expect(footerLock()!.textContent).toBe(`agent-config.startLock.failedFor:${JSON.stringify({ name: "Agent", reason: "agent-config.startLock.error.denied" })}`);
    expect(footerLock()!.getAttribute("role")).toBe("alert");
    act(() => q("[data-agent-info-tabs] [data-seg=basics]")!.click());
    expect(footerLock()).toBeNull();
  });

  it("narrow: switching tabs keeps what was typed — the basics tab is hidden, never unmounted", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 560 });
    draw();
    const basics = q("[data-agent-info-section=basics]")!;
    type(q("[data-testid=agent-info-alias]") as HTMLInputElement, "Nova");
    act(() => {
      const note = q("[data-testid=agent-info-note]") as HTMLTextAreaElement;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(note, "builds the kit");
      note.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => q("[data-agent-info-tabs] [data-seg=avatar]")!.click());
    expect(basics.isConnected && basics.hidden).toBe(true);
    act(() => q("[data-agent-info-tabs] [data-seg=basics]")!.click());
    expect(q("[data-agent-info-section=basics]")).toBe(basics);
    expect((q("[data-testid=agent-info-alias]") as HTMLInputElement).value).toBe("Nova");
    expect((q("[data-testid=agent-info-note]") as HTMLTextAreaElement).value).toBe("builds the kit");
  });

  it("the r318 badge colour range opens from one swatch; without it the five named tints stay in the row", () => {
    draw({ badgeTintHex: true });
    expect(q("[data-tint-picker]")).toBeNull();
    expect(q("[data-color-popover-swatch]")).toBeTruthy();
    act(() => q("[data-popover-trigger]")!.click());
    expect(q("[data-tint-picker]")!.getAttribute("data-tint-picker")).toBe("hex");
    act(() => root.unmount());
    root = createRoot(host);
    draw({ badgeTintHex: false });
    expect(q("[data-color-popover-swatch]")).toBeNull();
    expect(q("[data-tint-picker]")!.getAttribute("data-tint-picker")).toBe("named");
  });

  it("embedded, busy: 保存 reads 正在保存… and is disabled, and Ctrl+Enter writes nothing (review of 09f54be3f P3-2)", () => {
    act(() => root.render(h(AgentInfoDialog, { name: "Agent", seed: "agent", color: null, initial: INITIAL, embedded: true, busy: true, options: { editName: true, realName: "Agent", combineColor: false, editBadge: true } as AgentInfoOptions, resolve: resolved })));
    const save = q("[data-agent-info-save]") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(save.textContent).toBe("info.saving");
    expect(save.title).toBe("info.saving");
    act(() => q("[data-agent-info]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true })));
    expect(resolved).not.toHaveBeenCalled();
  });

  it("the badge count sits in the field; the rule is behind the label's ⓘ", () => {
    draw();
    type(q("[data-testid=agent-info-badge]") as HTMLInputElement, "ab");
    expect(q("[data-badge-count]")!.textContent).toBe("2/4");
    expect(q("[data-agent-info-badge] [data-info-tip]")!.textContent).toBe("info.badgeHint");
  });
});

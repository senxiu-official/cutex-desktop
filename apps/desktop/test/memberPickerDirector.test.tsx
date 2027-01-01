// @vitest-environment jsdom
// 更换主管 · 从成员里选 (MemberPicker director mode, owner 2026-12-26): the member chosen in its menu is selected, the
// consequences are said above the button (no second confirmation), 新建继任者 switches to the other way, and
// 「先让 X 写交接」 (owner-rotation-existing-v1 hosts only) passes handoff to the page.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { installImeGuards } from "../src/renderer/src/lib/ime";
import type { AgentRow } from "../src/renderer/src/lib/sidebar";

const fx = vi.hoisted(() => ({ model: null as unknown, own: true, renders: 0 }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}(${Object.values(vars).join(",")})` : key) }) }));
vi.mock("../src/renderer/src/lib/sidebarView", () => ({ useSidebarModel: () => { fx.renders++; return fx.model; }, relativeTime: () => "", STATUS_DOT: new Proxy({}, { get: () => "" }) }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({ useTargetHostId: () => fx.own ? "local" : "peer", useTargetIsFocus: () => fx.own, useTargetSidebar: () => null }));
vi.mock("../src/renderer/src/lib/profileSnapshot", () => ({ cachedProfileList: () => null, loadProfileList: () => Promise.resolve(null) }));
vi.mock("../src/renderer/src/store", async () => {
  const { create } = await import("zustand");
  return { useApp: create(() => ({ activity: {}, openPage: vi.fn() })) };
});
import { useApp } from "../src/renderer/src/store";
vi.mock("../src/renderer/src/components/Avatar", () => ({ Avatar: () => null }));
vi.mock("../src/renderer/src/components/EntityIcon", () => ({ EntityMention: ({ children }: { children: unknown }) => children }));
import { MEMBER_WRITE_MS } from "../src/renderer/src/modules/projects/memberAddBatch";
import { DirectorPickerRefusal } from "../src/renderer/src/modules/projects/rotationView";
import { MemberPicker } from "../src/renderer/src/modules/projects/MemberPicker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const row = (id: string, isDirector = false) => ({ id, name: id.toUpperCase(), status: "idle", isDirector, session: { cutexSessionId: id, displayName: id.toUpperCase(), lifecycle: "active", runtime: { status: "online" } } }) as unknown as AgentRow;
const project = { project_id: "p1", director_cutex_session_id: "eva", presentation: { display_name: "Proj" } } as never;
let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  fx.own = true;
  fx.model = { groups: [{ kind: "project", id: "p1", name: "Proj", online: [row("eva", true), row("mika"), row("ann")], offline: [] }] };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });
const mount = (props: Record<string, unknown>) => act(async () => root.render(h(MemberPicker, { mode: "director", project, onClose: vi.fn(), onAddFirst: vi.fn(), onRotate: vi.fn(), onAdd: vi.fn(), onPickDirector: vi.fn(async () => true), ...props } as never)));
const confirmButton = () => host.querySelector<HTMLButtonElement>("[data-member-picker-confirm]")!;
const search = () => host.querySelector<HTMLInputElement>('input[aria-label="projects.picker.search"]')!;
function press(key: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options });
  search().dispatchEvent(event);
  return event.defaultPrevented;
}

it("ignores focus-only activity on a remote host and resumes the subscription on focus", async () => {
  fx.own = false;
  await mount({});
  fx.renders = 0;
  act(() => useApp.setState({ activity: {} }));
  expect(fx.renders).toBe(0);
  fx.own = true;
  await mount({});
  fx.renders = 0;
  act(() => useApp.setState({ activity: {} }));
  expect(fx.renders).toBeGreaterThan(0);
});

it("leaves IME keys to the search field even with a preselected director outside the results", async () => {
  const pick = vi.fn(async () => true);
  const close = vi.fn();
  const dispose = installImeGuards(document);
  try {
    await mount({ initial: "mika", onPickDirector: pick, onClose: close });
    act(() => {
      search().dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search(), "ann");
      search().dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.querySelectorAll("[data-pick-row]")).toHaveLength(1);
    expect(press("ArrowDown")).toBe(false);
    expect(document.activeElement).toBe(search());
    expect(press("Escape")).toBe(false);
    expect(press("Enter")).toBe(false);
    search().dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    expect(press("Enter", { keyCode: 229 })).toBe(false);
    expect(press("Escape", { isComposing: true })).toBe(false);
    expect(pick).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    act(() => host.querySelector<HTMLElement>("[data-pick-row]")!.click());
    await act(async () => { press("Enter"); });
    expect(pick).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "ann" }), false);
    expect(close).toHaveBeenCalledOnce();
  } finally {
    dispose();
  }
});

it("does not add checked members while accepting an IME candidate", async () => {
  fx.model = { groups: [{ kind: "independent", online: [row("ann")], offline: [] }] };
  const add = vi.fn(async () => ({}));
  const close = vi.fn();
  await mount({ mode: "add", onAdd: add, onClose: close });
  act(() => host.querySelector<HTMLElement>("[data-pick-row]")!.click());
  expect(host.querySelector("[data-pick-row]")!.getAttribute("aria-selected")).toBe("true");
  expect(press("Enter", { isComposing: true })).toBe(false);
  expect(add).not.toHaveBeenCalled();
  expect(press("Escape")).toBe(true);
  expect(close).toHaveBeenCalledOnce();
});

it("opens with the member chosen and says what happens, then changes without a second confirmation", async () => {
  const pick = vi.fn(async () => true);
  await mount({ initial: "mika", onPickDirector: pick });
  const effects = host.querySelector("[data-director-change-effects]")!;
  expect(effects.textContent).toContain("projects.changeDirectorEffects(EVA,MIKA)");
  expect(effects.textContent).toContain("projects.changeDirectorStays(EVA)");
  expect(effects.textContent).toContain("projects.changeDirectorNoHandoff(EVA)");
  expect(effects.textContent).toContain("projects.changeDirectorDelegations(EVA)");
  expect(host.querySelector("[data-director-handoff]")).toBeNull();
  expect(confirmButton().textContent).toBe("projects.switchDirectorOk");
  await act(async () => confirmButton().click());
  expect(pick).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "mika" }), false);
});

it("explains the operator restriction and never submits another selection from its disabled row", async () => {
  const pick = vi.fn(async () => true);
  await mount({ initial: "ann", operators: new Set(["mika"]), onPickDirector: pick });
  const blocked = host.querySelector<HTMLElement>('input[aria-label="MIKA"]')!.closest<HTMLElement>("[data-pick-row]")!;
  expect(blocked.getAttribute("aria-disabled")).toBe("true");
  expect(blocked.textContent).toContain("projects.roles.operatorFirst");
  expect(blocked.textContent).not.toContain("projects.picker.currentDirector");
  blocked.focus();
  expect(document.activeElement).toBe(blocked);
  await act(async () => {
    blocked.click();
    blocked.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    for (const key of [" ", "Enter"]) blocked.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
  expect(pick).not.toHaveBeenCalled();
  await act(async () => confirmButton().click());
  expect(pick).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "ann" }), false);
});

it("shows a late refusal inside the open dialog and clears a now-ineligible preselection", async () => {
  const pick = vi.fn(async () => { throw new DirectorPickerRefusal({ kind: "operator", name: "ANN" }); });
  const close = vi.fn();
  const props = { initial: "ann", onPickDirector: pick, onClose: close };
  await mount(props);
  await act(async () => confirmButton().click());
  await mount({ ...props, operators: new Set(["ann"]) });
  expect(host.querySelector('[role="dialog"] [role="alert"]')?.textContent).toBe("projects.operatorSuccessor(ANN)");
  expect(host.querySelector<HTMLInputElement>('input[aria-label="ANN"]')!.checked).toBe(false);
  expect(confirmButton().getAttribute("aria-disabled")).toBe("true");
  expect(close).not.toHaveBeenCalled();
  await mount({ ...props, operators: new Set() });
  expect(host.querySelector<HTMLInputElement>('input[aria-label="ANN"]')!.checked).toBe(false);
  act(() => host.querySelector('input[aria-label="MIKA"]')!.closest<HTMLElement>("[data-pick-row]")!.click());
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(confirmButton().getAttribute("aria-disabled")).toBeNull();
});

it.each([
  ["conflict: project_revision_conflict: revision 7 != 8 secret-detail /home/u/token=abc", "toolError.revision_conflict"],
  ["authority_epoch_conflict: revision 9", "toolError.revision_conflict"],
  ["not_found: active_managed_agent secret-detail", "toolError.not_found"],
  ["Error invoking remote method 'projectRead': Error: permission_denied: token=abc", "actionFailure.permission"],
  ["conflict: primary_director_cannot_be_operator: secret-detail", "projects.roles.operatorFirst"],
  ["weird_director_code: internal path C:/x secret", "unknownCode.with(projects.picker.directorFailed,weird_director_code)"],
  ["Something raw broke", "projects.picker.directorFailed"],
  ["projects.operatorSuccessor(ANN) secret-detail", "projects.picker.directorFailed"],
  ["C:/x/token=abc", "projects.picker.directorFailed"],
  ["prefix_" + "x".repeat(64) + ": secret-detail", "projects.picker.directorFailed"],
])("keeps host prose out of the director refusal for %s", async (message, expected) => {
  const pick = vi.fn(async () => { throw new Error(message); });
  const close = vi.fn();
  await mount({ initial: "ann", onPickDirector: pick, onClose: close });
  await act(async () => confirmButton().click());
  expect(host.querySelector('[role="dialog"] [role="alert"]')?.textContent).toBe(expected);
  expect(host.innerHTML).not.toMatch(/revision [79]|token=abc|secret|C:\/x|\/home\/u|Something raw broke|prefix_xxxx|internal path|Error invoking remote/);
  expect(close).not.toHaveBeenCalled();
  expect(pick).toHaveBeenCalledOnce();
  expect(confirmButton().hasAttribute("aria-disabled")).toBe(false);
  expect(press("Escape", { isComposing: true })).toBe(false);
  expect(close).not.toHaveBeenCalled();
});

it.each([
  ["stale_project_authority", "projects.rotation.refused.stale_project_authority"],
  ["future_rotation_code", "unknownCode.with(projects.picker.directorFailed,future_rotation_code)"],
  ["malformed /private", "projects.picker.directorFailed"],
])("keeps the handoff reason local and only presents safe codes for %s", async (code, expected) => {
  const pick = vi.fn(async () => { throw new DirectorPickerRefusal({ kind: "rotation", code }); });
  await mount({ initial: "ann", handoff: true, onPickDirector: pick });
  act(() => host.querySelector<HTMLButtonElement>("[data-director-handoff]")!.click());
  await act(async () => confirmButton().click());
  expect(pick).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "ann" }), true);
  expect(host.querySelector('[role="dialog"] [role="alert"]')?.textContent).toBe(expected);
  expect(host.innerHTML).not.toContain("/private");
});

it("新建继任者 switches to the other way", async () => {
  const rotate = vi.fn();
  await mount({ onRotate: rotate });
  const segment = [...host.querySelectorAll("button")].find((b) => b.textContent === "projects.changeDirectorNew")!;
  await act(async () => segment.click());
  expect(rotate).toHaveBeenCalledOnce();
});

it("先让 X 写交接 (owner-rotation-existing-v1) asks for the handoff and starts it", async () => {
  const pick = vi.fn(async () => true);
  await mount({ initial: "ann", handoff: true, onPickDirector: pick });
  expect(host.textContent).not.toContain("projects.changeDirectorNoHandoff");
  const toggle = host.querySelector<HTMLButtonElement>("[data-director-handoff]")!;
  await act(async () => toggle.click());
  expect(confirmButton().textContent).toBe("projects.changeDirectorStart");
  await act(async () => confirmButton().click());
  expect(pick).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "ann" }), true);
});

const stopButton = () => host.querySelector<HTMLButtonElement>("[data-member-picker-stop]")!;
const memberResult = (state: string) => host.querySelector(`[data-member-result="${state}"]`)?.textContent;
async function startBatch(onAdd: (id: string) => Promise<unknown>, onCheck = async () => new Set<string>()) {
  fx.model = { groups: [{ kind: "independent", online: [row("ann"), row("mika")], offline: [] }] };
  const close = vi.fn();
  await mount({ mode: "add", onAdd, onCheck, onClose: close });
  const rows = [...host.querySelectorAll<HTMLElement>("[data-pick-row]")];
  act(() => rows.forEach((r) => r.click()));
  act(() => confirmButton().click());
  return { close, rows };
}

it("locks selection, explains all four blocked controls, and retries only the explicit refusal", async () => {
  let finish!: () => void;
  let refuse!: (e: Error) => void;
  const add = vi.fn(async (_id: string) => {})
    .mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }))
    .mockImplementationOnce(() => new Promise<void>((_, reject) => { refuse = reject; }));
  const { close, rows } = await startBatch(add, async () => new Set(add.mock.calls.length < 3 ? ["ann"] : ["ann", "mika"]));
  const progress = "projects.picker.adding(1,2)";
  expect(host.querySelector('[role="status"]')?.textContent).toBe(progress);
  const cancel = [...host.querySelectorAll("button")].find((b) => b.textContent === "projects.picker.cancel")!;
  const dismiss = host.querySelector<HTMLButtonElement>('button[aria-label="projects.picker.close"]')!;
  const create = host.querySelector<HTMLButtonElement>("[data-member-picker-new]")!;
  for (const button of [cancel, dismiss, create, confirmButton()]) {
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("data-tip")).toBe(progress);
    expect(button.getAttribute("aria-description")).toBe(progress);
    act(() => button.click());
  }
  act(() => {
    expect(press("Escape", { isComposing: true })).toBe(false);
    expect(press("Escape")).toBe(true);
    host.querySelector("[data-dialog-scrim]")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    rows[0]!.click();
    rows[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    rows[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  expect(close).not.toHaveBeenCalled();
  expect(add).toHaveBeenCalledOnce();
  expect(rows.map((r) => r.getAttribute("aria-selected"))).toEqual(["true", "true"]);
  await act(async () => finish());
  expect(host.querySelector('[role="status"]')?.textContent).toBe("projects.picker.adding(2,2)");
  await act(async () => refuse(new Error("project_revision_conflict: revision 7 != 8")));
  expect(close).not.toHaveBeenCalled();
  expect(memberResult("added")).toContain("ANN");
  expect(memberResult("failed")).toContain("MIKA,toolError.revision_conflict");
  expect(host.textContent).not.toContain("revision 7");
  expect(cancel.hasAttribute("aria-disabled")).toBe(false);
  expect(create.hasAttribute("aria-disabled")).toBe(false);
  await act(async () => confirmButton().click());
  expect(add.mock.calls.flat()).toEqual(["ann", "mika", "mika"]);
  expect(close).toHaveBeenCalledOnce();
});

it("stops after the in-flight write and keeps only the unsent member selected", async () => {
  let finish!: () => void;
  const add = vi.fn(async (_id: string) => {}).mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  const { close } = await startBatch(add, async () => new Set(["ann"]));
  act(() => stopButton().click());
  expect(stopButton().textContent).toBe("projects.picker.endWait");
  expect(confirmButton().getAttribute("data-tip")).toBe("projects.picker.stopping(1,2)");
  await act(async () => finish());
  expect(memberResult("added")).toContain("ANN");
  expect(memberResult("skipped")).toContain("MIKA");
  expect(add.mock.calls.flat()).toEqual(["ann"]);
  expect(close).not.toHaveBeenCalled();
  await act(async () => confirmButton().click());
  expect(add.mock.calls.flat()).toEqual(["ann", "mika"]);
  expect(close).toHaveBeenCalledOnce();
});

it("can end a stalled wait, never replays it, and ignores a late reply inside the next batch", async () => {
  let late!: () => void;
  let finish!: () => void;
  const add = vi.fn((_id: string) => new Promise<void>((resolve) => { finish = resolve; }))
    .mockImplementationOnce(() => new Promise<void>((resolve) => { late = resolve; }));
  const members = new Set<string>();
  const check = vi.fn(async () => members);
  const { close } = await startBatch(add, check);
  act(() => stopButton().click());
  await act(async () => stopButton().click());
  expect(memberResult("unknown")).toContain("ANN");
  expect(memberResult("skipped")).toContain("MIKA");
  const reads = check.mock.calls.length;
  act(() => confirmButton().click());
  await act(async () => late());
  expect(check).toHaveBeenCalledTimes(reads);
  expect(host.querySelector('[role="status"]')?.textContent).toBe("projects.picker.adding(1,1)");
  members.add("mika");
  await act(async () => finish());
  expect(memberResult("unknown")).toContain("ANN");
  expect(close).not.toHaveBeenCalled();
  const recheck = host.querySelector<HTMLButtonElement>('[role="alert"] button')!;
  await act(async () => recheck.click());
  expect(memberResult("unknown")).toContain("ANN");
  members.add("ann");
  await act(async () => recheck.click());
  expect(memberResult("verified")).toContain("ANN");
  expect(add.mock.calls.flat()).toEqual(["ann", "mika"]);
  expect(press("Escape", { keyCode: 229 })).toBe(false);
  expect(press("Escape")).toBe(true);
  expect(close).toHaveBeenCalledOnce();
});

it("times out a never-returning request, checks once and releases the dialog without advancing", async () => {
  vi.useFakeTimers();
  try {
    const add = vi.fn((_id: string) => new Promise<void>(() => {}));
    const check = vi.fn(async () => new Set<string>());
    const { close } = await startBatch(add, check);
    await act(async () => { await vi.advanceTimersByTimeAsync(MEMBER_WRITE_MS); });
    expect(check).toHaveBeenCalledOnce();
    expect(memberResult("unknown")).toContain("ANN");
    expect(memberResult("skipped")).toContain("MIKA");
    expect(add.mock.calls.flat()).toEqual(["ann"]);
    expect(press("Escape", { isComposing: true })).toBe(false);
    expect(close).not.toHaveBeenCalled();
    expect(press("Escape")).toBe(true);
    expect(close).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it("allows cancellation before adding and after an unclassified error without revealing its text", async () => {
  fx.model = { groups: [{ kind: "independent", online: [row("ann")], offline: [] }] };
  const close = vi.fn();
  const add = vi.fn(async () => { throw new Error("private host details"); });
  await mount({ mode: "add", onAdd: add, onCheck: async () => new Set(), onClose: close });
  expect(press("Escape")).toBe(true);
  expect(close).toHaveBeenCalledOnce();
  expect(add).not.toHaveBeenCalled();
  act(() => host.querySelector<HTMLElement>("[data-pick-row]")!.click());
  await act(async () => confirmButton().click());
  expect(memberResult("unknown")).toContain("projects.picker.unknown");
  expect(host.textContent).not.toContain("private");
  await act(async () => confirmButton().click());
  expect(add).toHaveBeenCalledOnce();
  expect(press("Escape")).toBe(true);
  expect(close).toHaveBeenCalledTimes(2);
});

// @vitest-environment jsdom
// UI audit P1-12 (docs/ui/item-with-actions.md rule 1, button.md): the notice card's actions are the shared small
// buttons under the body at its right edge, and 删除 is the shared click-twice button (ArmedButton), not a private
// two-step row; the card frame still turns red while it is armed.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ notes: {} as Record<string, unknown>, acts: [] as string[], features: new Set<string>() }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: { on: () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({ ...(await importOriginal<object>()), useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("../src/renderer/src/store", async (importOriginal) => {
  const state = { notify: () => {}, sidebar: null, selectedId: null, selectedHost: null, hosts: { active: "local" }, get features() { return fx.features; }, featuresKnown: true, byHost: {} };
  return { ...(await importOriginal<object>()), agentHost: () => "local", selectedSidebar: () => null,
    useApp: Object.assign((select: (s: unknown) => unknown) => select(state), { getState: () => state, setState: () => {}, subscribe: () => () => {} }) };
});
vi.mock("../src/renderer/src/lib/ownerNotifyStore", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useHostOwnerNotes: () => fx.notes,
  ownerNotifyAct: async (_r: unknown, action: string) => { fx.acts.push(action); return { ok: true }; },
}));
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const { OwnerNotifyCard } = await import("../src/renderer/src/components/OwnerNotifyCard");
const { OWNER_NOTIFY_DELETE_FEATURE } = await import("../src/renderer/src/lib/ownerNotify");

const note = { notificationId: "ntf-1", agentId: "cutex.kai", agentName: "Kai", level: "urgent", state: "open", needsReply: true, origin: "agent",
  createdAt: "2026-12-18T03:00:00Z", text: "The release build failed on step 3." };
let div: HTMLDivElement; let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  fx.notes = { "ntf-1": note }; fx.acts = []; fx.features = new Set([OWNER_NOTIFY_DELETE_FEATURE]);
  div = document.body.appendChild(document.createElement("div")); root = createRoot(div);
  act(() => root.render(h(OwnerNotifyCard, { notificationId: "ntf-1", sessionId: "cutex.kai", hostId: "local" })));
});
afterEach(() => { act(() => root.unmount()); div.remove(); });

it("the card's actions are the shared small buttons at the right, the private bordered face is gone", () => {
  const row = div.querySelector("[data-note-actions]")!;
  expect(row.className).toContain("justify-end");
  for (const b of row.querySelectorAll("button")) {
    expect(b.className).toContain("h-6");
    expect(b.className).not.toContain("border-border");
  }
});

it("删除 is the shared click-twice button: the first press arms it (red frame), the second deletes", async () => {
  const del = div.querySelector<HTMLButtonElement>("[data-testid=owner-note-delete]")!;
  expect(del).toBeTruthy();
  await act(async () => del.click());
  expect(fx.acts).toEqual([]);
  expect(div.querySelector("[data-owner-note]")!.className).toMatch(/danger/);
  await act(async () => div.querySelector<HTMLButtonElement>("[data-testid=owner-note-delete]")!.click());
  expect(fx.acts).toEqual(["delete"]);
});

// Review P1-12 r1 P1: holding Enter on 删除 deleted the note — the press armed it and the key's auto-repeat (a native
// button activation per repeat) was the second press. The auto-repeat is now refused while armed (useArmed); a
// separate press still confirms and Esc still disarms. (jsdom has no native Enter activation: what stops it in the app
// is the prevented keydown, which this checks.)
it("P1: a held Enter's auto-repeat never confirms 删除; a separate press does; Esc disarms", async () => {
  const del = () => div.querySelector<HTMLButtonElement>("[data-testid=owner-note-delete]")!;
  const key = (init: KeyboardEventInit) => { const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }); act(() => { del().dispatchEvent(e); }); return e; };
  await act(async () => del().click());
  expect(del().getAttribute("data-armed")).toBe("true");
  for (let i = 0; i < 3; i++) expect(key({ key: "Enter", repeat: true }).defaultPrevented).toBe(true);
  expect(key({ key: " ", repeat: true }).defaultPrevented).toBe(true);
  expect(fx.acts).toEqual([]);
  expect(key({ key: "Enter" }).defaultPrevented).toBe(false);
  key({ key: "Escape" });
  expect(del().getAttribute("data-armed")).toBeNull();
  expect(fx.acts).toEqual([]);
});

// Review P1-12 r1 P3: arming 删除 then pressing 回复 unmounted the button but left the card's red frame.
it("P3: 回复 while 删除 is armed clears the red frame and deletes nothing", async () => {
  const card = () => div.querySelector("[data-owner-note]")!;
  await act(async () => div.querySelector<HTMLButtonElement>("[data-testid=owner-note-delete]")!.click());
  expect(card().className).toContain("border-danger/70");
  await act(async () => div.querySelector<HTMLButtonElement>("[data-note-reply]")!.click());
  expect(card().className).not.toContain("border-danger/70");
  expect(fx.acts).toEqual([]);
});

// Review P1-12 r2 P3 ①: a held Enter outlasting Esc (or the timeout) re-armed 删除 — its repeats are ignored until the
// key is released; ② during the countdown a held Enter in another text field was swallowed too — only the armed
// button's repeats are.
it("r2: a hold past Esc never re-arms; after the key is up, a press works again; other fields keep their repeats", async () => {
  const del = () => div.querySelector<HTMLButtonElement>("[data-testid=owner-note-delete]")!;
  const fire = (el: Element, type: string, init: KeyboardEventInit) => { const e = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }); act(() => { el.dispatchEvent(e); }); return e; };
  const field = document.body.appendChild(document.createElement("textarea"));
  await act(async () => del().click());
  // ② a held Enter in another field while armed: not swallowed.
  expect(fire(field, "keydown", { key: "Enter", repeat: true }).defaultPrevented).toBe(false);
  expect(fire(field, "keydown", { key: " ", repeat: true }).defaultPrevented).toBe(false);
  // ① held on the button, then Esc: the hold's repeats stay ignored on the idle button.
  expect(fire(del(), "keydown", { key: "Enter", repeat: true }).defaultPrevented).toBe(true);
  fire(del(), "keydown", { key: "Escape" });
  expect(del().getAttribute("data-armed")).toBeNull();
  expect(fire(del(), "keydown", { key: "Enter", repeat: true }).defaultPrevented).toBe(true);
  fire(del(), "keyup", { key: "Enter" });
  expect(fire(del(), "keydown", { key: "Enter" }).defaultPrevented).toBe(false);
  expect(fx.acts).toEqual([]);
  field.remove();
});

// Review board-avatars P3: Esc before the hold's first repeat, then the repeats — the same (kept) button armed again.
// A repeat never activates the click-twice button, armed or not; and a keyup of another key (Esc) ends nothing.
it("r3: Esc before the first repeat, then the hold's repeats: never re-armed, nothing deleted", async () => {
  const del = () => div.querySelector<HTMLButtonElement>("[data-testid=owner-note-delete]")!;
  const fire = (el: Element, type: string, init: KeyboardEventInit) => { const e = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }); act(() => { el.dispatchEvent(e); }); return e; };
  const node = del();
  await act(async () => node.click());
  fire(node, "keydown", { key: "Escape" });
  fire(node, "keyup", { key: "Escape" });
  expect(node.getAttribute("data-armed")).toBeNull();
  expect(del()).toBe(node);
  for (let i = 0; i < 3; i++) expect(fire(node, "keydown", { key: "Enter", repeat: true }).defaultPrevented).toBe(true);
  fire(node, "keyup", { key: "Enter" });
  expect(fire(node, "keydown", { key: "Enter" }).defaultPrevented).toBe(false);
  expect(fx.acts).toEqual([]);
});

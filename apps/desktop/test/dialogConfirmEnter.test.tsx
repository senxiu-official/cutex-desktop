// @vitest-environment jsdom
// Review 2026-12-18 P1: Enter on a confirm / notice closed the dialog and the same key press went on to click the
// opener (the shell gave it the focus synchronously; Chromium then sent the keypress / click there). Two guards: the
// dialog's Enter is default-prevented, and a dialog closed while a key is down gives the focus back on its keyup.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Overlays } from "../src/renderer/src/components/Overlays";
import { closeDialog, confirmDialog, noticeDialog } from "../src/renderer/src/lib/contextMenu";
import { trackDialogFocus } from "../src/renderer/src/lib/dialogShell";
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "en" }), translate: (key: string) => key }));
vi.mock("../src/renderer/src/store", () => ({ useApp: (select: (state: unknown) => unknown) => select({ notify: vi.fn() }) }));
vi.mock("../src/renderer/src/components/AgentMentionChip", () => ({ AgentMentionChip: () => null }));
vi.mock("../src/renderer/src/components/AgentInfoDialog", () => ({ AgentInfoDialog: () => null }));
vi.mock("../src/renderer/src/components/StopIdleDialog", () => ({ StopIdleDialog: () => null }));
vi.mock("../src/renderer/src/components/FolderBrowser", () => ({ FolderBrowser: () => null }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let node: HTMLDivElement; let root: Root; let opener: HTMLButtonElement;
beforeEach(() => {
  opener = document.body.appendChild(document.createElement("button"));
  opener.textContent = "open";
  node = document.body.appendChild(document.createElement("div"));
  root = createRoot(node);
  act(() => root.render(h(Overlays)));
});
afterEach(() => { act(() => { closeDialog(); root.unmount(); }); node.remove(); opener.remove(); });

const press = (type: "keydown" | "keyup", target: EventTarget = document.activeElement ?? document) => {
  const event = new KeyboardEvent(type, { bubbles: true, cancelable: true, key: "Enter", code: "Enter" });
  act(() => target.dispatchEvent(event));
  return event;
};

it.each([
  ["confirm", () => confirmDialog("Archive?", true)],
  ["notice", () => noticeDialog("Refused")],
])("Enter on a %s: confirmed with its default prevented, the focus back on the opener only after the key is up", async (_kind, open) => {
  opener.focus();
  const settled = vi.fn();
  act(() => { void open().then(settled); });
  expect(node.querySelector('[role="dialog"]')).not.toBeNull();
  const down = press("keydown");
  await act(async () => { await Promise.resolve(); });
  expect(down.defaultPrevented).toBe(true);
  expect(settled).toHaveBeenCalled();
  expect(node.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).not.toBe(opener);
  press("keyup", document.body);
  expect(document.activeElement).toBe(opener);
});

// Review 2026-12-18 r2 P1: a 1.5 s fallback gave the focus back while Enter was still held, and the key's auto-repeat
// then clicked the opener (twice-confirmed in hidden Electron; a sidebar project collapsed). The reviewer's case:
it("independent review: no focus for a held Enter before keyup", async () => {
  vi.useFakeTimers();
  try {
    opener.focus();
    act(() => { void confirmDialog("Archive?", true); });
    const down = press("keydown");
    expect(down.defaultPrevented).toBe(true);
    expect(node.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => {}); // the shell decides after the commit (a microtask)
    for (let i = 0; i < 20; i++) {
      act(() => { vi.advanceTimersByTime(100); });
      expect(document.activeElement === opener, "still held at " + (i + 1) * 100 + "ms").toBe(false);
      act(() => { document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", repeat: true, bubbles: true, cancelable: true })); });
    }
  } finally {
    press("keyup", document.body);
    vi.useRealTimers();
  }
  expect(document.activeElement).toBe(opener);
});

it("the window losing the focus while the key is held drops the wait: no focus jump on a later keyup", async () => {
  opener.focus();
  act(() => { void noticeDialog("Refused"); });
  press("keydown");
  await act(async () => { await Promise.resolve(); });
  expect(node.querySelector('[role="dialog"]')).toBeNull();
  act(() => { window.dispatchEvent(new Event("blur")); });
  press("keyup", document.body);
  expect(document.activeElement).not.toBe(opener);
});

// Review 2026-12-18 r3 P2: with Ctrl held across two notices, the first close's wait gave the focus back to the first
// opener on key-up; a later independent Enter then clicked it. One wait per document now, the latest close's.
it("independent review: after two dismissals with Ctrl held, never return to the older opener", async () => {
  const other = document.body.appendChild(document.createElement("button"));
  const ctrl = (type: string) => {
    const e = new KeyboardEvent(type, { key: "Control", code: "ControlLeft", ctrlKey: type === "keydown", bubbles: true, cancelable: true });
    act(() => { document.dispatchEvent(e); });
  };
  const round = async (button: HTMLButtonElement) => {
    button.focus();
    await act(async () => { void noticeDialog("Done"); });
    await act(async () => { node.querySelector<HTMLButtonElement>("[data-dialog-ok]")!.click(); });
  };
  try {
    ctrl("keydown");
    await round(opener);
    await round(other);
    ctrl("keyup");
    expect(document.activeElement === other).toBe(true);
  } finally {
    ctrl("keyup");
    other.remove();
  }
});

it("a modifier whose key-up was lost is forgotten at the next event that says it is up; the close then returns at once", async () => {
  act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Control", code: "ControlLeft", ctrlKey: true, bubbles: true })); });
  // (its key-up never reaches the page: an OS shortcut)
  act(() => { document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, ctrlKey: false })); });
  opener.focus();
  await act(async () => { void noticeDialog("Done"); });
  await act(async () => { node.querySelector<HTMLButtonElement>("[data-dialog-ok]")!.click(); });
  expect(document.activeElement).toBe(opener);
});

// Review 2026-12-18 r4 P3 (folded into UI audit P1-8).
describe("r4: what the wait does around mouse presses and focus moves", () => {
  const ctrl = (type: string, flag = type === "keydown") => {
    act(() => { document.dispatchEvent(new KeyboardEvent(type, { key: "Control", code: "ControlLeft", ctrlKey: flag, bubbles: true })); });
  };
  const closeNotice = async (then?: () => void) => {
    await act(async () => { const done = noticeDialog("Done"); if (then) void done.then(then); });
    await act(async () => { node.querySelector<HTMLButtonElement>("[data-dialog-ok]")!.click(); });
  };

  it("P3-1: a press on blank space after a lost key-up settles the wait at once, not at a later key", async () => {
    opener.focus();
    ctrl("keydown");
    await closeNotice();
    expect(document.activeElement).not.toBe(opener);
    const blank = document.body.appendChild(document.createElement("div"));
    try {
      act(() => { blank.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, ctrlKey: false })); });
      act(() => { blank.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, ctrlKey: false })); });
      expect(document.activeElement).toBe(opener);
    } finally { blank.remove(); ctrl("keyup", false); }
  });

  it("P3-2: a focus the caller moves right after the close is not taken back later", async () => {
    const other = document.body.appendChild(document.createElement("button"));
    try {
      opener.focus();
      ctrl("keydown");
      await closeNotice(() => other.focus());
      expect(document.activeElement).toBe(other);
      other.blur();
      ctrl("keyup", false);
      expect(document.activeElement).not.toBe(opener);
    } finally { other.remove(); ctrl("keyup", false); }
  });

  it("P3-3: a close while a key is down keeps none of the closed dialog's nodes", async () => {
    opener.focus();
    ctrl("keydown");
    try {
      await closeNotice();
      expect(trackDialogFocus(document).history.every((el) => el.isConnected)).toBe(true);
    } finally { ctrl("keyup", false); }
  });
});

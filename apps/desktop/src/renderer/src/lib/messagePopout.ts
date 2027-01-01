// 在浮窗中打开 (module message-popout, owner 2026-12-12): one message of a conversation in a small window of its own. The
// window is a desk-like `about:blank` child that main admits only with a one-use popout ticket (main/deskWindows.ts
// kind "popout": not behind 多窗口, its own cap, placed by the module's display setting). This renderer draws the
// message into it with a portal (components/MessagePopouts), from the same store as the conversation: it renders
// exactly as there and follows the message while it is still being written. Links and chips act as in the main window
// and bring the main window forward.
//
// The popouts are not app windows for shortcuts / routing (lib/appWindowSet): nothing opens "in" a popout.
import { create } from "zustand";
import { bridge } from "../bridge";
import type { DeskWindowEvent } from "../../../shared/ipc";
import { prepareDeskDocument } from "./deskWindows";
import { usePopouts, type PopoutRecord, type PopoutTarget } from "./messagePopoutStore";
import { installDeskGuards } from "./deskGuards";
import { installTips } from "./tips";

/** The module that offers it (Settings › 模块). */
export const MESSAGE_POPOUT_MODULE = "message-popout";

export { usePopouts, type PopoutRecord, type PopoutTarget } from "./messagePopoutStore";

// ---- the module's choice: reuse the open popout (default) or open a new one each time ----

const REUSE_KEY = "cutex-desktop.messagePopout.reuse";

export function popoutReuse(): boolean {
  try {
    return localStorage.getItem(REUSE_KEY) !== "0";
  } catch {
    return true;
  }
}

export const usePopoutReuse = create<{ reuse: boolean }>(() => ({ reuse: popoutReuse() }));

export function setPopoutReuse(reuse: boolean): void {
  try {
    if (reuse) localStorage.removeItem(REUSE_KEY);
    else localStorage.setItem(REUSE_KEY, "0");
  } catch {
    // no storage (tests): this session only
  }
  usePopoutReuse.setState({ reuse });
}

// ---- opening ----

/** This app can open popouts here (Electron with a current preload; the mock preview with `?desks`). */
export function popoutsAvailable(): boolean {
  return typeof bridge?.window?.desk?.popoutTicket === "function";
}

const sameTarget = (a: PopoutTarget, b: PopoutTarget) => a.hostId === b.hostId && a.sessionId === b.sessionId && a.itemId === b.itemId;

let listening = false;

/** Main's window events for popouts: one the owner closed goes. (Desk ids are lib/deskStore's.) */
function listen(): void {
  if (listening || !bridge?.on) return;
  listening = true;
  bridge.on("deskWindow", (event: DeskWindowEvent) => {
    if (event.kind === "closed" && event.deskId.startsWith("p")) popoutGone(event.deskId);
  });
  // The main document going away takes its popouts with it (main closes them too): nothing is reopened.
  window.addEventListener("pagehide", () => {
    for (const p of usePopouts.getState().popouts) p.handle.win.close();
  });
}

/**
 * Open `target` in a popout. Reuse on (default): the open popout shows it instead and comes to the front; the same
 * message already open: that one comes to the front. Reuse off: a new window each time. False: main refused (too many
 * popouts), the popup failed or this app has no popout bridge.
 */
export async function openMessagePopout(target: PopoutTarget, reuse = popoutReuse()): Promise<boolean> {
  const desk = bridge?.window?.desk;
  if (!desk?.popoutTicket) return false;
  listen();
  const open = usePopouts.getState().popouts.filter((p) => !p.handle.win.closed);
  const existing = open.find((p) => sameTarget(p.target, target)) ?? (reuse ? open.at(-1) : undefined);
  if (existing) {
    if (!sameTarget(existing.target, target)) {
      usePopouts.setState({ popouts: usePopouts.getState().popouts.map((p) => (p === existing ? { ...p, target, shown: p.shown + 1 } : p)) });
    }
    await desk.focus(existing.deskId).catch(() => false);
    return true;
  }
  const ticket = await desk.popoutTicket().catch(() => null);
  if (!ticket) return false;
  const win = window.open("about:blank", ticket.name);
  if (!win) return false;
  const handle = prepareDeskDocument(ticket.deskId, win, document);
  // The window's document behaves like a desk's (IME, selection, overlay scrollbars) and shows the app's tooltips.
  const offs = [installDeskGuards(win), installTips(win)];
  const stop = () => {
    for (const off of offs) {
      try {
        off();
      } catch {
        // the window is gone already
      }
    }
  };
  usePopouts.setState({ popouts: [...usePopouts.getState().popouts, { deskId: ticket.deskId, handle, target, shown: 0, stop }] });
  return true;
}

/** A popout window went (closed by the owner, or by its own close button): forget it. */
export function popoutGone(deskId: string): void {
  const record = usePopouts.getState().popouts.find((p) => p.deskId === deskId);
  if (!record) return;
  record.stop();
  record.handle.dispose();
  usePopouts.setState({ popouts: usePopouts.getState().popouts.filter((p) => p.deskId !== deskId) });
}

/** After a link / chip in a popout acted (it acts on the main window): the main window comes to the front. */
export function focusMainWindow(): void {
  void bridge?.window?.desk?.focus(null).catch(() => false);
}

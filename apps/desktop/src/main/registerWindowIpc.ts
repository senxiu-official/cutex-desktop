import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from "electron";
import { WINDOW_CHANNEL, type WindowAction, type WindowState } from "../shared/ipc";
import { setAppScheme } from "./appScheme";
import type { DeskShell } from "./deskShell";
import type { DesktopShell } from "./shell";
import { saveWindowBackground } from "./windowState";

export function registerWindowIpc(
  isAppSender: (event: IpcMainInvokeEvent) => boolean,
  desks: DeskShell,
  desktopShell: DesktopShell,
): void {
  ipcMain.handle(WINDOW_CHANNEL, (event, kind: "control" | "chrome" | "background" | "scheme" | "desk" | "state", arg: unknown) => {
    if (!isAppSender(event)) throw new Error("untrusted sender");
    const main = BrowserWindow.fromWebContents(event.sender);
    if (!main) return;
    if (kind === "desk") return deskRequest(event.sender.id, arg);
    // The drawn window buttons' state (maximised / full screen) of this window or one of its desks.
    if (kind === "state") {
      const win = typeof arg === "string" ? desks.resolve(event.sender.id, arg) : main;
      if (!win || win.isDestroyed()) return null;
      return { maximized: win.isMaximized(), fullscreen: win.isFullScreen(), ...(typeof arg === "string" && arg.startsWith("p") ? desks.onTopState(win) : {}) } satisfies WindowState;
    }
    if (kind === "control") {
      // A desk's own controls name it; main acts only on a desk this window opened and that is still open.
      const named = arg !== null && typeof arg === "object" ? (arg as { action?: unknown; deskId?: unknown }) : null;
      const win = named ? desks.resolve(event.sender.id, named.deskId) : main;
      if (!win) throw new Error("unknown desk");
      const action = (named ? named.action : arg) as WindowAction;
      if (action === "minimize") win.minimize();
      else if (action === "toggleMaximize") (win.isMaximized() ? win.unmaximize() : win.maximize());
      else if (action === "close") win.close();
    } else if (kind === "scheme") {
      // The app's light / dark: cutex's own browser pages follow it (main/appScheme, browser/pageScheme).
      setAppScheme(arg);
    } else if (kind === "background") {
      if (typeof arg === "string" && /^#[0-9a-f]{6}$/i.test(arg)) {
        main.setBackgroundColor(arg);
        desks.setBackground(arg);
        saveWindowBackground(arg);
      }
    }
    // "chrome" (the native caption buttons' colours): Windows draws its own buttons now (owner 2026-12-02), nothing to do.
  });

  /** WINDOW_CHANNEL desk ops from the main window's renderer (shared/ipc.ts DeskBridge). */
  function deskRequest(senderId: number, arg: unknown): unknown {
    const request = arg !== null && typeof arg === "object" && !Array.isArray(arg) ? (arg as Record<string, unknown>) : {};
    switch (request.op) {
      case "ticket":
        return desks.ticket(senderId, request.deskId);
      case "popoutTicket":
        return desks.ticket(senderId, undefined, "popout");
      case "focus":
        if (request.deskId === null) {
          desktopShell.show();
          return true;
        }
        return desks.focus(senderId, request.deskId);
      case "close":
        desks.close(senderId, request.deskId);
        return;
      case "setOnTop":
        if (typeof request.on !== "boolean") throw new Error("invalid desk request");
        return desks.setOnTop(senderId, request.deskId, request.on);
      default:
        throw new Error("unknown desk op");
    }
  }
}

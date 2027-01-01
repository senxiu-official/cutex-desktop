// 置顶 for message popouts (owner 2026-12-14: 「给浮窗模块加个置顶图标」). The pin on a popout's own bar keeps that window above
// other windows at the "floating" level (setAlwaysOnTop(…, "floating"), so the same level on macOS and the
// same behaviour over full-screen apps).
//
// Not offered where Electron draws through native Wayland (review 2026-12-14, popoutOnTopSupported): setAlwaysOnTop does
// nothing there, KWin's scripts cannot name one popout reliably, and neither the dialog step-down nor the alert's moveTop
// below would work. The pin is then absent, as on GNOME Wayland. XWayland (--ozone-platform=x11) is X11 and keeps it.
//
// A pinned popout never covers what must stay in front of it:
// - the owner alert (main/ownerAlert.ts, "screen-saver"): on Windows every always-on-top window shares one band and the
//   one raised last is in front, so a popout pinned or focused raises the alert again (moveTop: no focus taken);
// - native dialogs (open / save / message boxes): while one is open the pinned popouts step down (installDialogYield
//   wraps electron's dialog once), and go back on top when the last one closes.
// Stepping down and back up is best effort: a window that fails is skipped, the others and the dialog go on. What is
// reported is what the window took (read back): a pin asked for while a dialog is open waits and is confirmed — or
// refused — when the window goes back up; a pinned window that does not go back up is reported unpinned.
import type { BrowserWindow, Dialog } from "electron";

/**
 * Whether Electron's windows can be kept on top: not on Linux with native Wayland. The --ozone-platform switch Electron
 * runs with decides (x11: XWayland or X11, yes; wayland: no); empty / auto follows the session as Electron does (a Wayland
 * display: Wayland). Anything else, or no display at all, is unsure: no pin. ELECTRON_OZONE_PLATFORM_HINT is gone since
 * Electron 38 and is ignored.
 */
export function popoutOnTopSupported(opts: { platform: NodeJS.Platform; ozonePlatform: string; env: Record<string, string | undefined> }): boolean {
  if (opts.platform !== "linux") return true;
  const ozone = opts.ozonePlatform.trim().toLowerCase();
  if (ozone === "x11") return true;
  if (ozone !== "" && ozone !== "auto") return false;
  if (opts.env.XDG_SESSION_TYPE === "wayland" || opts.env.WAYLAND_DISPLAY) return false;
  return !!opts.env.DISPLAY;
}

export interface PopoutOnTopDeps {
  /** Windows a pinned popout must stay under (the owner alert while it shows). */
  above(): BrowserWindow[];
  /** Whether this platform can keep a window on top (popoutOnTopSupported). */
  supported: boolean;
  /**
   * After the last dialog closed: a window's 置顶 as read back. `requested`: a pin the owner asked for while the dialog
   * was open (now confirmed or refused); otherwise a pinned window that did (not) go back up.
   */
  settled?(win: BrowserWindow, onTop: boolean, requested: boolean): void;
}

/** One window's call; a failure (a window going away mid-call) never stops the rest. */
function quietly(run: () => void): void {
  try {
    run();
  } catch (error) {
    console.warn("[cutex-desktop] popout 置顶 step failed", error);
  }
}

/** setAlwaysOnTop and read it back: whether the window is now as asked (false also when it threw or is gone). */
function apply(win: BrowserWindow, on: boolean): boolean {
  try {
    if (win.isDestroyed()) return false;
    win.setAlwaysOnTop(on, "floating");
    return win.isAlwaysOnTop() === on;
  } catch {
    return false;
  }
}

/** The result of a pin request: taken now, waiting for the open dialogs to close, or not taken. */
export type OnTopResult = "done" | "pending" | "failed";

export class PopoutOnTop {
  /** Confirmed pinned (read back), stepped down while a dialog is open. */
  private readonly pinned = new Set<BrowserWindow>();
  /** Pins asked for while a dialog is open: confirmed when it closes. */
  private readonly pending = new Set<BrowserWindow>();
  /** Windows whose `closed` is watched already (one listener per window, however often it is pinned). */
  private readonly watched = new WeakSet<BrowserWindow>();
  /** Native dialogs open now (nested: a dialog from another window's prompt while one is open). */
  private yielding = 0;

  constructor(private readonly deps: PopoutOnTopDeps) {}

  get supported(): boolean {
    return this.deps.supported;
  }

  /** The owner's 置顶 for a window: confirmed, or asked for while a dialog is open. */
  isOnTop(win: BrowserWindow): boolean {
    return this.pinned.has(win) || this.pending.has(win);
  }

  /** Pin (on) or unpin a popout. A pin while a dialog is open waits for it (settled tells how it ended). */
  set(win: BrowserWindow, on: boolean): OnTopResult {
    if (!this.deps.supported || win.isDestroyed()) return "failed";
    if (!this.watched.has(win)) {
      this.watched.add(win);
      win.once("closed", () => {
        this.pinned.delete(win);
        this.pending.delete(win);
      });
    }
    if (!on) {
      this.pending.delete(win);
      if (!apply(win, false)) return "failed";
      this.pinned.delete(win);
      return "done";
    }
    if (this.pinned.has(win) && this.yielding > 0) return "done";
    if (this.yielding > 0) {
      this.pending.add(win);
      return "pending";
    }
    if (!apply(win, true)) return "failed";
    this.pinned.add(win);
    this.raiseAbove();
    return "done";
  }

  /** A popout took the focus: if it is pinned, what must stay in front of it comes up again. */
  focused(win: BrowserWindow): void {
    if (this.pinned.has(win)) this.raiseAbove();
  }

  /** A native dialog opens: pinned popouts step down until the last one closes. Never throws. */
  enter(): void {
    if (this.yielding++ > 0) return;
    for (const win of this.pinned) quietly(() => !win.isDestroyed() && win.setAlwaysOnTop(false));
  }

  /** A native dialog closed: the last one puts the pinned (and asked-for) popouts back on top, read back. Never throws. */
  leave(): void {
    if (this.yielding === 0 || --this.yielding > 0) return;
    const restore = [...this.pinned].map((win) => [win, false] as const);
    const asked = [...this.pending].map((win) => [win, true] as const);
    this.pending.clear();
    let any = false;
    for (const [win, requested] of [...restore, ...asked]) {
      if (win.isDestroyed()) {
        this.pinned.delete(win);
        continue;
      }
      const ok = apply(win, true);
      if (ok) {
        this.pinned.add(win);
        any = true;
      } else this.pinned.delete(win);
      // A restored window that went back up has nothing new to say.
      if (requested || !ok) quietly(() => this.deps.settled?.(win, ok, requested));
    }
    if (any) this.raiseAbove();
  }

  private raiseAbove(): void {
    let windows: BrowserWindow[] = [];
    quietly(() => (windows = this.deps.above()));
    for (const win of windows) quietly(() => !win.isDestroyed() && win.isVisible() && win.moveTop());
  }
}

type Methods = "showOpenDialog" | "showSaveDialog" | "showMessageBox" | "showOpenDialogSync" | "showSaveDialogSync" | "showMessageBoxSync" | "showErrorBox";
const ASYNC = ["showOpenDialog", "showSaveDialog", "showMessageBox"] as const satisfies readonly Methods[];
const SYNC = ["showOpenDialogSync", "showSaveDialogSync", "showMessageBoxSync", "showErrorBox"] as const satisfies readonly Methods[];

/**
 * Wrap electron's dialog once: every open / save / message box lets pinned popouts step down while it is open. The
 * dialog itself is called exactly once with its own arguments; its result or error reaches the caller unchanged, whatever
 * the stepping does.
 */
export function installDialogYield(dialog: Pick<Dialog, Methods>, onTop: Pick<PopoutOnTop, "enter" | "leave">): void {
  const target = dialog as unknown as Record<Methods, (...args: unknown[]) => unknown>;
  const enter = () => quietly(() => onTop.enter());
  const leave = () => quietly(() => onTop.leave());
  for (const name of ASYNC) {
    if (typeof target[name] !== "function") continue;
    const original = target[name].bind(dialog);
    target[name] = (...args: unknown[]) => {
      enter();
      let result: unknown;
      try {
        result = original(...args);
      } catch (error) {
        leave();
        throw error;
      }
      return Promise.resolve(result).finally(leave);
    };
  }
  for (const name of SYNC) {
    if (typeof target[name] !== "function") continue;
    const original = target[name].bind(dialog);
    target[name] = (...args: unknown[]) => {
      enter();
      try {
        return original(...args);
      } finally {
        leave();
      }
    };
  }
}

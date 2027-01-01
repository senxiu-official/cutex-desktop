// Desk windows, the Electron side (multi-window P1; registry and admission rules in main/deskWindows.ts).
// A desk is an `about:blank` child of the main window that the main renderer draws into: no preload,
// sandboxed, context-isolated, its own window-open / navigation guards; opaque frames only from the one-use
// documents main prepared for this desk (P4; released with it). The in-app browser's <webview> (P5) only when the
// browser's hardening is installed: the desk becomes one of its embedders before anything else is wired. Its window is real: closing it closes it
// (the renderer takes its conversations back, DesktopEvents.deskWindow); hiding the main window to the
// tray hides the desks with it and showing it brings them back (shell.ts).
//
// The desks' drawing runs in the main window's renderer: while the main window is hidden / minimised /
// occluded and a desk is on screen, the main renderer must not be throttled (timers, rAF), so main's
// background throttling is off exactly while a desk is visible.
import { APP_NAME } from "../shared/brand";
import { app, BrowserWindow, nativeTheme, screen, shell, type HandlerDetails, type NativeImage, type WindowOpenHandlerResponse } from "electron";
import { externalUrlAllowed } from "./browser/services";
import { TITLEBAR_HEIGHT, type DeskWindowEvent } from "../shared/ipc";
import { MIN_DESK_SIZE, MIN_POPOUT_SIZE, MIN_WINDOW_SIZE, placePopout, refitBounds, type Rect } from "../shared/windowBounds";
import { pickPopoutDisplay, type PopoutDisplayPref } from "../shared/popoutDisplay";
import { DeskRegistry, deskKindOf, isDeskId, type DeskEntry, type DeskKind, type DeskTicket } from "./deskWindows";
import { forgetDeskBounds, initialDeskBounds, lastPopoutOnTop, lastPopoutState, savePopoutOnTop, settleRestoredBounds, trackWindowState, workAreas } from "./windowState";
import { PopoutOnTop, popoutOnTopSupported } from "./popoutOnTop";

export interface DeskShellDeps {
  mainWindow(): BrowserWindow | null;
  /** The 多窗口 setting (main-owned, desktop-prefs.json): off = no tickets issued or admitted (open desks stay). */
  enabled(): boolean;
  icon(): NativeImage;
  /** The window colour the renderer last reported (theme + palette). */
  background(): string;
  /** Whether an opaque frame document URL is one of the live one-use documents leased to webContents `place`. */
  ownsFrameUrl(url: string, place: number): boolean;
  /** The desk's webContents `place` is gone (closed, destroyed, its document navigating, renderer gone): drop
   *  every frame document leased to it and the page channels bound to them (an open confirm closes as cancel). */
  releaseFrames(place: number): void;
  emit(event: DeskWindowEvent): void;
  /** The native edit menu on text fields / selections (as in the main window). */
  contextMenu(win: BrowserWindow): void;
  /** A desk window exists now (the shell gives it the attention badge). */
  created(win: BrowserWindow): void;
  /**
   * The in-app browser (multi-window P5, main/browser/install.ts): whether its hardening is installed (a desk
   * opened now gets the webview tag only then), and adding a desk as one of its embedders (false: not added).
   */
  browser?: { embeddable(): boolean; add(win: BrowserWindow): boolean };
  /** Where a message popout opens (DesktopPrefs.messagePopoutDisplay, shared/popoutDisplay); absent: follow. */
  popoutDisplay?(): PopoutDisplayPref;
  /** The app window the owner is using (main/appWindows ownerWindow): 跟随当前窗口 opens a popout on its display. */
  ownerWindow?(): BrowserWindow | null;
  /** Windows a pinned popout must stay under (the owner alert, main/ownerAlert.ts). */
  aboveOnTop?(): BrowserWindow[];
  /** Whether popouts can be pinned (main/popoutOnTop popoutOnTopSupported); absent: worked out from this process. */
  onTopSupported?: boolean;
}

/** popoutOnTopSupported for this process: the --ozone-platform Electron runs with, else the session. */
function onTopSupportedHere(): boolean {
  let ozonePlatform = "";
  try {
    ozonePlatform = app.commandLine?.getSwitchValue?.("ozone-platform") ?? "";
  } catch {
    // no command line (tests): the session decides
  }
  return popoutOnTopSupported({ platform: process.platform, ozonePlatform, env: process.env });
}

/** Linux Wayland: the compositor places windows; an app can only ask for a size. */
const wayland = process.platform === "linux" && (process.env.XDG_SESSION_TYPE === "wayland" || !!process.env.WAYLAND_DISPLAY) && process.env.ELECTRON_OZONE_PLATFORM_HINT !== "x11";

export class DeskShell {
  readonly registry: DeskRegistry<BrowserWindow>;
  private background: string | null = null;
  /** The app's zoom (Settings → 外观 → 界面缩放, Ctrl+= / − / 0): every desk shows at the main window's (multi-window P3). */
  private zoom: number | null = null;
  /** Desks closed with the main window / its document (not by the owner): their bounds stay remembered. */
  private readonly keep = new Set<string>();
  /** The bounds each admitted desk starts with (openResponse → adopt). */
  private readonly initial = new Map<string, { bounds: { x: number; y: number; width: number; height: number }; maximized: boolean }>();

  /** Quitting: the desks close with the app and stay remembered (bounds here, the reopen list in the renderer). */
  private quitting = false;

  /** 置顶 of message popouts (main/popoutOnTop.ts); main/index.ts lets native dialogs make them step down. */
  readonly onTop: PopoutOnTop;

  constructor(private readonly deps: DeskShellDeps) {
    this.registry = new DeskRegistry<BrowserWindow>(undefined, undefined, () => deps.enabled());
    // Not with native Wayland: setAlwaysOnTop does nothing there (main/popoutOnTop.ts); the pin is then not shown.
    this.onTop = new PopoutOnTop({
      above: () => deps.aboveOnTop?.() ?? [],
      supported: deps.onTopSupported ?? onTopSupportedHere(),
      settled: (win, onTop, requested) => {
        const deskId = this.idOf(win);
        if (!deskId) return;
        // A pin asked for while a dialog was open, now taken: the owner's choice is remembered then.
        if (requested && onTop) savePopoutOnTop(true);
        this.emitOnTop(deskId, win);
      },
    });
    app.on("before-quit", () => (this.quitting = true));
  }

  /** WINDOW_CHANNEL desk ticket for the main window's renderer (`kind` "popout": a message popout, deskWindows.ts). */
  ticket(senderId: number, requested: unknown, kind: DeskKind = "desk"): DeskTicket | null {
    return this.registry.issue(senderId, requested, kind);
  }

  /**
   * A message popout's first bounds (在浮窗中打开, owner 2026-12-12): centred on the display its setting picks (跟随当前窗口:
   * the display of the window the owner is using), or 上次的位置; each one opened while others are open steps aside.
   */
  private popoutBounds(): Rect {
    const displays = screen.getAllDisplays();
    const primary = screen.getPrimaryDisplay();
    const owner = this.deps.ownerWindow?.() ?? this.deps.mainWindow();
    const ownerId = owner && !owner.isDestroyed() && owner.isVisible() ? screen.getDisplayMatching(owner.getBounds()).id : null;
    const pick = pickPopoutDisplay(this.deps.popoutDisplay?.(), displays, primary.id, ownerId);
    const areaOf = (id: number) => (displays.find((d) => d.id === id) ?? primary).workArea;
    const open = this.registry.list().filter((e) => deskKindOf(e.deskId) === "popout").length;
    return placePopout(pick.id === null ? null : areaOf(pick.id), lastPopoutState(), workAreas(), areaOf(pick.follow), open);
  }

  /**
   * The main window's setWindowOpenHandler: the options for an admitted desk (one-use ticket), else null
   * (the caller denies). The webPreferences are written out, never inherited by accident.
   */
  openResponse(main: BrowserWindow, details: Pick<HandlerDetails, "url" | "frameName">): WindowOpenHandlerResponse | null {
    const deskId = this.registry.admit({ url: details.url, frameName: details.frameName, openerId: main.webContents.id });
    if (!deskId) return null;
    const popout = deskKindOf(deskId) === "popout";
    // A new desk cascades from the newest open desk (else the main window), so two never open on top of each other.
    const anchor = this.windows().filter((w) => deskKindOf(this.idOf(w)) === "desk").at(-1) ?? (main.isDestroyed() ? null : main);
    const initial = popout ? { bounds: this.popoutBounds(), maximized: false } : initialDeskBounds(deskId, anchor ? anchor.getNormalBounds() : null);
    const min = popout ? MIN_POPOUT_SIZE : MIN_DESK_SIZE;
    this.initial.set(deskId, initial);
    const bounds = wayland ? { width: initial.bounds.width, height: initial.bounds.height } : initial.bounds;
    return {
      action: "allow",
      outlivesOpener: false,
      overrideBrowserWindowOptions: {
        ...bounds,
        minWidth: min.width,
        minHeight: min.height,
        show: false,
        // Not a child window: it lives on another display, minimises and stacks on its own.
        parent: undefined,
        backgroundColor: this.background ?? this.deps.background(),
        title: APP_NAME,
        icon: this.deps.icon(),
        autoHideMenuBar: true,
        ...(process.platform === "win32"
          ? { titleBarStyle: "hidden" as const }
          : process.platform === "darwin"
            ? { titleBarStyle: "hiddenInset" as const }
            : { frame: false }),
        webPreferences: {
          // No bridge: the desk's code is the main window's code (its document is drawn from there).
          preload: undefined,
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          nodeIntegrationInSubFrames: false,
          // The in-app browser (P5): only with its hardening installed; adopt adds this desk as an embedder
          // before anything else, and the browser refuses every attach in a window it has not added.
          webviewTag: this.deps.browser?.embeddable() === true,
          // The desk window's own compositor keeps drawing while the main window is hidden.
          backgroundThrottling: false,
          spellcheck: true,
        },
      },
    };
  }

  /** The main window's did-create-window: register an admitted desk and harden it; anything else is destroyed. */
  adopt(main: BrowserWindow, win: BrowserWindow, frameName: string): DeskEntry<BrowserWindow> | null {
    const entry = this.registry.register(frameName, main.webContents.id, win, win.webContents.id);
    if (!entry) {
      win.destroy();
      return null;
    }
    const { deskId } = entry;
    const popout = deskKindOf(deskId) === "popout";
    const contents = win.webContents;
    // First: the browser's per-window hardening (will-attach / did-attach checks, prompt parent, input). Without
    // it every <webview> attach in this desk is refused here too.
    if (this.deps.browser?.add(win) !== true) contents.on("will-attach-webview", (event) => event.preventDefault());
    const initial = this.initial.get(deskId) ?? (popout ? { bounds: this.popoutBounds(), maximized: false } : initialDeskBounds(deskId, null));
    this.initial.delete(deskId);
    // Nothing navigates the desk document away; links open in the system browser, no window opens from here.
    contents.setWindowOpenHandler(({ url }) => {
      if (externalUrlAllowed(url)) void shell.openExternal(url);
      return { action: "deny" };
    });
    contents.on("will-navigate", (event) => event.preventDefault());
    contents.on("will-redirect", (event) => event.preventDefault());
    // Sub-frames: only the one-use opaque documents main prepared for THIS desk (multi-window P4; the main
    // window's and other desks' leases are not valid here, main/deskWindows.ts).
    const place = entry.contentsId;
    contents.on("will-frame-navigate", (event) => {
      if (event.isMainFrame || !this.deps.ownsFrameUrl(event.url, place)) event.preventDefault();
    });
    // Its leases go with its document: never left for a later window (webContents ids are not reused).
    const releaseFrames = () => this.deps.releaseFrames(place);
    contents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
      if (isMainFrame && !isInPlace) releaseFrames();
    });
    contents.on("render-process-gone", releaseFrames);
    contents.on("destroyed", releaseFrames);
    this.deps.contextMenu(win);
    // A popout is not a desk: no attention badge of its own; its bounds are the one 上次的位置 record, not a desk's.
    if (!popout) this.deps.created(win);
    trackWindowState(win, popout ? { kind: "popout" } : { kind: "desk", deskId });
    win.once("ready-to-show", () => {
      // Windows, mixed DPI: a window created at a position on another display can come up with its size
      // scaled by the wrong factor once; setting the bounds again on that display fixes it. Then exactly those bounds
      // (the hidden title bar reads back a little larger at 125 / 150 %, main/windowState settleRestoredBounds).
      if (process.platform === "win32" && !wayland) {
        win.setBounds(initial.bounds);
        settleRestoredBounds(win, initial.bounds);
      }
      if (initial.maximized) win.maximize();
      win.show();
      // The last popout was pinned: this one opens pinned.
      if (popout && lastPopoutOnTop()) this.pin(deskId, win, true);
    });
    const sync = () => this.syncThrottling();
    for (const event of ["show", "hide", "minimize", "restore"] as const) win.on(event as "show", sync);
    win.on("focus", () => {
      this.onTop.focused(win);
      this.deps.emit({ deskId, kind: "focus" });
    });
    win.on("closed", () => {
      this.registry.remove(deskId);
      releaseFrames();
      this.syncThrottling();
      // Closed with the app / the main document: not the owner's close, nothing is handed back or forgotten.
      if (this.keep.delete(deskId) || this.quitting) return;
      if (!popout) forgetDeskBounds(deskId);
      this.deps.emit({ deskId, kind: "closed" });
    });
    // Its drawn buttons (components/WindowControls) show maximised / restored and hide in full screen.
    // What each event says (on Windows isFullScreen() still holds the old value inside enter / leave-full-screen).
    const state = (change: { maximized?: boolean; fullscreen?: boolean }) => !win.isDestroyed() && this.deps.emit({ deskId, kind: "state", maximized: win.isMaximized(), fullscreen: win.isFullScreen(), ...(popout ? this.onTopState(win) : {}), ...change });
    win.on("maximize", () => state({ maximized: true }));
    win.on("unmaximize", () => state({ maximized: false }));
    win.on("enter-full-screen", () => state({ fullscreen: true }));
    win.on("leave-full-screen", () => state({ fullscreen: false }));
    if (this.zoom !== null) contents.setZoomFactor(this.zoom);
    this.syncThrottling();
    return entry;
  }

  /** The id a window was admitted under ("" for none). */
  private idOf(win: BrowserWindow): string {
    return this.registry.list().find((d) => d.window === win)?.deskId ?? "";
  }

  /** The desk windows, open now. */
  windows(): BrowserWindow[] {
    return this.registry.list().map((d) => d.window).filter((w) => !w.isDestroyed());
  }

  /** A desk the main renderer names (window controls, focus): only one it opened and still open. */
  resolve(senderId: number, deskId: unknown): BrowserWindow | null {
    const window = this.registry.resolve(senderId, deskId)?.window;
    return window && !window.isDestroyed() ? window : null;
  }

  /**
   * 置顶 on / off for a message popout the main renderer names (its bar's pin). Remembered for the next popout
   * (main/windowState popoutOnTop) only when the window took it. True also for a pin asked for while a native dialog is
   * open: it is confirmed (or refused, with a state event) when the dialog closes. False: no such popout (desks have no
   * pin), this platform cannot pin (native Wayland), or the window did not take it — its state event then says what it is.
   */
  setOnTop(senderId: number, deskId: unknown, on: boolean): boolean {
    const win = this.resolve(senderId, deskId);
    if (!win || typeof deskId !== "string" || deskKindOf(deskId) !== "popout") return false;
    const result = this.pin(deskId, win, on);
    if (result === "done") savePopoutOnTop(on);
    return result !== "failed";
  }

  /** A popout's 置顶 for its drawn pin: absent where it cannot be pinned (the pin is then not shown). */
  onTopState(win: BrowserWindow): { onTop?: boolean } {
    return this.onTop.supported ? { onTop: this.onTop.isOnTop(win) } : {};
  }

  private pin(deskId: string, win: BrowserWindow, on: boolean): "done" | "pending" | "failed" {
    const result = this.onTop.set(win, on);
    // Waiting for a dialog: the pin shows the owner's choice already; the outcome comes when the dialog closes.
    if (result !== "pending") this.emitOnTop(deskId, win);
    return result;
  }

  /** The popout's state event with its 置顶 now (nothing for a window that went away). */
  private emitOnTop(deskId: string, win: BrowserWindow): void {
    try {
      if (win.isDestroyed()) return;
      this.deps.emit({ deskId, kind: "state", maximized: win.isMaximized(), fullscreen: win.isFullScreen(), ...this.onTopState(win) });
    } catch {
      // the window went away mid-call
    }
  }

  focus(senderId: number, deskId: unknown): boolean {
    const win = this.resolve(senderId, deskId);
    if (!win) return false;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    return true;
  }

  close(senderId: number, deskId: unknown): void {
    if (isDeskId(deskId)) this.resolve(senderId, deskId)?.close();
  }

  /** Hide to tray: every desk goes with the main window. */
  hideAll(): void {
    for (const win of this.windows()) win.hide();
  }

  /** Back from the tray: every desk comes back (behind the main window, which takes the focus). */
  showAll(): void {
    for (const win of this.windows()) {
      if (win.isMinimized()) win.restore();
      win.showInactive();
    }
  }

  /** The main window is going away (closed, reloading, renderer gone): its desks cannot be drawn any more. */
  closeAll(): void {
    for (const desk of this.registry.list()) {
      if (desk.window.isDestroyed()) continue;
      this.keep.add(desk.deskId);
      desk.window.destroy();
    }
  }

  /** The theme's caption colours (Windows overlay) for every desk, now and for the next ones. */

  /** The renderer set the app's zoom (it is the main window's webContents'): the desks follow, now and when they open. */
  setZoom(factor: number): void {
    this.zoom = factor;
    for (const win of this.windows()) win.webContents.setZoomFactor(factor);
  }

  setBackground(color: string): void {
    this.background = color;
    for (const win of this.windows()) win.setBackgroundColor(color);
  }

  /** Displays changed: an app window no longer on any display moves to the primary one. */
  refit(main: BrowserWindow | null): void {
    const areas = workAreas();
    for (const [win, min] of [...(main && !main.isDestroyed() ? [[main, MIN_WINDOW_SIZE] as const] : []), ...this.windows().map((w) => [w, deskKindOf(this.idOf(w)) === "popout" ? MIN_POPOUT_SIZE : MIN_DESK_SIZE] as const)]) {
      if (win.isMinimized() || win.isFullScreen()) continue;
      const moved = refitBounds(win.getNormalBounds(), areas, min);
      if (moved) win.setBounds(moved);
    }
  }

  /** Call once after app ready. */
  watchDisplays(): void {
    const refit = () => this.refit(this.deps.mainWindow());
    screen.on("display-removed", refit);
    screen.on("display-metrics-changed", refit);
  }

  /** The main renderer draws the desks: not throttled while a desk is on screen. */
  private syncThrottling(): void {
    const main = this.deps.mainWindow();
    if (!main || main.isDestroyed()) return;
    const deskShown = this.windows().some((w) => w.isVisible() && !w.isMinimized());
    main.webContents.setBackgroundThrottling(!deskShown);
  }
}

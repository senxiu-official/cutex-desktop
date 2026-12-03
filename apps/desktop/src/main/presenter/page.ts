// 演讲者页 (docs/design/presenter-view.md «The deck's own presenter page»; owner 2026-12-03): the deck names its own presenter
// page (`<link rel="presenter-page">`) or asks for the audience window only (`<meta name="cutex-presenter"
// content="audience-only">`). The deck tab stays in the app window (it becomes the presenter page, or stays as it is) and a
// second page of the deck, in the same identity, is the audience window. R10 (owner 2026-12-03, after the first rehearsal):
// by default the presenter page is a third page in its own window (no Cutex chrome), full screen on the presenter's display;
// `<meta name="cutex-presenter" content="page-in-tab">` keeps it in the deck's tab. This file only places the windows: the
// audience full screen on another display, shown without taking focus; the presenter window full screen on the presenter's
// display with the keyboard; the audience hidden when its display goes away until the owner shows it again. The presenter
// page syncs with the audience through its own service; Cutex adds no bridge.
import { screen, type BrowserWindow, type Display } from "electron";

export interface PageAudience {
  /** The audience window (null once it is gone). */
  window(): BrowserWindow | null;
  /** The app window the deck tab is in (its display is the presenter's). */
  presenter(): BrowserWindow | null;
  /** Gives keyboard focus back to the deck tab's page (clicker keys go to the presenter page). */
  focusPresenterPage(): void;
  /** R10: the presenter page's own window (null: the presenter page is in the tab, or none). */
  presenterWindow?(): BrowserWindow | null;
  /** The audience page or the deck tab is gone. */
  onGone(listener: () => void): () => void;
  /** The display state changed (the tab's bar shows it). */
  changed(state: PageAudienceState): void;
  /** Closes the audience window and gives the tab its deck back. Idempotent. */
  end(): void;
}
export interface PageAudienceState { displayLost: boolean; single: boolean }

/** Single display: the audience window takes this share of the work area's width, at the bottom right (never all of it). */
export const SINGLE_DISPLAY_SHARE = 0.4;
/** Where the audience window goes on the presenter's own display (no other display): a 16:9 box at the bottom right. */
export function singleDisplayBounds(area: Electron.Rectangle): Electron.Rectangle {
  const width = Math.max(320, Math.round(area.width * SINGLE_DISPLAY_SHARE));
  const height = Math.min(area.height, Math.round(width * 9 / 16));
  return { x: area.x + area.width - width, y: area.y + area.height - height, width, height };
}
/** One display, presenter window: the rest of the work area left of the audience box (the two never overlap). */
export function singleDisplayPresenterBounds(area: Electron.Rectangle): Electron.Rectangle {
  const box = singleDisplayBounds(area);
  return { x: area.x, y: area.y, width: Math.max(320, area.width - box.width), height: area.height };
}
/** macOS runs one full-screen transition at a time: the presenter window's starts after the audience's (or this long). */
export const FULL_SCREEN_SETTLE_MS = 1500;

export class PagePresentation {
  private audienceDisplayId: number | null = null;
  private displayLost = false;
  private disposers: (() => void)[] = [];
  private ended = false;
  private refocusTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly audience: PageAudience, private readonly onEnd: () => void) {
    this.disposers.push(audience.onGone(() => this.end()));
    const displays = () => this.displaysChanged();
    screen.on("display-added", displays); screen.on("display-removed", displays); screen.on("display-metrics-changed", displays);
    this.disposers.push(() => { screen.removeListener("display-added", displays); screen.removeListener("display-removed", displays); screen.removeListener("display-metrics-changed", displays); });
    this.audienceDisplayId = this.defaultAudienceDisplay();
    this.place();
  }

  state(): PageAudienceState { return { displayLost: this.displayLost, single: this.audienceDisplayId === null }; }

  /** 「重新显示观众窗口」: after a lost display (or to move it to a display plugged in since), place it again. */
  reshow(): void {
    if (this.ended) return;
    this.displayLost = false;
    this.audienceDisplayId = this.defaultAudienceDisplay();
    this.place();
    this.audience.changed(this.state());
  }

  private presenterDisplay(): Display {
    const win = this.audience.presenter();
    return win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay();
  }
  private defaultAudienceDisplay(): number | null {
    const mine = this.presenterDisplay().id;
    return screen.getAllDisplays().find(d => d.id !== mine)?.id ?? null;
  }
  private ownWindow(): BrowserWindow | null {
    const own = this.audience.presenterWindow?.() ?? null;
    return own && !own.isDestroyed() ? own : null;
  }
  private place(): void {
    const win = this.audience.window();
    if (!win || win.isDestroyed()) return;
    const target = screen.getAllDisplays().find(d => d.id === this.audienceDisplayId);
    const own = this.ownWindow(), area = this.presenterDisplay().workArea;
    if (win.isFullScreen()) win.setFullScreen(false);
    if (!target) {
      // One display: beside the presenter page, not over it (the owner can move or resize it).
      win.setBounds(singleDisplayBounds(area));
      win.showInactive();
      if (own) {
        if (own.isFullScreen()) own.setFullScreen(false);
        own.setBounds(singleDisplayPresenterBounds(area));
        own.show();
      }
    } else {
      // The presenter window comes up first (it has the keyboard from the start), the audience without focus.
      if (own && !own.isFullScreen()) { own.setBounds(area); own.show(); }
      win.setBounds(target.workArea);
      win.showInactive();
      const presenterFull = () => {
        const current = this.ownWindow();
        if (this.ended || !current) return;
        if (!current.isFullScreen()) { current.setBounds(area); current.setFullScreen(true); }
        this.refocus();
      };
      let settled = false;
      const settle = () => { if (settled) return; settled = true; clearTimeout(timer); if (own) presenterFull(); else this.refocus(); };
      const timer = setTimeout(settle, FULL_SCREEN_SETTLE_MS);
      timer.unref?.();
      win.once("enter-full-screen", settle);
      win.setFullScreen(true);
    }
    this.refocus();
    // Some window managers activate a window entering full screen a moment later.
    if (this.refocusTimer) clearTimeout(this.refocusTimer);
    this.refocusTimer = setTimeout(() => { this.refocusTimer = undefined; this.refocus(); }, 600);
    this.refocusTimer.unref?.();
  }
  /** Keyboard focus stays with the presenter page (its own window, or the app window), never the projector. */
  private refocus(): void {
    if (this.ended) return;
    const own = this.ownWindow();
    if (own) { own.focus(); own.webContents.focus(); return; }
    const win = this.audience.presenter();
    if (!win || win.isDestroyed()) return;
    win.focus();
    this.audience.focusPresenterPage();
  }
  private displaysChanged(): void {
    if (this.ended) return;
    if (this.audienceDisplayId !== null && !screen.getAllDisplays().some(d => d.id === this.audienceDisplayId)) {
      // The projector went away: hide the audience, keep the presenter page, wait for the owner to show it again.
      this.displayLost = true;
      this.audienceDisplayId = null;
      const win = this.audience.window();
      if (win && !win.isDestroyed()) { if (win.isFullScreen()) win.setFullScreen(false); win.hide(); }
    }
    this.audience.changed(this.state());
  }

  end(): void {
    if (this.ended) return;
    this.ended = true;
    if (this.refocusTimer) clearTimeout(this.refocusTimer);
    for (const dispose of this.disposers.splice(0)) { try { dispose(); } catch { /* Best effort. */ } }
    this.audience.end();
    this.onEnd();
  }
}

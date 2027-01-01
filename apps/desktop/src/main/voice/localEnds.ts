// A voice call ends with reasons on this computer (audit P2-4, owner's call via the Director 2026-12-23): the window
// goes to the tray, or the screen locks. Minimizing to the taskbar keeps the call. The recovery page ends it too
// (index.ts render-process-gone). Separate from index.ts so the wiring has a test (test/voiceLocalEnds.test.ts).

export type VoiceLocalEnd = "window_hidden" | "screen_locked" | "app_recovery";

export function wireVoiceLocalEnds(
  end: (code: VoiceLocalEnd) => void,
  deps: {
    /** main/shell.ts DesktopShell: called when it hides the window to the tray (not on minimize). */
    shell: { onHideToTray: (() => void) | null };
    /** Electron's powerMonitor. */
    power: { on(event: "lock-screen", listener: () => void): unknown };
  },
): void {
  deps.shell.onHideToTray = () => end("window_hidden");
  deps.power.on("lock-screen", () => end("screen_locked"));
}

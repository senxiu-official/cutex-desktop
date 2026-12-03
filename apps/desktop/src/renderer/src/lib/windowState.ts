// The window's maximised / full-screen state for the buttons the app draws (components/WindowControls; owner
// 2026-12-02: Windows draws its own like Linux). Main sends it when it changes (`windowState` for the main window, a
// desk's in `deskWindow` kind "state"); the first value is asked once. Absent bridge (the preview): restored, windowed.
import { useEffect } from "react";
import { create } from "zustand";
import { bridge } from "../bridge";
import type { WindowState } from "../../../shared/ipc";

const RESTORED: WindowState = { maximized: false, fullscreen: false };
const KEY_MAIN = "";

const useWindowStates = create<Record<string, WindowState>>(() => ({}));
const asked = new Set<string>();
let listening = false;

function listen(): void {
  if (listening || !bridge?.on) return;
  listening = true;
  bridge.on("windowState", (s) => useWindowStates.setState({ [KEY_MAIN]: { maximized: !!s.maximized, fullscreen: !!s.fullscreen } }));
  bridge.on("deskWindow", (e) => {
    if (e.kind === "state") useWindowStates.setState({ [e.deskId]: { maximized: !!e.maximized, fullscreen: !!e.fullscreen } });
  });
}

function ask(key: string): void {
  if (asked.has(key) || !bridge?.window?.state) return;
  asked.add(key);
  void bridge.window
    .state(key || undefined)
    .then((s) => {
      // An event may have come first: it is newer.
      if (s && !(key in useWindowStates.getState())) useWindowStates.setState({ [key]: s });
    })
    .catch(() => {});
}

/** This window's (`deskId`: a desk's) state, kept current. */
export function useWindowState(deskId?: string): WindowState {
  const key = deskId ?? KEY_MAIN;
  useEffect(() => {
    listen();
    ask(key);
  }, [key]);
  return useWindowStates((s) => s[key] ?? RESTORED);
}

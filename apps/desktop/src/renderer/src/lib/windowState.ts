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
    if (e.kind === "state") useWindowStates.setState({ [e.deskId]: { maximized: !!e.maximized, fullscreen: !!e.fullscreen, ...(e.onTop !== undefined ? { onTop: e.onTop } : {}) } });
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

/**
 * 置顶 a message popout (its bar's pin, main/popoutOnTop.ts): shown at once, main's `state` event confirms it; a
 * refusal (no such popout, older main) puts it back. False: this app cannot pin popouts.
 */
export async function setPopoutOnTop(deskId: string, on: boolean): Promise<boolean> {
  const setOnTop = bridge?.window?.desk?.setOnTop;
  if (!setOnTop) return false;
  const before = useWindowStates.getState()[deskId] ?? RESTORED;
  useWindowStates.setState({ [deskId]: { ...before, onTop: on } });
  const ok = await setOnTop(deskId, on).catch(() => false);
  if (!ok) useWindowStates.setState({ [deskId]: { ...(useWindowStates.getState()[deskId] ?? RESTORED), onTop: before.onTop ?? false } });
  return ok;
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

// 「Profile」 → 「账号」 (owner 2026-12-15): Settings → 账号 says so once after the upgrade, until it is closed. A fresh
// install never knew the old word: it is marked done on its first run (no other desktop setting stored yet).
import { useSyncExternalStore } from "react";

export const ACCOUNT_RENAME_KEY = "cutex-desktop.accountRenameNotice";
const PREFIX = "cutex-desktop.";

function initial(): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    const stored = localStorage.getItem(ACCOUNT_RENAME_KEY);
    if (stored !== null) return stored === "show";
    let upgraded = false;
    for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i)?.startsWith(PREFIX)) { upgraded = true; break; }
    localStorage.setItem(ACCOUNT_RENAME_KEY, upgraded ? "show" : "done");
    return upgraded;
  } catch {
    return false;
  }
}

let shown: boolean | null = null;
const listeners = new Set<() => void>();
const current = () => (shown ??= initial());

/** Read once when the app starts, so a fresh install's own first settings never make it an upgrade. */
export function primeAccountRenameNotice(): void { current(); }

export function dismissAccountRenameNotice(): void {
  shown = false;
  try { localStorage.setItem(ACCOUNT_RENAME_KEY, "done"); } catch { /* the note stays closed for this run */ }
  for (const l of listeners) l();
}

export function useAccountRenameNotice(): boolean {
  return useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), current, () => false);
}

/** Tests: forget the read state. */
export function resetAccountRenameNoticeForTest(): void { shown = null; }

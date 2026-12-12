// 卸载 cutex… dialog state (components/UninstallDialog): opened from 设置 → 关于 or at start with `?uninstall=1`
// (Windows 「设置 → 应用 → 卸载」 starts the app that way, docs/deploy/UNINSTALL.md).
import { create } from "zustand";

export const useUninstallDialog = create<{ open: boolean }>(() => ({ open: false }));

export function openUninstallDialog(): void {
  useUninstallDialog.setState({ open: true });
}

export function closeUninstallDialog(): void {
  useUninstallDialog.setState({ open: false });
}

/** The start URL asks for the dialog (`?uninstall=1`). */
export function uninstallRequested(search: string): boolean {
  return new URLSearchParams(search).get("uninstall") === "1";
}

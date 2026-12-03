// 用量 for one project or one agent (owner 2026-12-03): the project page's and the conversation header's 花费 open
// Settings → 用量 on that host with the ledger narrowed to it (modules/usage UsagePage `Ledger`, a removable chip).
// cutex has no such filter: the page asks for the extra grouping and keeps the matching rows. Ends when the owner
// removes the chip or leaves the 用量 page.
import { create } from "zustand";
import { useApp } from "../store";
import { setSettingsHost } from "./settingsHost";
import { useSettingsShelf } from "./settingsShelf";

export interface UsageScope {
  kind: "project" | "agent";
  hostId: string;
  id: string;
  /** Shown on the chip; a project's name also matches ledgers that key projects by name. */
  name: string;
}

export const useUsageScope = create<{ scope: UsageScope | null }>(() => ({ scope: null }));

export function clearUsageScope(): void {
  if (useUsageScope.getState().scope) useUsageScope.setState({ scope: null });
}

export function openUsageFor(scope: UsageScope): void {
  useUsageScope.setState({ scope });
  setSettingsHost(scope.hostId);
  useApp.getState().openSettings("usage");
}

// Leaving 用量 (another page, Settings closed) drops the filter.
useSettingsShelf.subscribe((s) => {
  if (!s.open || s.params.tab !== "usage") clearUsageScope();
});

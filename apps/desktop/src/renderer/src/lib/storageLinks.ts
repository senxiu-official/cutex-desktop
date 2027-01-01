// 存储 cards other pages link to (owner 2026-12-16: 归档 should lead to its storage settings — one place for each
// setting, a link from the other page rather than a second control). Opening goes through openSettings on the same
// settings host, then the usual reveal (lib/settingsSearchView: scroll to the card and flash it); the Settings Shelf's
// 返回 brings the owner back to the page they came from.
import { useApp } from "../store";
import { requestSettingsReveal } from "./settingsSearchView";
import { setSettingsHost } from "./settingsHost";

export const STORAGE_ANCHOR = {
  /** 归档到其他磁盘 (modules/storage/ColdArchiveSection). */
  coldArchive: "storage-cold-archive",
  /** 清理 (modules/storage/CleanupSection); a reveal from 归档 picks 已归档副本的可再生文件. */
  cleanup: "storage-cleanup",
  /** 已归档项目的工作区 (modules/storage/ArchivedWorkspacesSection). */
  archivedWorkspaces: "storage-archived-workspaces",
  /** 成果库 limits (modules/storage/ArtifactStoreSection): a full store's refusal and cutex's notice lead here. */
  artifacts: "storage-artifacts",
} as const;

export type StorageAnchor = (typeof STORAGE_ANCHOR)[keyof typeof STORAGE_ANCHOR];

/** `hostId`: the host the card is about (a refusal or notice of another host than the Settings one). */
export function openStorageAt(anchor: StorageAnchor, hostId?: string): void {
  if (hostId) setSettingsHost(hostId);
  useApp.getState().openSettings("storage");
  requestSettingsReveal(anchor);
}

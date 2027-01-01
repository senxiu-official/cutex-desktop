import { ICONS } from "@cutex-desktop/ui-icons";
import { lazyPage } from "../../lib/lazyPage";
import { ARCHIVED_WORKSPACE_FEATURE } from "../../../../shared/archivedWorkspaces";
import { ARTIFACTS_FEATURE } from "../../../../shared/artifactStore";
import { directoryRowAnchor } from "../../../../shared/directoryRootBlock";
import { STORAGE_FEATURE } from "../../../../shared/storage";
import { STORAGE_CLEANUP_FEATURE } from "../../../../shared/storageCleanup";
import { STORAGE_DEFAULT_DIRECTORIES_FEATURE } from "../../../../shared/storageLocations";
import { STORAGE_ANCHOR } from "../../lib/storageLinks";
import { defineModule } from "../slots";
const StoragePage = lazyPage(() => import("./StoragePage").then((m) => m.StoragePage));
const CleanupItemsSubPage = lazyPage(() => import("./CleanupSection").then((m) => m.CleanupItemsSubPage));
const CleanupRunsSubPage = lazyPage(() => import("./CleanupSection").then((m) => m.CleanupRunsSubPage));
const ArchivedWorkspacesSubPage = lazyPage(() => import("./ArchivedWorkspacesSection").then((m) => m.ArchivedWorkspacesSubPage));
export default defineModule({
  id: "storage",
  // Locked on (module-dependencies-20261126, owner 2026-11-26): turning it off removed the way to handle work that goes on.
  required: true,
  titleKey: "storage.title",
  descriptionKey: "storage.description",
  contributes: {
    // Local page data and downloaded copies remain available on hosts without storage inventory.
    "settings.page": [{ id: "storage.page", page: "storage", group: "data", order: 300, icon: ICONS.storage, titleKey: "storage.title", source: null, hostPart: true, hintKey: "settings.pageHint.storage", keywords: ["storage.refresh", "storage.inventory"], Page: StoragePage,
      // 长列表 batch 1: the candidates to tick, every cleanup record, every archived project's workspace.
      subPages: {
        cleanup: { titleKey: "storage.cleanup.items", Page: CleanupItemsSubPage, anchors: ["storage-cleanup-items"] },
        runs: { titleKey: "storage.cleanup.allRuns", Page: CleanupRunsSubPage, anchors: ["storage-cleanup-runs-all"] },
        archived: { titleKey: "archivedWs.title", Page: ArchivedWorkspacesSubPage, anchors: ["storage-archived-all"] },
      },
      sections: [
        // The host's cards on the page itself (its host part): cleaning up, and where things are kept.
        { anchor: STORAGE_ANCHOR.cleanup, titleKey: "storage.cleanup.title", keywords: ["storage.cleanup.hint"], part: "host", requires: { capabilities: [STORAGE_FEATURE, STORAGE_CLEANUP_FEATURE] } },
        { anchor: STORAGE_ANCHOR.archivedWorkspaces, titleKey: "archivedWs.title", keywords: ["archivedWs.info"], part: "host", requires: { capabilities: [STORAGE_FEATURE, ARCHIVED_WORKSPACE_FEATURE] } },
        { anchor: directoryRowAnchor(null), titleKey: "storage.dirs.title", keywords: ["storage.dirs.hint"], part: "host", requires: { capabilities: [STORAGE_FEATURE, STORAGE_DEFAULT_DIRECTORIES_FEATURE] } },
        // Drawn while the host reports its archive, which came with the default directories (cutex r329).
        { anchor: STORAGE_ANCHOR.coldArchive, titleKey: "storage.archive.title", keywords: ["storage.archive.hint"], part: "host", requires: { capabilities: [STORAGE_FEATURE, STORAGE_DEFAULT_DIRECTORIES_FEATURE] } },
        { anchor: STORAGE_ANCHOR.artifacts, titleKey: "storage.artifacts.title", part: "host", requires: { capabilities: [STORAGE_FEATURE, ARTIFACTS_FEATURE] } },
        { anchor: "storage-cleanup-runs-all", titleKey: "storage.cleanup.allRuns", keywords: ["storage.cleanup.history"] },
        { anchor: "storage-archived-all", titleKey: "archivedWs.allTitle", keywords: ["archivedWs.title", "archivedWs.info"] },
      ] }],
  },
});

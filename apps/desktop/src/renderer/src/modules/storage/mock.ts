import type { StorageCleanupApi, StorageCleanupPreview, StorageCleanupRun } from "../../../../shared/storageCleanup";
import { STORAGE_CATEGORIES_FEATURE, STORAGE_CLEANUP_FEATURE } from "../../../../shared/storageCleanup";
import type { StorageApi, StorageItem, StorageOverview, StorageStore } from "../../../../shared/storage";
import { STORAGE_FEATURE, STORAGE_WALK_CHANGED } from "../../../../shared/storage";
import type { MockLongLists, ModuleMock } from "../../dev/mockTypes";
import { STORAGE_DIRECTORY_ROOT_RECOVERY_FEATURE, STORAGE_TEMP_ROOT_RECOVERY_FEATURE, STORAGE_WORKSPACE_MIGRATIONS_FEATURE, type TempRootSession, type WorkspaceMigrationItem, type WorkspaceMigrationJob, STORAGE_DEFAULT_DIRECTORIES_FEATURE, type ArchiveJob, type ArchiveJobRow, type ArchiveLocation, type ArchivePreview, type ArchivePreviewItem, type ColdArchiveStatus, type DefaultDirectories, type DefaultDirectoryEntry, type DefaultDirectoryKind, type StorageLocationResult, type StorageLocationsApi } from "../../../../shared/storageLocations";
import { ARCHIVED_WORKSPACE_FEATURE, type ArchivedWorkspaceRepository, type ArchivedWorkspaceRow, type ArchivedWorkspaceScan, type ArchivedWorkspaceSnapshot, type ArchivedWorkspaceSummary, type ArchivedWorkspacesApi } from "../../../../shared/archivedWorkspaces";

export function mockStorageView(host = "preview-host"): StorageOverview {
  const measuredAt = new Date(Date.now() - 90 * 60_000).toISOString();
  const definitions = [
    ["light-homes", "history", "runtime/light", 9.4, "none"],
    ["codex-sessions", "history", "codex-home/sessions", 6.4, "native"],
    ["history-media", "media", "runtime/management-v2/history-media", 0.7, "size"],
    ["attachments", "media", "runtime/attachments", 0.15, "forever"],
    ["workflow-runs", "activity", "runtime/workflows/runs.sqlite3", 0.03, "forever"],
    ["diagnostics", "logs", "runtime/diagnostics", 0.57, "none"],
    ["codex-home-backups", "backups", "codex-home/db-backups", 3.4, "none"],
    ["user-input", "management", "runtime/management-v2/user-input-state.json", 0.001, "internal"],
    // cutex storage/stock-tmp-reclaim: Native shell temp dirs (`?nostocktmp`: an older host without it).
    ...(typeof location !== "undefined" && new URLSearchParams(location.search).has("nostocktmp") ? [] : [["stock-tmp", "logs", "runtime/stock-tmp", 1.4, "none"] as const]),
  ] as const;
  const stores: StorageStore[] = definitions.map(([id, group, path, gib, rule]) => ({
    id, group, labelKey: `storage.store.${id}`, label: id, path, kind: id === "user-input" ? "json" : "directory", bytes: Math.round(gib * 1024 ** 3), files: id === "light-homes" ? 208625 : id === "stock-tmp" ? 48210 : 100,
    links: id === "light-homes" ? 160 : 0, unreadable: id === "diagnostics" ? 2 : 0, oldestAt: "2026-06-02T08:14:00Z", newestAt: measuredAt,
    measure: id === "user-input" ? "stat" : "walk", measuredAt, datesFrom: "mtime", items: { count: id === "light-homes" ? 61 : null, unit: "item" },
    retention: { rule, days: id === "user-input" ? 30 : null, keepReferenced: id === "attachments", configurable: false, setting: null, ...(id === "history-media" ? { maxBytes: 2 * 1024 ** 3 } : {}) },
    actions: [], drillDown: id !== "user-input",
  }));
  const groups = [...new Set(stores.map((s) => s.group))].map((id) => ({ id, labelKey: `storage.group.${id}`, label: id, bytes: stores.filter((s) => s.group === id).reduce((sum, s) => sum + s.bytes, 0) }));
  return { host, home: "/preview/cutex", generatedAt: new Date().toISOString(), volume: { totalBytes: 1024 ** 4, freeBytes: 170 * 1024 ** 3 }, totals: { bytes: stores.reduce((n, s) => n + s.bytes, 0), files: stores.reduce((n, s) => n + s.files, 0) }, walk: { state: "idle", startedAt: measuredAt, finishedAt: measuredAt, durationMs: 15193, progress: null, stale: false, error: null }, groups, stores, ...(mockColdArchiveStatus() ? { archive: mockColdArchiveStatus() } : {}) };
}
/** An archived agent's local copy (light-homes item naming it, like cutex): a size from its id, so figures are stable. */
function archivedHome(id: string, name: string, state: "retired" | "active" = "retired"): StorageItem {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { id: `light-homes-${id}`, path: `runtime/light/agents/${id}`, name, cutexSessionId: id, state, bytes: (3 + (h % 900)) * 1024 ** 2 + (h % 1000) * 1024, files: 40 + (h % 4000), links: 0, unreadable: 0, oldestAt: "2026-06-02T08:14:00Z", newestAt: "2026-11-01T08:00:00Z", rolloutBytes: (1 + (h % 60)) * 1024 ** 2 };
}
export function mockStorageApi(legacy: boolean, emit: (method: string, params: Record<string, unknown>) => void, host?: string, archived: () => { id: string; name: string; state?: "retired" | "active" }[] = () => []): StorageApi {
  const view = mockStorageView(host);
  return {
    async storage() { return legacy ? null : structuredClone(view); },
    async storageRefresh() {
      if (legacy) throw new Error("Storage is unavailable");
      if (view.walk.state === "idle") {
        view.walk.state = "running"; view.walk.startedAt = new Date().toISOString(); view.walk.progress = { entries: 2000 };
        emit(STORAGE_WALK_CHANGED, { state: "running", finishedAt: null });
        setTimeout(() => {
          const at = new Date().toISOString();
          view.walk.state = "idle"; view.walk.finishedAt = at; view.walk.progress = null; view.walk.stale = false;
          view.stores.forEach((s) => { s.measuredAt = at; });
          emit(STORAGE_WALK_CHANGED, { state: "idle", finishedAt: at });
        }, 700);
      }
      return { state: "running", startedAt: view.walk.startedAt! };
    },
    async storageItems(storeId, query = {}) {
      if (legacy || !view.stores.some((s) => s.id === storeId)) throw new Error("Unknown storage store");
      const all: StorageItem[] = Array.from({ length: storeId === "light-homes" ? 61 : 5 }, (_, index) => ({
        id: `${storeId}-${index}`, path: `${view.stores.find((s) => s.id === storeId)!.path}/${index + 1}`, name: storeId === "light-homes" ? `Agent ${index + 1}` : undefined,
        state: storeId === "light-homes" ? index % 3 === 0 ? "retired" : "active" : undefined,
        bytes: Math.round((61 - index) * 1024 ** 2), files: 200, links: 0, unreadable: 0, oldestAt: "2026-06-02T08:14:00Z", newestAt: view.walk.finishedAt, rolloutBytes: storeId === "light-homes" ? 4 * 1024 ** 2 : 0,
      }));
      // The host's agents have their copies here too (设置 → 归档's figures, archived and active); largest first like cutex.
      if (storeId === "light-homes") all.push(...archived().map((a) => archivedHome(a.id, a.name, a.state)));
      all.sort((a, b) => b.bytes - a.bytes);
      const from = Number(query.cursor ?? 0), limit = query.limit ?? 50;
      return { store: storeId, items: all.slice(from, from + limit), nextCursor: from + limit < all.length ? String(from + limit) : null };
    },
  };
}
export const mock: ModuleMock = {
  features: { new: [STORAGE_FEATURE, ...(typeof location === "undefined" || !new URLSearchParams(location.search).has("nocleanup") ? [STORAGE_CLEANUP_FEATURE, ...(typeof location !== "undefined" && !new URLSearchParams(location.search).has("nocategories") ? [STORAGE_CATEGORIES_FEATURE] : [])] : []), ...(typeof location === "undefined" || !new URLSearchParams(location.search).has("noarchivedws") ? [ARCHIVED_WORKSPACE_FEATURE] : []), ...(typeof location === "undefined" || !new URLSearchParams(location.search).has("nodefaultdirs") ? [STORAGE_DEFAULT_DIRECTORIES_FEATURE] : []), ...(typeof location === "undefined" || !new URLSearchParams(location.search).has("nomigrations") ? [STORAGE_WORKSPACE_MIGRATIONS_FEATURE] : []), ...(typeof location === "undefined" || !new URLSearchParams(location.search).has("norecovery") ? [STORAGE_TEMP_ROOT_RECOVERY_FEATURE, STORAGE_DIRECTORY_ROOT_RECOVERY_FEATURE] : [])] },
  api: (core) => ({ ...mockStorageApi(core.legacy, (method, params) => core.emitHost(method, params), undefined, () => { const r = core.projectRecords(); return [...r.retired.map((s) => ({ id: s.cutexSessionId, name: s.displayName })), ...r.active.map((s) => ({ id: s.cutexSessionId, name: s.displayName, state: "active" as const }))]; }), ...mockCleanupApi(core.legacy, (method, params) => core.emitHost(method, params), core.longLists), ...archivedApi(core.longLists), ...locationsApi() }),
  remote: (hostId, emit) => ({ ...mockStorageApi(false, emit, hostId), ...mockCleanupApi(false, emit), ...mockLocationsApi(hostId) }),
};

const query = () => new URLSearchParams(typeof location === "undefined" ? "" : location.search);
/** cutex stock-tmp candidates: launch-owned first (stopped = eligible, held / replaced = blocked), then unknown ownership. */
export function mockStockTmpPreview(uuid: () => string = () => crypto.randomUUID()): StorageCleanupPreview {
  const MiB = 1024 ** 2;
  const rows: [string, number, number, boolean, string, string][] = [
    ["runtime/stock-tmp/managed/occ-4f1a/shell", 820, 12400, true, "stock_temp_stopped", "kai · generation 3 · stopped; publication lease released"],
    ["runtime/stock-tmp/managed/occ-9b2c/shell", 214, 3100, true, "stock_temp_stopped", "sora · generation 7 · stopped; publication lease released"],
    ["runtime/stock-tmp/managed/occ-77de/shell", 64, 880, false, "stock_temp_held", "eva · generation 12 · no complete stop or holder evidence"],
    ["runtime/stock-tmp/managed/occ-legacy-3", 12, 140, false, "stock_temp_unknown", "No launch ownership receipt was published"],
    ["runtime/stock-tmp/codex-shell-8f2e", 296, 31690, false, "stock_temp_unknown", "Ownership unknown; older Native or tool temporary data"],
  ];
  return { previewId: uuid(), action: "stock-tmp", expiresAt: new Date(Date.now() + 600000).toISOString(), risk: "high", freeableBytes: (820 + 214) * MiB, complete: true,
    items: rows.map(([path, mib, files, eligible, code, reason]) => ({ id: uuid(), path, bytes: mib * MiB, files, mtime: "2026-11-20T09:30:00Z", eligible, code, reason })) };
}
/**
 * `?stocktmppaged`: a newer host paging a long stock-tmp listing (cleanable first): batch 1 and 2 have cleanable items,
 * after batch 2 only listed ones follow (moreEligible false), batch 3 is the end. Each batch is its own preview.
 */
export function mockStockTmpPage(cursor: string | undefined, uuid: () => string = () => crypto.randomUUID()): StorageCleanupPreview {
  const MiB = 1024 ** 2;
  const page = cursor === "p3" ? 3 : cursor === "p2" ? 2 : 1;
  const rows: [string, number, boolean, string, string][] = page === 1
    ? Array.from({ length: 6 }, (_, i) => [`runtime/stock-tmp/managed/occ-a${i}/shell`, 120 + i * 37, true, "stock_temp_stopped", `kai · generation ${i + 1} · stopped; publication lease released`])
    : page === 2
      ? [...Array.from({ length: 3 }, (_, i) => [`runtime/stock-tmp/managed/occ-b${i}/shell`, 80 + i * 21, true, "stock_temp_stopped", `sora · generation ${i + 4} · stopped; publication lease released`] as [string, number, boolean, string, string]), ["runtime/stock-tmp/managed/occ-77de/shell", 64, false, "stock_temp_held", "eva · generation 12 · no complete stop or holder evidence"]]
      : [["runtime/stock-tmp/managed/occ-legacy-3", 12, false, "stock_temp_unknown", "No launch ownership receipt was published"], ["runtime/stock-tmp/codex-shell-8f2e", 0, false, "stock_temp_unknown", "Ownership unknown; size not measured"]];
  const items = rows.map(([path, mib, eligible, code, reason]) => ({ id: uuid(), path, bytes: mib * MiB, files: mib * 12, mtime: mib ? "2026-11-20T09:30:00Z" : null, eligible, code, reason }));
  return { previewId: uuid(), action: "stock-tmp", expiresAt: new Date(Date.now() + 600000).toISOString(), risk: "high", items,
    freeableBytes: items.filter((item) => item.eligible).reduce((sum, item) => sum + item.bytes, 0), complete: false, partialReason: "item_limit",
    ...(page === 1 ? { nextCursor: "p2", moreEligible: true } : page === 2 ? { nextCursor: "p3", moreEligible: false } : {}) };
}
function mockCleanupApi(legacy: boolean, emit: (method: string, params: Record<string, unknown>) => void, long?: MockLongLists): StorageCleanupApi {
  const previews = new Map<string, StorageCleanupPreview>(); const runs = new Map<string, StorageCleanupRun>(); const requests = new Map<string, string>(); let dropped = false;
  const uuid = () => crypto.randomUUID();
  if (long) for (const run of longCleanupHistory(long, uuid)) runs.set(run.runId, run);
  return {
    async storageCleanupPreview(request) {
      if (legacy) throw new Error("storage-cleanup unavailable");
      if (request.action === "native-cache" || request.action === "history-reverts") {
        const recovery = request.action === "history-reverts";
        const now = Date.now();
        const kept = !recovery && query().has("nativekept");
        const unverified = kept && query().get("nativekept") === "unverified";
        const items = ["Kai", "Sora", "Eva", "Alden", "Mika", "Reigen"].map((agentName, i) => {
          const revertId = "revert-" + uuid();
          const days = [112, 42, 100, 27, 83, 8][i]!;
          const mtime = new Date(now - days * 86400000).toISOString();
          const recent = recovery && days <= (request.olderThanDays ?? 30);
          const eligible = !kept && !recent && i !== 2;
          const path = recovery ? `runtime/history-reverts/${revertId}/before.jsonl` : `runtime/light/agents/${uuid()}/${i % 2 === 0 ? "cache" : ".tmp"}`;
          return { id: uuid(), path, bytes: [1470, 520, 650, 42, 175, 6][i]! * (recovery ? 1 : 2) * 1024 ** 2, files: recovery ? 1 : i * 8 + 18,
            eligible, code: recent ? "recent" : eligible ? "eligible" : "runtime_claim", reason: null, sessionId: agentName.toLowerCase(), agentName, mtime,
            ...(unverified && i === 2 ? { code: "native_config_unverified" } : {}),
            ...(kept && i !== 2 ? { code: unverified && i % 2 ? "owner_unknown" : "native_owner_missing", sessionId: undefined, agentName: undefined, mtime: null, bytes: 0, files: 0 } : {}),
            ...(recovery ? { revertId, revertedAt: mtime, beforeTurnId: "turn-" + (107 + i), removedTurns: i + 2 } : {}) };
        });
        const preview: StorageCleanupPreview = { previewId: uuid(), action: request.action, items, complete: true, risk: "high",
          expiresAt: new Date(now + 600000).toISOString(), freeableBytes: items.reduce((n, item) => n + (item.eligible ? item.bytes : 0), 0) };
        previews.set(preview.previewId, preview);
        return structuredClone(preview);
      }
      if (request.action === "stock-tmp") {
        const preview = query().has("stocktmppaged") ? mockStockTmpPage(request.cursor, uuid) : longPreview(long, mockStockTmpPreview(uuid), uuid);
        // `?stocktmpold`: an older host that stopped at its budget and cannot continue (no nextCursor).
        if (query().has("stocktmpold")) Object.assign(preview, { complete: false, partialReason: "item_limit" });
        previews.set(preview.previewId, preview); return structuredClone(preview);
      }
      const vacuum = request.action === "vacuum";
      const paths = vacuum ? ["runtime/summary/summary.sqlite3", "runtime/notes/notes.sqlite3", "runtime/activity/active.sqlite3"] : request.action === "old-backups" ? ["codex-home/db-backups/state-20260801.sqlite", "codex-home/db-backups/state-20260901.sqlite", "codex-home/db-backups/current.sqlite"] : request.action === "old-logs" ? ["runtime/diagnostics/20260801.log", "logs/management-r240.log", "logs/management-current.log"] : request.action === "retired-homes" ? ["runtime/light/agents/retired-a/cache", "runtime/light/agents/retired-b/plugins", "runtime/light/agents/active-c/cache"] : ["runtime/light/agents/deleted-a", "runtime/light/agents/deleted-b", "runtime/light/agents/current-c"];
      const preview: StorageCleanupPreview = { previewId: uuid(), action: request.action, expiresAt: new Date(Date.now() + (query().has("cleanupexpired") ? 1200 : 600000)).toISOString(), risk: ["old-logs", "vacuum"].includes(request.action) ? "medium" : "high", freeableBytes: vacuum ? 512 * 1024 : 15 * 1024 ** 2, items: paths.map((path, index) => ({ id: uuid(), path, bytes: (index ? 3 : 12) * 1024 ** 2, files: vacuum ? 1 : 80, mtime: "2026-08-01T00:00:00Z", eligible: index !== 2, reason: index === 2 ? "仍在使用，保留" : request.action === "retired-homes" ? "可重新生成，对话记录保留" : "不再使用且超过保留时间", code: index === 2 ? "active" : "eligible" })) };
      longPreview(long, preview, uuid); previews.set(preview.previewId, preview); return structuredClone(preview);
    },
    async storageCleanupExecute(request) {
      if (legacy) throw new Error("storage-cleanup unavailable");
      const previous = requests.get(request.requestId); if (previous) return structuredClone(runs.get(previous)!);
      const preview = previews.get(request.previewId); if (!preview || Date.parse(preview.expiresAt) <= Date.now()) throw new Error("cleanup_preview_changed: preview expired");
      if (!request.confirmed || (preview.risk === "high" && request.confirmText !== "删除")) throw new Error("confirmation required");
      const run: StorageCleanupRun = { runId: uuid(), requestId: request.requestId, previewId: preview.previewId, action: preview.action, state: "running", createdAt: new Date().toISOString(), finishedAt: null, freedBytes: 0, items: preview.items.filter((item) => item.eligible && (!request.items || request.items.includes(item.id))).map((item) => ({ id: item.id, path: item.path, state: "queued", outcome: null, freedBytes: 0, reason: null, operation: preview.action })) };
      runs.set(run.runId, run); requests.set(request.requestId, run.runId); emit("cutex/storage/cleanupChanged", { runId: run.runId, state: run.state, freedBytes: 0 });
      setTimeout(() => { run.state = "completed"; run.finishedAt = new Date().toISOString(); run.items.forEach((item, index) => { const changed = index === 1 && preview.action !== "vacuum"; item.state = changed ? "skipped" : preview.action === "vacuum" ? "vacuumed" : "deleted"; item.outcome = item.state; item.code = changed ? "changed" : null; item.reason = changed ? "changed since preview" : null; item.freedBytes = changed ? 0 : preview.action === "vacuum" ? 256 * 1024 : preview.items.find((entry) => entry.id === item.id)!.bytes; }); run.freedBytes = run.items.reduce((sum, item) => sum + item.freedBytes, 0); emit("cutex/storage/cleanupChanged", { runId: run.runId, state: run.state, freedBytes: run.freedBytes }); }, 1000);
      if (query().has("cleanuperror") && !dropped) { dropped = true; throw new Error("Response lost after submission (mock)"); }
      return structuredClone(run);
    },
    async storageCleanupHistory() { return { items: structuredClone([...runs.values()].reverse()) }; },
    async storageCleanupRun(id) { const run = runs.get(id); if (!run) throw new Error("run not found"); return structuredClone(run); },
  };
}

// `?longLists=N` (MockCore.longLists): a 清理 preview with N items (in the same folder as its first one; most
// eligible), and N finished runs in 清理记录 over the past two months.
function longPreview(long: MockLongLists | undefined, preview: StorageCleanupPreview, uuid: () => string): StorageCleanupPreview {
  const extra = long?.extra(preview.items.length) ?? 0;
  if (!extra) return preview;
  const first = preview.items[0]?.path ?? "runtime/light/agents/x";
  const dir = first.slice(0, first.lastIndexOf("/")) || "runtime";
  for (let i = 0; i < extra; i++) {
    const eligible = i % 9 !== 4;
    preview.items.push({ id: uuid(), path: `${dir}/${long!.slug(i)}`, bytes: (1 + ((i * 37) % 900)) * 1024 ** 2 / 4, files: preview.action === "vacuum" ? 1 : 10 + ((i * 53) % 4000), mtime: new Date(Date.now() - long!.agoMs(i)).toISOString(), eligible, reason: eligible ? "不再使用且超过保留时间" : "仍在使用，保留", code: eligible ? "eligible" : "active" });
  }
  preview.freeableBytes = preview.items.filter((item) => item.eligible).reduce((n, item) => n + item.bytes, 0);
  return preview;
}
function longCleanupHistory(long: MockLongLists, uuid: () => string): StorageCleanupRun[] {
  const actions = ["old-logs", "retired-homes", "vacuum", "old-backups", "orphan-homes", "stock-tmp"] as const;
  const out: StorageCleanupRun[] = [];
  for (let i = 0; i < (long.rows ?? 0); i++) {
    const action = actions[i % actions.length]!;
    const at = Date.now() - long.agoMs(i);
    const failed = i % 13 === 6;
    const items = Array.from({ length: 1 + (i % 4) }, (_, k) => {
      const skipped = k === 2;
      const freedBytes = skipped ? 0 : action === "vacuum" ? 256 * 1024 : (1 + ((i * 7 + k * 3) % 40)) * 1024 ** 2;
      const state = skipped ? "skipped" as const : action === "vacuum" ? "vacuumed" as const : "deleted" as const;
      return { id: uuid(), path: `runtime/${action}/${long.slug(i * 4 + k)}`, state, outcome: state, freedBytes, reason: skipped ? "changed since preview" : null, code: skipped ? "changed" : null, operation: action };
    });
    const freedBytes = items.reduce((n, item) => n + item.freedBytes, 0);
    out.push({ runId: uuid(), requestId: uuid(), previewId: uuid(), action, state: failed ? "failed" : "completed", error: failed ? "archive location is full" : null, createdAt: new Date(at).toISOString(), finishedAt: new Date(at + 40_000).toISOString(), freedBytes, actor: { principal: "owner", clientName: i % 5 === 3 ? "hostCli" : "desktop", deviceId: null }, items });
  }
  // The history lists the newest last-in first: insert the oldest first.
  return out.sort((a, b) => a.createdAt!.localeCompare(b.createdAt!));
}

// ---------- archived project workspaces (cutex archived-workspace-stats; `?noarchivedws`: an older host) ----------
const GiB = 1024 ** 3;
type WsSeed = { id: string; name: string; root: string; gib: number; files: number; parts: [number, number, number, number]; warnings: string[]; outcome?: string; state?: string; lastScanOutcome?: string | null; scanning?: boolean; repos?: ArchivedWorkspaceRepository[]; links?: { path: string; target: string | null }[]; insideHome?: boolean; overlap?: string[]; reason?: string; stalled?: boolean; archivedAgoMs?: number };
const repo = (path: string, over: Partial<ArchivedWorkspaceRepository> = {}): ArchivedWorkspaceRepository => ({ path, uncommittedChanges: 0, untrackedCount: 0, unpushedCommits: 0, branchesWithoutUpstream: [], stashCount: 0, externalWorktrees: [], incomplete: false, bare: false, ...over });
/**
 * clean · dirty (proto, also in the projects mock's archived_projects) · unpushed · a huge tree mid-scan (blocks deletion on
 * Windows) · a network drive whose scan has stalled · unavailableRoot (permissionDenied) · missingRoot (notFound) · an old
 * archive never scanned (notScanned) · a state and a warning this app does not know.
 */
function wsSeeds(): WsSeed[] {
  return [
    { id: "atlas-old", name: "atlas-v1", root: "D:\\Research\\archive\\atlas-v1", gib: 0.82, files: 4120, parts: [0.12, 0, 0.05, 0.83], warnings: [], repos: [repo("D:\\Research\\archive\\atlas-v1")] },
    { id: "proto", name: "proto-lab", root: "D:\\Apps\\proto-lab", gib: 3.6, files: 61250, parts: [0.08, 0.61, 0.22, 0.09], warnings: ["gitUncommitted", "gitStash"], repos: [repo("D:\\Apps\\proto-lab", { uncommittedChanges: 14, untrackedCount: 3, stashCount: 2 })], links: [{ path: "D:\\Apps\\proto-lab\\data", target: "E:\\datasets\\proto" }, { path: "D:\\Apps\\proto-lab\\models\\latest", target: null }] },
    { id: "kks-2025", name: "kks-2025", root: "/home/alex/projects/kks-2025", gib: 1.9, files: 22800, parts: [0.31, 0.4, 0.1, 0.19], warnings: ["gitUnpushed", "gitExternalWorktree"], repos: [repo("/home/alex/projects/kks-2025", { unpushedCommits: 5, branchesWithoutUpstream: ["feature/plots"], externalWorktrees: ["/home/alex/wt/kks-plots"] })] },
    { id: "mono-big", name: "monorepo-2024", root: "D:\\Apps\\archive\\monorepo-2024\\workspace\\very\\deep\\checkout", gib: 0, files: 0, parts: [0, 0, 0, 0], warnings: [], scanning: true, lastScanOutcome: null },
    { id: "net-drive", name: "net-drive-logs", root: "Z:\\team\\logs-2024", gib: 0, files: 0, parts: [0, 0, 0, 0], warnings: [], scanning: true, stalled: true, lastScanOutcome: null },
    { id: "gone-proj", name: "gone-proj", root: "D:\\Temp\\gone-proj", gib: 0, files: 0, parts: [0, 0, 0, 0], warnings: [], outcome: "missingRoot", reason: "notFound", lastScanOutcome: "missingRoot" },
    { id: "old-notes", name: "old-notes", root: "D:\\Notes\\old-notes", gib: 0, files: 0, parts: [0, 0, 0, 0], warnings: [], state: "notScanned", lastScanOutcome: null },
    { id: "nas-share", name: "nas-share", root: "D:\\Mounted\\nas-share", gib: 0, files: 0, parts: [0, 0, 0, 0], warnings: [], outcome: "unavailableRoot", reason: "permissionDenied", lastScanOutcome: "unavailableRoot" },
    { id: "future-lab", name: "future-lab", root: "C:\\Users\\sam\\.cutex\\projects\\future-lab", gib: 0.4, files: 900, parts: [0.2, 0.3, 0.3, 0.2], warnings: ["gitLfsPointersMissing"], state: "quarantined", insideHome: true, overlap: ["light-homes"] },
  ];
}
/** `?longLists=N` (MockCore.longLists): N archived workspaces in all — scanned, of varied sizes, archived over two months. */
function longWsSeeds(long: MockLongLists | undefined): WsSeed[] {
  if (!long) return [];
  return Array.from({ length: long.extra(wsSeeds().length) }, (_, i): WsSeed => {
    const name = long.slug(i);
    const root = i % 3 === 2 ? `/home/alex/projects/${name}` : `D:\\Research\\archive\\${name}`;
    const warnings = i % 5 === 1 ? ["gitUncommitted"] : i % 7 === 3 ? ["gitUnpushed"] : [];
    return { id: `ll-${name}`, name, root, gib: Math.round(((i * 37) % 500) + 5) / 100, files: 200 + ((i * 7919) % 90_000), parts: [0.2, 0.35, 0.15, 0.3], warnings, repos: [repo(root, { uncommittedChanges: warnings[0] === "gitUncommitted" ? 1 + (i % 9) : 0, unpushedCommits: warnings[0] === "gitUnpushed" ? 1 + (i % 4) : 0 })], archivedAgoMs: long.agoMs(i) };
  });
}
function mockArchivedWorkspacesApi(long?: MockLongLists): ArchivedWorkspacesApi {
  const finishedAt = new Date(Date.now() - 3 * 3600_000).toISOString();
  const seeds = [...wsSeeds(), ...longWsSeeds(long)];
  const scans = new Map<string, ArchivedWorkspaceScan>();
  for (const s of seeds) if (s.scanning) scans.set(s.id, { id: crypto.randomUUID(), cancelRequested: false, status: "running", lastProgressAt: new Date(Date.now() - (s.stalled ? 95_000 : 0)).toISOString(), blocksWorkspaceDeletion: true, progress: { phase: "walking", entries: s.stalled ? 2_310 : 128_400, bytes: s.stalled ? 410 * 1024 ** 2 : 23 * GiB, repositoriesChecked: s.stalled ? 0 : 3 } });
  const count = (s: WsSeed, share = 1) => ({ files: Math.round(s.files * share), bytes: Math.round(s.gib * GiB * share) });
  const summaryOf = (s: WsSeed): ArchivedWorkspaceSummary | null => ((s.scanning && !s.gib) || s.state === "notScanned") ? null : { finishedAt, outcome: s.outcome ?? "complete", total: count(s), lastModifiedAt: s.outcome ? null : new Date(Date.now() - 41 * 86_400_000).toISOString(), linkCount: s.links?.length ?? 0, repositoryCount: s.repos?.length ?? 0, warnings: s.warnings, reason: s.reason ?? null };
  const rowOf = (s: WsSeed): ArchivedWorkspaceRow => ({ projectId: s.id, name: s.name, workspaceRoot: s.root, archivedAt: new Date(Date.now() - (s.archivedAgoMs ?? 20 * 86_400_000)).toISOString(), state: scans.has(s.id) ? "scanning" : (s.state ?? "ready"), insideCutexHome: !!s.insideHome, overlappingStorageBuckets: s.overlap ?? [], summary: summaryOf(s), scan: structuredClone(scans.get(s.id) ?? null), lastScanOutcome: s.lastScanOutcome === undefined ? (s.outcome ?? "complete") : s.lastScanOutcome });
  // Each list read moves a running scan on: the huge tree walks for a long while; a rescan of a small one ends in a few reads.
  const advance = () => {
    for (const [id, scan] of scans) {
      const s = seeds.find((x) => x.id === id)!;
      // Cancelling: one read says so, the next one ends it (a stalled network drive stays cancelling: its call is blocked).
      if (scan.cancelRequested) { if (scan.status !== "cancelling" || s.stalled) { scan.status = "cancelling"; continue; } scans.delete(id); s.lastScanOutcome = "cancelled"; s.scanning = false; continue; }
      if (s.stalled) continue;
      scan.lastProgressAt = new Date().toISOString();
      const p = scan.progress;
      if (s.id === "mono-big") { p.entries += 9_000; p.bytes += Math.round(1.4 * GiB); if (p.entries > 300_000) p.phase = "git"; continue; }
      if (p.phase === "queued") { p.phase = "walking"; scan.status = "running"; }
      else if (p.phase === "walking") { p.phase = "git"; p.entries = s.files; p.bytes = Math.round(s.gib * GiB); }
      else if (scan.status !== "publishing") { scan.status = "publishing"; p.phase = "publishing"; }
      else { scans.delete(id); s.scanning = false; if (s.state === "notScanned") { s.state = undefined; s.gib = 0.05; s.files = 310; s.parts = [0.1, 0, 0, 0.9]; } s.lastScanOutcome = s.outcome ?? "complete"; }
    }
  };
  const find = (id: string) => { const s = seeds.find((x) => x.id === id); if (!s) throw new Error("404 archived_workspace_not_found: unknown, restored or rootless project"); return s; };
  return {
    async archivedWorkspaces(query) {
      advance();
      const sorted = [...seeds].sort((a, b) => a.id.localeCompare(b.id)).filter((s) => !query?.after || s.id > query.after);
      const limit = query?.limit ?? 50;
      return { projects: sorted.slice(0, limit).map(rowOf), nextAfter: sorted.length > limit ? sorted[limit - 1]!.id : null };
    },
    async archivedWorkspace(id) {
      const s = find(id);
      const scanned = summaryOf(s);
      const snapshot: ArchivedWorkspaceSnapshot | null = !scanned ? null : {
        startedAt: finishedAt, finishedAt, outcome: scanned.outcome, reason: scanned.reason ?? null, limits: [], statErrors: s.id === "proto" ? 2 : 0, entriesVisited: s.files + 200, total: scanned.total,
        breakdown: { git: count(s, s.parts[0]), dependencies: count(s, s.parts[1]), buildCaches: count(s, s.parts[2]), other: count(s, s.parts[3]) },
        lastModifiedAt: scanned.lastModifiedAt, linkCount: s.links?.length ?? 0, links: s.links ?? [], repositories: s.repos ?? [], warnings: s.warnings,
      };
      return { project: rowOf(s), snapshot };
    },
    async archivedWorkspaceScan(id) {
      const s = find(id);
      const scan: ArchivedWorkspaceScan = scans.get(id) ?? { id: crypto.randomUUID(), cancelRequested: false, status: "queued", lastProgressAt: new Date().toISOString(), blocksWorkspaceDeletion: true, progress: { phase: "queued", entries: 0, bytes: 0, repositoriesChecked: 0 } };
      scans.set(id, scan);
      s.scanning = true;
      return { scan: structuredClone(scan) };
    },
    async archivedWorkspaceCancelScan(id, scanId) {
      const scan = scans.get(id);
      if (!scan || scan.id !== scanId) throw new Error("409 scan_not_cancellable: the scan finished or its ID changed");
      scan.cancelRequested = true;
      return { scan: structuredClone(scan) };
    },
  };
}
let archived: ArchivedWorkspacesApi | null = null;
/** One mock host state across reads (the module mock's api() may be built more than once). */
function archivedApi(long?: MockLongLists): ArchivedWorkspacesApi {
  return (archived ??= mockArchivedWorkspacesApi(long));
}

// Settings → 存储: default directories and the Native archive (cutex r329). `?nodefaultdirs` / `?nocoldarchive`: an older
// host without them. `?dirunavailable`: the temporary project root's drive is gone. `?archiveoffline`: the archive disk
// is disconnected. `?dirsremote`: the owner-local refusal of a paired device. A path on Z: is refused as unavailable.
function mockLocationsApi(host = "preview-host"): StorageLocationsApi {
  const q = query();
  const home = "C:\\Users\\owner\\.cutex";
  const entry = (configuredPath: string | null, builtIn: string, reasonCode: string | null = null): DefaultDirectoryEntry =>
    ({ configuredPath, effectivePath: reasonCode ? null : configuredPath ?? `${home}\\${builtIn}`, rootId: configuredPath ? `root-${builtIn.replace(/\W/g, "")}` : null, reasonCode, status: reasonCode ? "unavailable" : "available" });
  const builtIns: Record<DefaultDirectoryKind, string> = { runtimeTempRoot: "runtime\\stock-tmp", quickChatRoot: "chats", temporaryProjectRoot: "agents-scratch" };
  const state: DefaultDirectories = { revision: 3, directories: {
    // `?dirproblems`: the custom temporary root's drive was reformatted (its identity changed): sessions cannot start.
    runtimeTempRoot: q.has("dirproblems") ? { ...entry("E:\\CutexTemp", builtIns.runtimeTempRoot, "directory_changed"), rootId: "root-e-cutextemp" } : entry(null, builtIns.runtimeTempRoot),
    // ...and the quick-chat root moved with a copied Cutex home (`?copiedhome`: its rebind is refused with directory_in_use).
    quickChatRoot: q.has("dirproblems") ? entry("D:\\Cutex\\chats", builtIns.quickChatRoot, "directory_changed") : entry("D:\\Cutex\\chats", builtIns.quickChatRoot),
    temporaryProjectRoot: q.has("dirunavailable") ? entry("E:\\CutexScratch", builtIns.temporaryProjectRoot, "directory_unavailable") : entry(null, builtIns.temporaryProjectRoot),
  } };
  const remote = q.has("dirsremote") || host !== "preview-host";
  const refuse = <T,>(code: string, message: string, reasonCode?: string, kind?: string): StorageLocationResult<T> => ({ ok: false, error: { code, message, ...(reasonCode ? { reasonCode } : {}), ...(kind ? { kind } : {}) } });
  // Opt-in (cutex 28dd0f00): `?archiveunset` = nothing saved yet.
  const location: ArchiveLocation = q.has("archiveunset") || q.has("fresh") ? { path: null, configuredPath: null, automatic: false } : { path: "H:/cutex-archive", configuredPath: "H:/cutex-archive", automatic: true };
  const MiB = 1024 ** 2;
  const jobs = new Map<string, ArchiveJob & { row: ArchiveJobRow; reads: number }>();
  const finished = (id: string, automatic: boolean, days: number, items: [string, number, string][]) => {
    const job = { id, state: "finished", location: location.path, totalBytes: items.reduce((n, [, b]) => n + b, 0), completedBytes: items.filter(([, , s]) => s === "moved").reduce((n, [, b]) => n + b, 0),
      items: items.map(([sessionId, bytes, status]) => ({ sessionId, relativePath: `light-agents/${sessionId}/rollout.jsonl`, bytes, status, error: status !== "failed" ? null : query().has("archiverefs") ? "references changed during archive" : "archive location is full", reasonCode: status !== "failed" ? null : query().has("archiverefs") ? "archive_references_changed" : "archive_location_full" })), reads: 0,
      row: { id, state: "finished", location: location.path, automatic, createdAt: Math.floor(Date.now() / 1000) - days * 86400, finishedAt: Math.floor(Date.now() / 1000) - days * 86400 + 600, totalItems: items.length, failedItems: items.filter(([, , s]) => s === "failed").length } };
    jobs.set(id, job);
  };
  if (location.automatic) finished("6a1f0c3e-2b4d-4e8a-9c1f-1d2e3f4a5b6c", true, 6, [["s-old-1", 820 * MiB, "moved"], ["s-old-2", 410 * MiB, "moved"]]);
  if (location.automatic) finished("7b2e1d4f-3c5e-4f9b-8d2a-2e3f4a5b6c7d", true, 3, [["s-old-3", 1.2 * GiB, "moved"], ["s-old-4", 96 * MiB, "moved"], ["s-old-5", 300 * MiB, "failed"]]);
  const previews = new Map<string, ArchivePreview>();
  // Workspace migrations: one item advances one step per read (queued → waiting for the turn → stopping → copying →
  // restarting → done); the third item of a job fails while copying.
  const migrationJobs = new Map<string, WorkspaceMigrationJob>();
  const STEPS = ["queued", "waitingForTurn", "stopping", "copying", "restarting", "complete"] as const;
  const stepOf = (item: WorkspaceMigrationItem) => item.stage === "waitingForIdle" ? (item.reasonCode ? 1 : 0) : STEPS.indexOf(item.stage as never);
  const setStep = (item: WorkspaceMigrationItem, step: number) => {
    const name = STEPS[step]!;
    item.stage = name === "queued" || name === "waitingForTurn" ? "waitingForIdle" : name;
    item.reasonCode = name === "waitingForTurn" ? "workspace_waiting_for_idle" : null;
    if (name === "copying" || name === "restarting" || name === "complete") item.targetCwd = `D:\\Cutex\\scratch\\${item.sessionId}`;
  };
  const advance = (job: WorkspaceMigrationJob) => {
    const index = job.items.findIndex((item) => item.stage !== "complete" && item.stage !== "failed");
    const item = job.items[index];
    if (!item) return;
    if (index === 2 && item.stage === "copying") { item.stage = "failed"; item.reasonCode = "workspace_copy_or_commit_failed"; item.targetCwd = null; }
    // The fourth item never goes idle (15 minutes in cutex); the fifth fails to restart, is rolled back and retries.
    else if (index === 3 && item.reasonCode === "workspace_waiting_for_idle") { item.stage = "failed"; item.reasonCode = "workspace_idle_timeout"; }
    else if (index === 4 && item.stage === "restarting") { item.stage = "rollingBack"; item.reasonCode = "workspace_rollback_restart_retry"; item.targetCwd = null; }
    else if (index === 4 && item.stage === "rollingBack") { item.stage = "failed"; item.reasonCode = "workspace_rollback_restart_failed"; }
    else setStep(item, stepOf(item) + 1);
    job.complete = job.items.every((i) => i.stage === "complete" || i.stage === "failed");
  };
  const tempSessions: TempRootSession[] = [["s-temp-1", 4, true], ["s-temp-2", 2, true], ["s-temp-3", 7, false], ["s-temp-4", 1, true]].map(([sessionId, runtimeGeneration, resettable]) => ({ sessionId: sessionId as string, runtimeGeneration: runtimeGeneration as number, resettable: resettable as boolean }));
  return {
    async workspaceMigrationPreview(sessionIds) {
      if (remote) return refuse("migration_forbidden", "Workspace migration requires the owner desktop credential");
      return { ok: true, value: { items: sessionIds.map((sessionId, index) => {
        if (index % 5 === 0) return { sessionId, eligible: false, reasonCode: "workspace_explicit_cwd" };
        if (index % 5 === 1) return { sessionId, eligible: false, reasonCode: "workspace_already_at_default" };
        // r329: Claude agents are listed but cannot move yet (provisional code).
        if (index % 9 === 4) return { sessionId, eligible: false, reasonCode: "runtime_not_supported" };
        return { sessionId, eligible: true, reasonCode: null, revision: 7, currentCwd: `${home}\\agents-scratch\\${sessionId}`, targetRoot: "D:\\Cutex\\scratch", targetTempRoot: null, copiesWorkspace: index % 7 !== 3, estimatedBytes: (30 + ((index * 53) % 900)) * MiB, estimatedFiles: 200 + index * 13, confirmation: `conf-${sessionId}` };
      }) } };
    },
    async workspaceMigrationStart(requestId, sessions) {
      const existing = migrationJobs.get(requestId);
      if (existing) return { ok: true, value: structuredClone(existing) };
      const job: WorkspaceMigrationJob = { jobId: requestId, complete: false, items: sessions.map((s) => ({ sessionId: s.sessionId, stage: "waitingForIdle", reasonCode: null, sourceCwd: `${home}\\agents-scratch\\${s.sessionId}`, targetCwd: null, restoresOnline: true })) };
      migrationJobs.set(requestId, job);
      return { ok: true, value: structuredClone(job) };
    },
    async workspaceMigrationJob(jobId) {
      const job = migrationJobs.get(jobId);
      if (!job) return refuse("migration_not_found", "Workspace migration was not found");
      advance(job);
      return { ok: true, value: structuredClone(job) };
    },
    async workspaceMigrationCancel(jobId) {
      const job = migrationJobs.get(jobId);
      if (!job) return refuse("migration_not_found", "Workspace migration was not found");
      for (const item of job.items) if (item.stage === "waitingForIdle" || item.reasonCode === "workspace_rollback_restart_retry") { item.stage = "failed"; item.reasonCode = "workspace_migration_cancelled"; }
      job.complete = job.items.every((i) => i.stage === "complete" || i.stage === "failed");
      return { ok: true, value: structuredClone(job) };
    },
    async storageTempRoot(rootId) {
      const entry = state.directories.runtimeTempRoot;
      if (entry.rootId !== rootId) return refuse("directory_invalid", "Unknown temporary root", "directory_invalid");
      return { ok: true, value: { rootId, configuredPath: entry.configuredPath ?? "", revision: state.revision, available: entry.status === "available", reasonCode: entry.reasonCode, next: null, sessions: structuredClone(tempSessions), ...(q.has("norebind") ? { recoveryActions: ["resetSessions"] } : {}) } };
    },
    async storageTempRootRebind(rootId, expectedRevision) {
      if (expectedRevision !== state.revision) return refuse("directory_settings_conflict", "Directory settings changed; refresh and retry", "directory_settings_conflict");
      const entry = state.directories.runtimeTempRoot;
      if (entry.rootId !== rootId) return refuse("directory_invalid", "Unknown temporary root", "directory_invalid");
      state.directories.runtimeTempRoot = { ...entry, effectivePath: entry.configuredPath, reasonCode: null, status: "available" };
      tempSessions.length = 0;
      state.revision++;
      return { ok: true, value: structuredClone(state) };
    },
    async storageTempRootResetSessions(rootId, sessions) {
      const ids = new Set(sessions.map((s) => s.sessionId));
      // `?resetmigrating`: one of them is in a workspace migration (cutex ba11e94e).
      if (q.has("resetmigrating")) return refuse("workspace_migration_in_progress", "A selected session is being migrated", "workspace_migration_in_progress");
      if (tempSessions.some((s) => ids.has(s.sessionId) && !s.resettable)) return refuse("directory_session_busy", "A selected session is running", "directory_session_busy");
      for (let i = tempSessions.length - 1; i >= 0; i--) if (ids.has(tempSessions[i]!.sessionId)) tempSessions.splice(i, 1);
      return { ok: true, value: { rootId, updated: ids.size } };
    },
    async storageDirectoryRoot(rootId) {
      const kind = (["quickChatRoot", "temporaryProjectRoot"] as const).find((k) => state.directories[k].rootId === rootId);
      if (!kind) return refuse("directory_invalid", "Unknown root", "directory_invalid");
      const e = state.directories[kind];
      return { ok: true, value: { rootId, kind, configuredPath: e.configuredPath ?? "", revision: state.revision, available: e.status === "available", reasonCode: e.reasonCode, ...(q.has("norebind") ? { recoveryActions: [] } : {}) } };
    },
    async storageDirectoryRootRebind(rootId, expectedRevision) {
      if (expectedRevision !== state.revision) return refuse("directory_settings_conflict", "Directory settings changed; refresh and retry", "directory_settings_conflict");
      const kind = (["quickChatRoot", "temporaryProjectRoot"] as const).find((k) => state.directories[k].rootId === rootId);
      if (!kind) return refuse("directory_invalid", "Unknown root", "directory_invalid");
      if (q.has("copiedhome")) return { ok: false, error: { code: "directory_in_use", message: "The directory belongs to another Cutex instance", reasonCode: "directory_in_use", kind, path: "C:\\Users\\owner\\.cutex-original" } };
      const e = state.directories[kind];
      state.directories[kind] = { ...e, effectivePath: e.configuredPath, reasonCode: null, status: "available" };
      state.revision++;
      return { ok: true, value: structuredClone(state) };
    },
    async storageDefaultDirectories() { return remote ? refuse("directory_forbidden", "Directory settings require the owner desktop credential", "directory_forbidden") : { ok: true, value: structuredClone(state) }; },
    async setStorageDefaultDirectories(expectedRevision, changes) {
      if (expectedRevision !== state.revision) return refuse("directory_settings_conflict", "Directory settings changed; refresh and retry", "directory_settings_conflict");
      for (const [kind, path] of Object.entries(changes) as [DefaultDirectoryKind, string | null][]) {
        if (path !== null && !/^[A-Za-z]:\\/.test(path)) return refuse("directory_invalid", "Select an absolute local directory outside the Cutex home", "directory_invalid", kind);
        // Inside this home's reserved state; overlapping another root (with the path that triggered it, cutex b6c60bed).
        if (path !== null && path.toLowerCase().startsWith(home.toLowerCase())) return { ok: false, error: { code: "directory_reserved", message: "The selected directory overlaps reserved state in this Cutex home", reasonCode: "directory_reserved", kind, path: `${home}\\runtime` } };
        const other = path === null ? null : (Object.entries(state.directories) as [DefaultDirectoryKind, DefaultDirectoryEntry][]).find(([k, e]) => k !== kind && e.configuredPath && (path.toLowerCase().startsWith(e.configuredPath.toLowerCase()) || e.configuredPath.toLowerCase().startsWith(path.toLowerCase())));
        if (other) return { ok: false, error: { code: "directory_in_use", message: "The selected directory overlaps a registered root", reasonCode: "directory_in_use", kind, path: other[1].configuredPath! } };
        if (path !== null && /^z:/i.test(path)) return refuse("directory_unavailable", "The selected directory or drive is unavailable", "directory_unavailable", kind);
        state.directories[kind] = entry(path, builtIns[kind]);
      }
      state.revision++;
      return { ok: true, value: structuredClone(state) };
    },
    async archiveLocation() { return remote ? refuse("archive_location_desktop_only", "archive location requires the owner's local or SSH desktop credential") : { ok: true, value: structuredClone(location) }; },
    async setArchiveLocation(input) {
      // Like cutex: an omitted path keeps the saved one, null clears it, and only automatic: true turns scheduling on.
      const path = "path" in input ? input.path ?? null : location.configuredPath;
      if (path !== null && !/^[A-Za-z]:[\\/]/.test(path)) return refuse("archive_location_invalid", "the archive location must be an absolute path");
      if (path === null && input.automatic) return refuse("archive_location_invalid", "an archive location is required");
      Object.assign(location, { path, configuredPath: path, automatic: path !== null && input.automatic === true });
      return { ok: true, value: structuredClone(location) };
    },
    async archivePreview(sessionIds) {
      if (q.has("archiveoffline")) return refuse("archive_inventory_unavailable", "archive location is unavailable: H:/cutex-archive");
      const items: ArchivePreviewItem[] = sessionIds.map((sessionId, index) => index % 4 === 3 ? { sessionId, status: "blocked", code: "runtime_registered", reason: "A runtime registration still references this Native home" } : { sessionId, status: "candidate", bytes: (40 + ((index * 37) % 400)) * MiB });
      const candidates = items.filter((item) => item.status === "candidate");
      const preview: ArchivePreview = { location: location.path, items, candidateCount: candidates.length, totalBytes: candidates.reduce((n, item) => n + (item.bytes ?? 0), 0), ...(location.path && candidates.length ? { previewId: crypto.randomUUID(), expiresAt: Math.floor(Date.now() / 1000) + 600 } : {}) };
      if (preview.previewId) previews.set(preview.previewId, preview);
      return { ok: true, value: structuredClone(preview) };
    },
    async archiveStart(id) {
      const preview = previews.get(id);
      if (!preview) return refuse("archive_migration_not_found", "archive migration not found");
      previews.delete(id);
      const items = preview.items.filter((item) => item.status === "candidate").map((item) => ({ sessionId: item.sessionId, relativePath: `light-agents/${item.sessionId}/rollout.jsonl`, bytes: item.bytes ?? 0, status: "pending", error: null as string | null }));
      const job = { id, state: "queued", location: preview.location, totalBytes: preview.totalBytes, completedBytes: 0, items, reads: 0,
        row: { id, state: "queued", location: preview.location, automatic: false, createdAt: Math.floor(Date.now() / 1000), finishedAt: null, totalItems: items.length, failedItems: 0 } as ArchiveJobRow };
      jobs.set(id, job);
      return { ok: true, value: structuredClone({ ...job, row: undefined, reads: undefined }) as ArchiveJob };
    },
    async archiveJobs() { return { ok: true, value: { jobs: [...jobs.values()].map((job) => structuredClone(job.row)).reverse() } }; },
    async archiveJob(id) {
      const job = jobs.get(id);
      if (!job) return refuse("archive_migration_not_found", "archive migration not found");
      // A started run moves one item per read.
      if (job.state !== "finished") {
        const next = job.items.find((item) => item.status === "pending");
        // `?archiverefs`: every other item meets records that kept changing (cutex archive_references_changed).
        const refs = q.has("archiverefs") && job.items.indexOf(next!) % 2 === 1;
        if (next && refs) Object.assign(next, { status: "failed", error: "references changed during archive", reasonCode: "archive_references_changed" });
        else if (next) { next.status = "moved"; job.completedBytes += next.bytes; }
        if (!job.items.some((item) => item.status === "pending")) { job.state = "finished"; job.row.state = "finished"; job.row.finishedAt = Math.floor(Date.now() / 1000); }
      }
      const { row: _row, reads: _reads, ...view } = job;
      return { ok: true, value: structuredClone(view) };
    },
  };
}
/** `/v2/storage`'s `archive` object of the mock host (absent with `?nocoldarchive`). */
export function mockColdArchiveStatus(): ColdArchiveStatus | undefined {
  const q = query();
  if (q.has("nocoldarchive")) return undefined;
  const now = Math.floor(Date.now() / 1000);
  const offline = q.has("archiveoffline");
  if (q.has("archiveunset") || q.has("fresh")) return { location: null, targetAvailable: false, automatic: false, intervalDays: 3, state: "disabled", nextAt: null, lastBatchAt: null, keeperReceipts: 0, archivedBytes: 0 };
  // `?oldarchive`: a host before archivedBytes (the desktop shows —).
  return { location: "H:/cutex-archive", targetAvailable: !offline, automatic: true, intervalDays: 3, state: offline ? "locationUnavailable" : "waitingForIdle", nextAt: now - 3600, lastBatchAt: now - 3 * 86400, keeperReceipts: 14, ...(q.has("oldarchive") ? {} : { archivedBytes: Math.round(41.7 * GiB) }) };
}
let locations: StorageLocationsApi | null = null;
function locationsApi(): StorageLocationsApi {
  return (locations ??= mockLocationsApi());
}

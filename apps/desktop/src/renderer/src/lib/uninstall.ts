// 卸载 cutex (docs/deploy/UNINSTALL.md, cutex/uninstall/v1): what the dialog shows for a preview and a selection.
// Main computes the plan and verifies it again on execute; these helpers only sort it for the owner. Pure: unit-tested.
import type { MessageKey } from "../i18n";
import type { UninstallIssue, UninstallPath, UninstallPreview, UninstallSelection } from "../../../shared/uninstall";

/** Can this desktop offer 卸载 at all: no bridge (an older build, the plain preview), or macOS (manual steps for now). */
export function uninstallAvailability(bridge: { uninstall?: unknown; platform?: string } | null | undefined): "ok" | "unsupported" | "missing" {
  if (bridge?.platform === "darwin") return "unsupported";
  return bridge?.uninstall ? "ok" : "missing";
}

export type UninstallChoice = Omit<UninstallSelection, "previewId">;

export function initialChoice(preview: UninstallPreview): UninstallChoice {
  return { removeBackend: backendRemovable(preview) && preview.defaults.removeBackend, removeDesktopData: false, removeBackendData: false };
}

/** The selection as sent: deleting the backend's data needs the backend removed too (contract). */
export function selectionOf(preview: UninstallPreview, choice: UninstallChoice): UninstallSelection {
  const removeBackend = choice.removeBackend && backendRemovable(preview);
  return { previewId: preview.previewId, removeBackend, removeDesktopData: choice.removeDesktopData, removeBackendData: removeBackend && choice.removeBackendData };
}

/** Is there a verified local backend this desktop may remove (else: 只卸载桌面, 后端保留). */
export function backendRemovable(preview: UninstallPreview): boolean {
  if (preview.issues.some((i) => i.area === "backend" && i.code === "backendUnavailable")) return false;
  return preview.services.length > 0 || preview.paths.some((p) => p.option === "removeBackend");
}

const selected = (choice: UninstallChoice, option: UninstallPath["option"]) => !option || choice[option];

export interface UninstallPlan {
  /** Services that stop and are removed (only with the backend). */
  services: UninstallPreview["services"];
  /** Deleted for sure with this selection. */
  remove: UninstallPath[];
  /** Personal data the owner may tick, by option. */
  desktopData: UninstallPath[];
  backendData: UninstallPath[];
  /** Never touched: project folders and other kept paths (and remote hosts, always). */
  keep: UninstallPath[];
  /** Sum of the counted sizes of what is deleted; `partial` when some size is unknown. */
  bytes: number;
  partial: boolean;
}

export function planOf(preview: UninstallPreview, choice: UninstallChoice): UninstallPlan {
  const remove: UninstallPath[] = [];
  const keep: UninstallPath[] = [];
  const desktopData: UninstallPath[] = [];
  const backendData: UninstallPath[] = [];
  for (const p of preview.paths) {
    if (p.disposition === "keep") keep.push(p);
    else if (p.disposition === "optional" && p.option === "removeDesktopData") desktopData.push(p);
    else if (p.disposition === "optional" && p.option === "removeBackendData") backendData.push(p);
    else if (selected(choice, p.option)) remove.push(p);
    else keep.push(p); // the backend kept (只卸载桌面): its files stay
  }
  const deleted = [...remove, ...(choice.removeDesktopData ? desktopData : []), ...(choice.removeBackend && choice.removeBackendData ? backendData : [])];
  return {
    services: choice.removeBackend ? preview.services : [],
    remove,
    desktopData,
    backendData,
    keep,
    bytes: deleted.reduce((n, p) => n + (p.bytes ?? 0), 0),
    partial: deleted.some((p) => p.bytes === null),
  };
}

/** Issues that stop this selection: a backend issue does not block 只卸载桌面. */
export function blockingIssues(issues: readonly UninstallIssue[], choice: UninstallChoice): UninstallIssue[] {
  return issues.filter((i) => i.blocking && (i.area === "desktop" || choice.removeBackend));
}

const ISSUE_KEYS: Record<string, MessageKey> = {
  unsupportedPlatform: "uninstall.issue.unsupportedPlatform",
  notPortable: "uninstall.issue.notPortable",
  backendUnavailable: "uninstall.issue.backendUnavailable",
  backendInventoryUnavailable: "uninstall.issue.backendInventoryUnavailable",
  protectedPathOverlap: "uninstall.issue.protectedPathOverlap",
  installationChanged: "uninstall.issue.installationChanged",
  serviceBusy: "uninstall.issue.serviceBusy",
  serviceStopFailed: "uninstall.issue.serviceStopFailed",
  permissionDenied: "uninstall.issue.permissionDenied",
  cleanupLaunchFailed: "uninstall.issue.cleanupLaunchFailed",
  cleanupFailed: "uninstall.issue.cleanupFailed",
  // Receipt failure codes of the desktop cleaner (docs/deploy/UNINSTALL.md); worded here too should one reach the dialog.
  backendCleanupPending: "uninstall.issue.backendCleanupPending",
  backendCleanupFailed: "uninstall.issue.backendCleanupFailed",
  invalidRequest: "uninstall.issue.invalidRequest",
  alreadyRunning: "uninstall.issue.alreadyRunning",
};

export function backendRootConflict(issue: UninstallIssue): boolean {
  return issue.area === "backend" && issue.code === "backendUnavailable" && issue.reason === "backendRootConflict";
}

/** The owner's sentence for an issue; an unknown code is shown as is (owner: unknown codes help diagnosis). */
export function issueWords(t: (key: MessageKey, vars?: Record<string, string | number>) => string, issue: UninstallIssue): string {
  if (backendRootConflict(issue)) return t("uninstall.issue.backendRootConflict");
  const key = ISSUE_KEYS[issue.code];
  return key ? t(key) : t("uninstall.issue.other", { code: issue.code });
}

/** An issue whose fix is a fresh preview (重新检查). */
export function needsRecheck(issues: readonly UninstallIssue[]): boolean {
  return issues.some((i) => i.code === "installationChanged" || i.code === "invalidRequest");
}

/** A backend issue the owner can step around by keeping the backend (只卸载桌面). */
export function desktopOnlyHelps(issues: readonly UninstallIssue[], choice: UninstallChoice): boolean {
  return choice.removeBackend && issues.some((i) => i.blocking && i.area === "backend");
}

export function sizeText(bytes: number | null): string | null {
  if (bytes === null) return null;
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let n = bytes / 1024;
  let u = 0;
  while (n >= 1024 && u < units.length - 1) { n /= 1024; u++; }
  return `${n >= 100 ? Math.round(n) : n.toFixed(1)} ${units[u]}`;
}

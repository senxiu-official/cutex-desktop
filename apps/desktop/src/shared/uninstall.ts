export const UNINSTALL_CHANNEL = "cutex-desktop:uninstall";
export const UNINSTALL_SCHEMA = "cutex/uninstall/v1";

export type UninstallOption = "removeBackend" | "removeDesktopData" | "removeBackendData";
export type UninstallArea = "desktop" | "backend";
export type UninstallPath = {
  kind: "desktopInstall" | "desktopData" | "backendInstall" | "backendData"
    | "shortcut" | "desktopEntry" | "icon" | "project" | "other";
  path: string;
  bytes: number | null;
  disposition: "remove" | "optional" | "keep";
  option?: UninstallOption;
};
export type UninstallService = {
  id: string;
  disposition: "stopAndRemove";
  option: "removeBackend";
};
export type UninstallIssue = {
  code: "unsupportedPlatform" | "notPortable" | "backendUnavailable"
    | "backendInventoryUnavailable" | "protectedPathOverlap" | "installationChanged"
    | "serviceBusy" | "serviceStopFailed" | "permissionDenied" | "cleanupLaunchFailed"
    | "cleanupFailed" | "invalidRequest" | "alreadyRunning";
  area: UninstallArea;
  blocking: boolean;
  detail?: string;
};
export type UninstallPreview = {
  schema: typeof UNINSTALL_SCHEMA;
  previewId: string;
  scope: "local";
  remoteHostsAffected: false;
  paths: UninstallPath[];
  services: UninstallService[];
  issues: UninstallIssue[];
  defaults: { removeBackend: boolean; removeDesktopData: false; removeBackendData: false };
};
export type UninstallSelection = { previewId: string } & Record<UninstallOption, boolean>;
export type UninstallResult =
  | { status: "scheduled"; receiptPath: string }
  | { status: "blocked" | "failed"; issues: UninstallIssue[]; receiptPath?: string; backendReceiptPath?: string };
export interface UninstallBridge {
  preview(): Promise<UninstallPreview>;
  execute(selection: UninstallSelection): Promise<UninstallResult>;
}
export type UninstallRequest = { op: "preview" } | { op: "execute"; selection: UninstallSelection };

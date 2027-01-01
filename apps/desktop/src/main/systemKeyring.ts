import { safeStorage } from "electron";

export interface SystemKeyringProbe {
  isEncryptionAvailable(): boolean;
  getSelectedStorageBackend?(): string | undefined;
}

/** Linux requires a known keyring even when Electron reports usable encryption. */
export function systemKeyringAvailable(
  storage: SystemKeyringProbe = safeStorage,
  platform: NodeJS.Platform = process.platform,
): boolean {
  try {
    if (!storage.isEncryptionAvailable()) return false;
    if (platform !== "linux") return true;
    const backend = storage.getSelectedStorageBackend?.();
    return backend === "gnome_libsecret" || backend?.startsWith("kwallet") === true;
  } catch {
    return false;
  }
}

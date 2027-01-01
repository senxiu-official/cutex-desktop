import { describe, expect, it, vi } from "vitest";
import { systemKeyringAvailable } from "../src/main/systemKeyring";

vi.mock("electron", () => ({ safeStorage: {} }));

describe("system keyring availability", () => {
  it.each(["basic_text", "unknown", undefined])("refuses the Linux backend %s", backend => {
    expect(systemKeyringAvailable({
      isEncryptionAvailable: () => true,
      getSelectedStorageBackend: () => backend,
    }, "linux")).toBe(false);
  });

  it.each(["gnome_libsecret", "kwallet", "kwallet5", "kwallet6"])("accepts the Linux backend %s", backend => {
    expect(systemKeyringAvailable({
      isEncryptionAvailable: () => true,
      getSelectedStorageBackend: () => backend,
    }, "linux")).toBe(true);
  });

  it("fails closed on probe exceptions and asks again when storage recovers", () => {
    const unavailable = () => { throw new Error("synthetic keyring exception"); };
    const storage = {
      isEncryptionAvailable: vi.fn(() => true).mockImplementationOnce(unavailable),
      getSelectedStorageBackend: vi.fn(() => "gnome_libsecret").mockImplementationOnce(unavailable),
    };
    expect(systemKeyringAvailable(storage, "linux")).toBe(false);
    expect(storage.getSelectedStorageBackend).not.toHaveBeenCalled();
    expect(systemKeyringAvailable(storage, "linux")).toBe(false);
    expect(systemKeyringAvailable(storage, "linux")).toBe(true);
    expect(systemKeyringAvailable({ isEncryptionAvailable: () => true }, "linux")).toBe(false);
  });

  it.each(["darwin", "win32"] as const)("uses the OS encryption check on %s", platform => {
    const getSelectedStorageBackend = vi.fn();
    expect(systemKeyringAvailable({ isEncryptionAvailable: () => true, getSelectedStorageBackend }, platform)).toBe(true);
    expect(systemKeyringAvailable({ isEncryptionAvailable: () => false, getSelectedStorageBackend }, platform)).toBe(false);
    expect(getSelectedStorageBackend).not.toHaveBeenCalled();
  });
});

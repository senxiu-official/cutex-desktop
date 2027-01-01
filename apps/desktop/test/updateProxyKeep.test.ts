// Owner Q16 ②: this desktop's update proxy keeps the manual URL (and its encrypted login) when switched
// to 不使用 / 跟随系统, so switching back to 手动 restores it (main/shell.ts setUpdateProxy).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => ({
  available: true,
  backend: "gnome_libsecret" as string | undefined,
  prefs: "",
  encrypt: vi.fn((text: string) => Buffer.from(`enc:${text}`)),
  decrypt: vi.fn((bytes: Buffer) => bytes.toString().slice(4)),
  write: vi.fn(async (_path: string, _body: string) => {}),
  rename: vi.fn(async () => {}),
}));

vi.mock("electron", () => ({
  app: { on: () => {}, getPath: () => "/nonexistent-cutex-test", getLocale: () => "en" },
  BrowserWindow: class {},
  dialog: {},
  Menu: { buildFromTemplate: () => ({}) },
  nativeImage: { createEmpty: () => ({}), createFromBuffer: () => ({}) },
  Notification: { isSupported: () => false },
  powerMonitor: { on: () => {} },
  safeStorage: {
    isEncryptionAvailable: () => storage.available,
    getSelectedStorageBackend: () => storage.backend,
    encryptString: storage.encrypt,
    decryptString: storage.decrypt,
  },
  Tray: class {},
}));
vi.mock("node:fs", async (original) => ({ ...(await original<object>()), readFileSync: () => storage.prefs }));
vi.mock("node:fs/promises", async (original) => ({ ...(await original<object>()), writeFile: storage.write, rename: storage.rename }));
vi.mock("node:os", async (original) => ({ ...(await original<object>()), userInfo: () => ({ username: "fixture-owner" }) }));

const { DesktopShell } = await import("../src/main/shell");
const shell = () => new DesktopShell(() => null, () => {}, () => {});
const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
function setPlatform(value: string): void {
  Object.defineProperty(process, "platform", { ...platform, value });
}

beforeEach(() => {
  vi.clearAllMocks();
  setPlatform("linux");
  storage.available = true;
  storage.backend = "gnome_libsecret";
  storage.prefs = JSON.stringify({ multiWindowMigrated: true });
});
afterEach(() => {
  Object.defineProperty(process, "platform", platform);
});

const manual = { mode: "manual", url: "http://fixture-proxy.invalid:3128", hasCredentials: true } as const;
const login = { username: "fixture-user", password: "fixture-password" };
const storedAuth = Buffer.from(`enc:${JSON.stringify(login)}`).toString("base64");
const replacement = { mode: "manual", url: "http://fixture-next:fixture-secret@next-proxy.invalid:8080" } as const;
const noKeyring = /^noKeyring: proxy credentials need the system keyring$/;

function shellWithSavedProxy() {
  storage.prefs = JSON.stringify({ multiWindowMigrated: true, updateProxy: manual, updateProxyAuth: storedAuth });
  return shell();
}

describe("update proxy keeps the manual URL", () => {
  it("none and system keep URL + login; manual restores it and the login", async () => {
    const s = shell();
    await s.setUpdateProxy({ mode: "manual", url: "http://alice:pw@10.0.0.2:3128" });
    expect(s.state().prefs.updateProxy).toEqual({ mode: "manual", url: "http://10.0.0.2:3128", hasCredentials: true });
    await s.setUpdateProxy({ mode: "none" });
    expect(s.state().prefs.updateProxy).toEqual({ mode: "none", url: "http://10.0.0.2:3128", hasCredentials: true });
    expect(s.updateProxyConfig()).toEqual({ mode: "none" });
    await s.setUpdateProxy({ mode: "system" });
    expect(s.state().prefs.updateProxy).toEqual({ mode: "system", url: "http://10.0.0.2:3128", hasCredentials: true });
    expect(s.updateProxyConfig()).toEqual({ mode: "system" });
    // Back to manual from the shown (credential-free) URL, or with no URL at all: the login comes back.
    await s.setUpdateProxy({ mode: "manual", url: "http://10.0.0.2:3128" });
    expect(s.updateProxyConfig()).toMatchObject({ mode: "manual", server: { host: "10.0.0.2", port: 3128, auth: { username: "alice", password: "pw" } } });
    await s.setUpdateProxy({ mode: "none" });
    await s.setUpdateProxy({ mode: "manual" });
    expect(s.updateProxyConfig()).toMatchObject({ mode: "manual", server: { auth: { username: "alice" } } });
    // Another URL drops the old login.
    await s.setUpdateProxy({ mode: "manual", url: "http://10.0.0.3:8080" });
    expect(s.state().prefs.updateProxy).toEqual({ mode: "manual", url: "http://10.0.0.3:8080" });
    await vi.waitFor(() => expect(storage.rename).toHaveBeenCalledTimes(7));
  });
  it("system without a manual URL stores nothing", async () => {
    const s = shell();
    await s.setUpdateProxy({ mode: "none" });
    expect(s.state().prefs.updateProxy).toEqual({ mode: "none" });
    await s.setUpdateProxy({ mode: "system" });
    expect(s.state().prefs.updateProxy).toBeUndefined();
    await vi.waitFor(() => expect(storage.rename).toHaveBeenCalledTimes(2));
  });

  it("waits for the shared session to reconfigure before reporting that the proxy changed", async () => {
    const s = shellWithSavedProxy();
    let applied!: () => void;
    const applying = new Promise<void>(resolve => { applied = resolve; });
    s.onUpdateProxyChanged = () => applying;
    const completed = vi.fn();
    const saved = s.setUpdateProxy({ mode: "none" }).then(completed);
    expect(s.updateProxyConfig()).toEqual({ mode: "none" });
    await Promise.resolve();
    expect(completed).not.toHaveBeenCalled();
    applied();
    await saved;
    expect(completed).toHaveBeenCalledWith(expect.objectContaining({ prefs: expect.objectContaining({ updateProxy: expect.objectContaining({ mode: "none" }) }) }));
  });

  it("propagates a shared session reset failure to the settings caller", async () => {
    const s = shellWithSavedProxy();
    const failure = new Error("the update proxy could not be applied");
    s.onUpdateProxyChanged = () => Promise.reject(failure);
    await expect(s.setUpdateProxy({ mode: "none" })).rejects.toBe(failure);
  });
});

describe("update proxy system keyring", () => {
  it.each([
    { backend: "basic_text", available: true },
    { backend: "unknown", available: true },
    { backend: undefined, available: true },
    { backend: "gnome_libsecret", available: false },
  ])("refuses to read or replace credentials with storage $backend (available: $available)", async ({ backend, available }) => {
    storage.backend = backend;
    storage.available = available;
    const s = shellWithSavedProxy();
    s.onUpdateProxyChanged = vi.fn();
    expect(s.updateProxyConfig()).toEqual({
      mode: "manual",
      rules: manual.url,
      server: { scheme: "http", host: "fixture-proxy.invalid", port: 3128 },
    });
    await expect(s.setUpdateProxy(replacement)).rejects.toThrow(noKeyring);
    expect(s.state().prefs.updateProxy).toEqual(manual);
    expect(s.state().prefs).not.toHaveProperty("updateProxyAuth");
    expect(s.onUpdateProxyChanged).not.toHaveBeenCalled();
    expect(storage.encrypt).not.toHaveBeenCalled();
    expect(storage.decrypt).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(storage.write).not.toHaveBeenCalled();
  });

  it("retains the manual address and encrypted login when switching modes with the keyring unavailable", async () => {
    const s = shellWithSavedProxy();
    storage.backend = "basic_text";
    expect((await s.setUpdateProxy({ mode: "none" })).prefs.updateProxy).toEqual({ ...manual, mode: "none" });
    expect((await s.setUpdateProxy({ mode: "system" })).prefs.updateProxy).toEqual({ ...manual, mode: "system" });
    expect((await s.setUpdateProxy({ mode: "manual", url: manual.url })).prefs.updateProxy).toEqual(manual);
    expect(s.updateProxyConfig()).not.toHaveProperty("server.auth");
    expect(storage.decrypt).not.toHaveBeenCalled();
    expect(storage.encrypt).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(storage.rename).toHaveBeenCalledTimes(3));
    for (const [, body] of storage.write.mock.calls) {
      expect(JSON.parse(body)).toMatchObject({ updateProxyAuth: storedAuth });
      expect(body).not.toContain(login.password);
    }

    storage.backend = "kwallet6";
    expect(s.updateProxyConfig()).toHaveProperty("server.auth", login);
  });

  it("returns a fixed error and retains the old login if encryption throws", async () => {
    const s = shellWithSavedProxy();
    const changed = vi.fn();
    s.onUpdateProxyChanged = changed;
    storage.encrypt.mockImplementationOnce((text) => { throw new Error(text); });
    await expect(s.setUpdateProxy(replacement)).rejects.toThrow(noKeyring);
    expect(s.state().prefs.updateProxy).toEqual(manual);
    expect(s.state().prefs).not.toHaveProperty("updateProxyAuth");
    expect(s.updateProxyConfig()).toHaveProperty("server.auth", login);
    expect(changed).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(storage.write).not.toHaveBeenCalled();
  });

  it("keeps the route and retries the saved blob on the next read if decryption throws", () => {
    const s = shellWithSavedProxy();
    storage.decrypt.mockImplementationOnce(() => { throw new Error(login.password); });
    const unreadable = s.updateProxyConfig();
    expect(unreadable).toMatchObject({ mode: "manual", rules: manual.url });
    expect(unreadable).not.toHaveProperty("server.auth");
    expect(s.state().prefs.updateProxy).toEqual(manual);
    expect(s.updateProxyConfig()).toHaveProperty("server.auth", login);
    expect(storage.write).not.toHaveBeenCalled();
  });

  it.each(["win32", "darwin"])("uses OS encryption availability on %s", async (targetPlatform) => {
    setPlatform(targetPlatform);
    storage.backend = undefined;
    const s = shellWithSavedProxy();
    expect(s.updateProxyConfig()).toHaveProperty("server.auth", login);
    expect((await s.setUpdateProxy(replacement)).prefs.updateProxy).toEqual({
      mode: "manual", url: "http://next-proxy.invalid:8080", hasCredentials: true,
    });
    expect(s.updateProxyConfig()).toHaveProperty("server.auth", { username: "fixture-next", password: "fixture-secret" });
    await vi.waitFor(() => expect(storage.rename).toHaveBeenCalledTimes(1));
    expect(storage.write.mock.lastCall?.[1]).not.toContain("fixture-secret");
  });
});

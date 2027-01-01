import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CutexClient } from "@cutex-desktop/cutex-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WhatsAppObserver } from "../src/main/browser/whatsAppObserver";

const storage = vi.hoisted(() => ({
  backend: "gnome_libsecret",
  encrypt: vi.fn((token: string) => Buffer.from(token.endsWith("b") ? "fixture-sealed-new" : "fixture-sealed-old")),
  decrypt: vi.fn((_data: Buffer) => ""),
}));
vi.mock("electron", () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => storage.backend,
    encryptString: storage.encrypt,
    decryptString: storage.decrypt,
  },
}));

const HOST = "local";
const TAB = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const REPLACEMENT = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SERVICE = "/v2/services/whatsapp";
const SETTINGS = `${SERVICE}/notification-settings`;
const ISSUE = `${SERVICE}/notification-credential`;
const OLD = `ctsvc1_${"a".repeat(43)}`;
const NEW = `ctsvc1_${"b".repeat(43)}`;
const OLD_CIPHER = Buffer.from("fixture-sealed-old").toString("base64");
const NEW_CIPHER = Buffer.from("fixture-sealed-new").toString("base64");
const paths: string[] = [];

beforeEach(() => {
  storage.backend = "gnome_libsecret";
  storage.encrypt.mockClear();
  storage.decrypt.mockReset().mockImplementation(data => data.toString() === "fixture-sealed-old" ? OLD : "");
});
afterEach(() => {
  for (const path of paths.splice(0)) rmSync(path, { recursive: true, force: true });
});

function fixture({ hasTab = true, configured = true } = {}) {
  const userData = mkdtempSync(join(tmpdir(), "wa-credential-fixture-"));
  paths.push(userData);
  const file = join(userData, "whatsapp-observer.json");
  const initial = JSON.stringify({
    version: 1, hostId: HOST, tabKey: TAB, enabled: true, linked: true, preview: false, credential: OLD_CIPHER,
  });
  writeFileSync(file, initial);
  const request = vi.fn(async (method: string, route: string): Promise<unknown> => {
    if (method === "GET" && route === SERVICE) return { service: { runtime: "integration" } };
    if (method === "GET" && route === SETTINGS) return { credentialConfigured: configured, settings: {} };
    if (method === "POST" && route === ISSUE) return { token: NEW };
    if (method === "PUT" && route === SETTINGS) return {};
    throw new Error("unexpected fixture request");
  });
  const fetchRaw = vi.fn(async () => new Response(null, { status: 202 }));
  let total = 2;
  const sample = vi.fn(async () => ({ state: "ready", total, rows: [] }));
  const source = vi.fn(() => ({
    guest: { getURL: () => "https://web.whatsapp.com/", executeJavaScriptInIsolatedWorld: sample },
    current: () => true,
    reading: () => false,
  }));
  const client = { request, fetchRaw, url: (route: string) => `http://127.0.0.1:1${route}` } as unknown as CutexClient;
  const observer = new WhatsAppObserver({ userData, hasTab: () => hasTab, source, client: () => client, locale: () => "en" });
  return {
    observer, file, initial, request, fetchRaw, sample,
    setUnread: (n: number) => { total = n; },
    configure: (tab = TAB) => observer.configure(HOST, tab, true, true, () => {}),
  };
}

describe("WhatsApp notification credential storage", () => {
  it.runIf(process.platform === "linux").each(["basic_text", "unknown"])(
    "does not touch the observer or service on the %s backend and resumes with the old ciphertext after recovery",
    async backend => {
      const f = fixture();
      const start = Date.now();
      storage.backend = backend;
      await expect(f.configure()).rejects.toThrow(/^whatsapp_secure_storage_unavailable$/);
      expect(f.request).not.toHaveBeenCalled();
      expect(f.observer.view(HOST)).toMatchObject({ enabled: true, status: "credential", credentialProblem: "keyring_unavailable" });
      f.observer.tick(start);
      expect(f.sample).not.toHaveBeenCalled();
      expect(storage.decrypt).not.toHaveBeenCalled();
      expect(storage.encrypt).not.toHaveBeenCalled();
      expect(readFileSync(f.file, "utf8")).toBe(f.initial);

      storage.backend = "kwallet6";
      for (const elapsed of [10_000, 20_000, 30_000]) {
        if (elapsed === 30_000) f.setUnread(3);
        f.observer.tick(start + elapsed);
        await new Promise<void>(resolve => setImmediate(resolve));
      }
      expect(f.fetchRaw).toHaveBeenCalledWith(`http://127.0.0.1:1${SERVICE}/notifications`,
        expect.objectContaining({ headers: expect.objectContaining({ Authorization: `Bearer ${OLD}` }) }));
      expect(f.observer.view(HOST).status).toBe("ready");
      expect(f.observer.view(HOST)).not.toHaveProperty("credentialProblem");
      expect(f.request).not.toHaveBeenCalled();
      expect(readFileSync(f.file, "utf8")).toBe(f.initial);
    },
  );

  it.runIf(process.platform === "linux")("keeps the prior binding if the keyring drops while issuance is pending", async () => {
    const f = fixture({ hasTab: false });
    let announceIssuance!: () => void;
    const issuing = new Promise<void>(resolve => { announceIssuance = resolve; });
    let finishIssuance!: (value: unknown) => void;
    const issued = new Promise<unknown>(resolve => { finishIssuance = resolve; });
    f.request.mockImplementationOnce(async () => ({ service: { runtime: "integration" } }))
      .mockImplementationOnce(async () => ({ credentialConfigured: true, settings: {} }))
      .mockImplementationOnce(() => { announceIssuance(); return issued; });
    const configure = f.configure(REPLACEMENT);
    const rejected = expect(configure).rejects.toThrow(/^whatsapp_secure_storage_unavailable$/);
    await issuing;
    expect(f.observer.protected(HOST, REPLACEMENT)).toBe(true);
    expect(f.observer.observing(HOST, REPLACEMENT)).toBe(false);
    expect(readFileSync(f.file, "utf8")).toBe(f.initial);

    storage.backend = "basic_text";
    finishIssuance({ token: NEW });
    await rejected;
    expect(f.observer.protected(HOST, REPLACEMENT)).toBe(false);
    expect(f.observer.view(HOST)).toMatchObject({ tabKey: TAB, enabled: true, status: "credential", credentialProblem: "keyring_unavailable" });
    expect(f.request).not.toHaveBeenCalledWith("PUT", SETTINGS, expect.anything());
    expect(storage.encrypt).not.toHaveBeenCalled();
    expect(readFileSync(f.file, "utf8")).toBe(f.initial);

    storage.backend = "gnome_libsecret";
    expect(f.observer.view(HOST).status).toBe("credential");
    expect(f.observer.view(HOST)).not.toHaveProperty("credentialProblem");
    await expect(f.configure(REPLACEMENT)).resolves.toMatchObject({ tabKey: REPLACEMENT, enabled: true, status: "waiting" });
    expect(JSON.parse(readFileSync(f.file, "utf8"))).toMatchObject({ tabKey: REPLACEMENT, credential: NEW_CIPHER });
  });

  it("drops sensitive transport and keyring errors while retaining the previous file", async () => {
    const f = fixture({ configured: false });
    f.request.mockImplementationOnce(async () => ({ service: { runtime: "integration" } }))
      .mockImplementationOnce(async () => ({ credentialConfigured: false, settings: {} }))
      .mockImplementationOnce(async () => { throw new Error(NEW); });
    await expect(f.configure()).rejects.toThrow(/^whatsapp_service_credential_unavailable$/);
    expect(readFileSync(f.file, "utf8")).toBe(f.initial);
    storage.encrypt.mockImplementationOnce(() => { throw new Error(NEW); });
    await expect(f.configure()).rejects.toThrow(/^whatsapp_secure_storage_unavailable$/);
    expect(readFileSync(f.file, "utf8")).toBe(f.initial);
    expect(f.observer.view(HOST)).toMatchObject({ tabKey: TAB, status: "credential" });
  });

  it("keeps the service-registration fallback and hides failed settings responses", async () => {
    const f = fixture();
    f.request.mockImplementationOnce(async () => { throw Object.assign(new Error(NEW), { status: 404 }); })
      .mockResolvedValueOnce({ service: { runtime: "integration" } })
      .mockResolvedValueOnce({ credentialConfigured: true, settings: {} })
      .mockRejectedValueOnce(new Error(NEW));
    await expect(f.configure()).rejects.toThrow(/^whatsapp_service_unavailable$/);
    expect(f.request).toHaveBeenCalledWith("POST", "/v2/services", expect.anything());
    expect(readFileSync(f.file, "utf8")).toBe(f.initial);
  });
});

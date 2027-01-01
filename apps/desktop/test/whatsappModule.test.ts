// WhatsApp as its own module (owner 2026-11-26): default off; 服务通知 says nothing about WhatsApp; main keeps and
// obeys its own copy of the switch (no script, no polling, no owner-only hold while off; binding kept); one-time
// migration for installs whose watch was already on; a clicked notice opens through the module's opener.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { whatsAppError, whatsAppErrorText, whatsAppState } from "../src/renderer/src/modules/whatsapp/model";

vi.mock("electron", () => ({ safeStorage: { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => "gnome_libsecret" } }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));

const { WhatsAppObserver } = await import("../src/main/browser/whatsAppObserver");
const { parseBrowserRequest, createBrowserChannel } = await import("../src/main/browser/channel");
const { syncWhatsAppModule, WHATSAPP_MIGRATION_MARKER } = await import("../src/renderer/src/modules/whatsappSync");
const { MODULES } = await import("../src/renderer/src/modules/registry");
const { zhCN: snZh } = await import("../src/renderer/src/modules/service-notify/i18n");
const { en: snEn } = await import("../src/renderer/src/modules/service-notify/i18n.en");
const { zhHantCN } = await import("../src/renderer/src/i18n/zh-Hant-CN");
const snHant = { "zh-Hant-CN": Object.fromEntries(Object.entries(zhHantCN).filter(([k]) => k.startsWith("service-notify."))) };
const { registerServiceOpener } = await import("../src/renderer/src/lib/serviceOpeners");
const { openServiceNotification } = await import("../src/renderer/src/modules/service-notify/open");

const TAB = "00000000-0000-4000-8000-00000000aaaa";
const dirs: string[] = [];
const userData = () => {
  const dir = mkdtempSync(join(tmpdir(), "wa-module-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

const binding = (enabled: boolean) => JSON.stringify({ version: 1, hostId: "local", tabKey: TAB, enabled, linked: true, preview: false, credential: "c2VjcmV0" });
function observer(dir: string) {
  const source = vi.fn(() => null);
  const o = new WhatsAppObserver({ userData: dir, hasTab: () => true, source, client: () => null, locale: () => "zh-CN" });
  return { o, source };
}
const moduleFile = (dir: string) => JSON.parse(readFileSync(join(dir, "whatsapp-module.json"), "utf8")) as { version: number; enabled: boolean };

describe("main: the WhatsApp module switch", () => {
  it("migrates once: an install with the watch on starts on; without a binding (or with it off) off", () => {
    const on = userData();
    writeFileSync(join(on, "whatsapp-observer.json"), binding(true));
    expect(observer(on).o.moduleEnabled()).toBe(true);
    expect(moduleFile(on)).toEqual({ version: 1, enabled: true });
    const none = userData();
    expect(observer(none).o.moduleEnabled()).toBe(false);
    expect(moduleFile(none).enabled).toBe(false);
    const paused = userData();
    writeFileSync(join(paused, "whatsapp-observer.json"), binding(false));
    expect(observer(paused).o.moduleEnabled()).toBe(false);
    // The saved switch wins over the binding afterwards (main decides from its own file).
    writeFileSync(join(on, "whatsapp-module.json"), JSON.stringify({ version: 1, enabled: false }));
    expect(observer(on).o.moduleEnabled()).toBe(false);
  });

  it("off: nothing runs or polls, the tab is not owner-only, settings are refused; the binding stays", async () => {
    const dir = userData();
    writeFileSync(join(dir, "whatsapp-observer.json"), binding(true));
    const { o, source } = observer(dir);
    expect(o.protected("local", TAB)).toBe(true);
    o.tick(Date.now());
    expect(source).toHaveBeenCalledTimes(1);
    expect(o.setModuleEnabled(false)).toEqual({ enabled: false });
    expect(moduleFile(dir).enabled).toBe(false);
    expect(o.protected("local", TAB)).toBe(false);
    expect(o.observing("local", TAB)).toBe(false);
    o.tick(Date.now() + 60_000);
    expect(source).toHaveBeenCalledTimes(1);
    await expect(o.configure("local", TAB, true, false, () => {})).rejects.toThrow("whatsapp_module_off");
    expect(() => o.unbind("local", TAB)).toThrow("whatsapp_module_off");
    // Closing the tab while off keeps the owner's binding (and its credential) for later.
    o.retire("local", TAB);
    expect(JSON.parse(readFileSync(join(dir, "whatsapp-observer.json"), "utf8"))).toMatchObject({ tabKey: TAB, credential: "c2VjcmV0" });
    // On again: held and polled again.
    o.setModuleEnabled(true);
    expect(o.protected("local", TAB)).toBe(true);
    o.tick(Date.now() + 120_000);
    expect(source).toHaveBeenCalledTimes(2);
  });

  it("channel: whatsAppModule reads or sets, host-independent; anything else refused", async () => {
    expect(parseBrowserRequest({ op: "whatsAppModule" })).toEqual({ op: "whatsAppModule" });
    expect(parseBrowserRequest({ op: "whatsAppModule", enabled: false })).toEqual({ op: "whatsAppModule", enabled: false });
    expect(() => parseBrowserRequest({ op: "whatsAppModule", enabled: "yes" })).toThrow();
    expect(() => parseBrowserRequest({ op: "whatsAppModule", enabled: true, tabKey: TAB })).toThrow();
    const whatsAppModule = vi.fn((enabled?: boolean) => ({ enabled: enabled ?? true }));
    const execute = vi.fn();
    const handle = createBrowserChannel<object, { generation: number }>({ isAppSender: () => true, isEnabled: () => false, getHosts: () => null, setEnabled: () => {}, whatsAppModule, execute });
    await expect(handle({}, { op: "whatsAppModule", enabled: false }, null)).resolves.toEqual({ enabled: false });
    expect(whatsAppModule).toHaveBeenCalledWith(false);
    expect(execute).not.toHaveBeenCalled();
  });
});

describe("renderer: module and migration", () => {
  it("uses the keyring reason when present and keeps the credential state for older hosts", () => {
    const legacy = { tabKey: TAB, enabled: true, preview: false, linked: true, status: "credential" } as const;
    expect(whatsAppState(legacy)).toBe("credential");
    expect(whatsAppState({ ...legacy, credentialProblem: "keyring_unavailable" })).toBe("keyring");
    expect(whatsAppState({ ...legacy, enabled: false, credentialProblem: "keyring_unavailable" })).toBe("disabled");
  });

  it("maps current and legacy WhatsApp errors without exposing raw details", () => {
    expect(whatsAppError(new Error("Error invoking remote method 'browser': Error: whatsapp_secure_storage_unavailable")))
      .toEqual({ key: "credential.keyringUnavailable" });
    expect(whatsAppError(new Error("409 whatsapp_tab_bound: synthetic detail"))).toEqual({ key: "whatsapp.error.differentTab" });
    expect(whatsAppError("whatsapp_service_credential_unavailable")).toEqual({ key: "whatsapp.error.credential" });
    expect(whatsAppError(new Error("503 whatsapp_future_code: synthetic detail")))
      .toEqual({ key: "whatsapp.error.other", code: "whatsapp_future_code" });
    expect(whatsAppError("credentials_unavailable")).toEqual({ key: "whatsapp.error.other", code: "credentials_unavailable" });
    expect(whatsAppError({ code: "future.reason-v2:paused", message: "synthetic detail" }))
      .toEqual({ key: "whatsapp.error.other", code: "future.reason-v2:paused" });
    expect(whatsAppError(new Error("synthetic detail: whatsapp_module_off"))).toEqual({ key: "whatsapp.error.other" });
    expect(whatsAppError(new Error("whatsapp/invalid: synthetic detail"))).toEqual({ key: "whatsapp.error.other" });
    expect(whatsAppError({ code: "raw private detail", message: "whatsapp_valid: synthetic detail" }))
      .toEqual({ key: "whatsapp.error.other" });
    expect(whatsAppError(`whatsapp_${"a".repeat(65)}`)).toEqual({ key: "whatsapp.error.other" });
  });

  it("formats only validated unknown codes beside the common error words", () => {
    const t = (key: string, vars?: Record<string, string | number>) =>
      key === "unknownCode.with" ? `${vars?.words} (${vars?.code})` : key;
    expect(whatsAppErrorText(whatsAppError("whatsapp_future_code: synthetic detail"), t, "linux"))
      .toBe("whatsapp.error.other (whatsapp_future_code)");
    expect(whatsAppErrorText(whatsAppError("whatsapp_service_unavailable: synthetic detail"), t, "linux"))
      .toBe("whatsapp.error.service");
    expect(whatsAppErrorText(whatsAppError("whatsapp_secure_storage_unavailable: synthetic detail"), t, "darwin"))
      .toBe("credential.keyringUnavailable.mac whatsapp.detail.keyring");
    expect(whatsAppErrorText(whatsAppError("whatsapp/invalid: synthetic detail"), t, "linux"))
      .toBe("whatsapp.error.other");
  });

  it("whatsapp is a built-in module, default off, with its own settings page under 通知", () => {
    const wa = MODULES.find((m) => m.id === "whatsapp")!;
    expect(wa.defaultEnabled).toBe(false);
    expect(wa.contributes?.["settings.page"]?.[0]).toMatchObject({ page: "whatsapp", navParent: "notifications", source: "local" });
  });

  it("while it runs it has a Shelf tile after 百度网盘 (content), only where this desktop has the watcher; it goes when the module stops", async () => {
    const { useShelfActions, shownShelfActions } = await import("../src/renderer/src/lib/shelfActions");
    const wa = MODULES.find((m) => m.id === "whatsapp")!;
    const ctrl = new AbortController();
    await wa.activate!({ signal: ctrl.signal } as never);
    const tile = useShelfActions.getState().actions.find((a) => a.id === "whatsapp.open");
    expect(tile).toMatchObject({ titleKey: "whatsapp.title", category: "content", order: 470 });
    // One icon for the settings page, the Shelf entry and WhatsApp's own page (bubble with a handset, owner 2026-12-04),
    // not the bubble 侧边对话 uses (owner 2026-12-02).
    const { MessageCircle } = await import("lucide-react");
    const { ICONS } = await import("@cutex-desktop/ui-icons");
    expect(tile!.Icon).toBe(ICONS.chatApp);
    expect(wa.contributes?.["settings.page"]?.[0]?.icon).toBe(ICONS.chatApp);
    expect(wa.contributes?.["side.component"]?.[0]?.icon).toBe(ICONS.chatApp);
    expect(tile!.Icon).not.toBe(MessageCircle);
    const pan = MODULES.find((m) => m.id === "baidu-pan")!.contributes?.["side.component"]?.[0];
    expect(tile!.order).toBeGreaterThan(pan!.launcher!.order);
    // No browser bridge here (an older main / no browser): no tile.
    expect(shownShelfActions(useShelfActions.getState().actions).map((a) => a.id)).not.toContain("whatsapp.open");
    ctrl.abort();
    expect(useShelfActions.getState().actions.find((a) => a.id === "whatsapp.open")).toBeUndefined();
  });

  it("服务通知 does not mention WhatsApp (copy, keywords, sections)", () => {
    for (const dict of [snZh, snEn, snHant["zh-Hant-CN"]] as Record<string, string>[]) {
      expect(Object.keys(dict).filter((k) => k.startsWith("service-notify.whatsapp."))).toEqual([]);
      const mentions = Object.entries(dict).filter(([k, v]) => /whatsapp/i.test(v) && k !== "service-notify.settings.retainWhatsApp");
      expect(mentions).toEqual([]);
    }
    const sn = MODULES.find((m) => m.id === "service-notify")!;
    expect(JSON.stringify(sn.contributes, (_k, v) => (typeof v === "function" ? undefined : v))).not.toMatch(/whatsapp/i);
  });

  const store = (record?: object) => {
    const m = new Map<string, string>();
    if (record) m.set("cutex-desktop.modules", JSON.stringify(record));
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
  };
  const host = (on = false) => {
    const listeners = new Set<() => void>();
    const h = {
      on,
      isEnabled: () => h.on,
      setEnabled: vi.fn(async (_id: string, v: boolean) => { h.on = v; listeners.forEach((l) => l()); }),
      subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    };
    return h;
  };

  it("migration: main on + no saved choice → the module turns on, once; then main follows every change", async () => {
    const s = store({ v: 1, enabled: {} });
    const h = host();
    const calls: (boolean | undefined)[] = [];
    const browser = { whatsAppModule: vi.fn(async (enabled?: boolean) => { calls.push(enabled); return { enabled: enabled ?? true }; }) };
    const off = await syncWhatsAppModule(h, s, browser);
    expect(h.setEnabled).toHaveBeenCalledWith("whatsapp", true);
    expect(s.m.get(WHATSAPP_MIGRATION_MARKER)).toBe("1");
    expect(calls).toEqual([undefined, true]);
    await h.setEnabled("whatsapp", false);
    expect(calls.at(-1)).toBe(false);
    off();
    // The next start: no second read for migration; main simply gets the current state.
    calls.length = 0;
    await syncWhatsAppModule(h, s, browser);
    expect(calls).toEqual([false]);
  });

  it("migration: an explicit choice (or main off) is never overridden; default off is sent to main", async () => {
    const h = host();
    const browser = { whatsAppModule: vi.fn(async (enabled?: boolean) => ({ enabled: enabled ?? true })) };
    await syncWhatsAppModule(h, store({ v: 1, enabled: { whatsapp: false } }), browser);
    expect(h.setEnabled).not.toHaveBeenCalled();
    expect(browser.whatsAppModule).toHaveBeenLastCalledWith(false);
    const h2 = host();
    const offMain = { whatsAppModule: vi.fn(async (enabled?: boolean) => ({ enabled: enabled ?? false })) };
    await syncWhatsAppModule(h2, store(), offMain);
    expect(h2.setEnabled).not.toHaveBeenCalled();
    // An older desktop main without the call: nothing happens.
    await expect(syncWhatsAppModule(host(), store(), {})).resolves.toBeTypeOf("function");
  });

  it("a clicked notice opens through the registered opener on this desktop only", async () => {
    const side = { open: vi.fn() };
    const opener = vi.fn(async () => true);
    const off = registerServiceOpener("whatsapp", opener);
    await expect(openServiceNotification({ hostId: "local", slug: "whatsapp", id: "x" } as never, side as never)).resolves.toBe("opener");
    expect(opener).toHaveBeenCalledTimes(1);
    off();
  });
});

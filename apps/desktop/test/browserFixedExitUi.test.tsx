// @vitest-environment jsdom
// 固定出口 (owner 2026-12-15, contract .claude/reports/fingerprint-egress-ui-contract-20261215.md): the renderer keeps the
// newest snapshot, hides everything without `egress` or for an identity main does not list, never asks for credentials
// in a field, and shows codes it does not know. Against the browser module's in-memory mock bridge.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserIdentityEgressState } from "../src/shared/browserEgress";
import type { ProfileDetail } from "../src/shared/ipc";

vi.mock("../src/renderer/src/i18n", () => ({
  useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, string | number>) => (vars ? `${key}(${Object.values(vars).join(",")})` : key) }),
  translate: (key: string) => key,
}));

// The fixed-exit component also links to the other settings pages present in this installation.
vi.mock("../src/renderer/src/modules/react", () => ({ useSlot: () => [] }));

const { mockBrowserIdentities } = await import("../src/renderer/src/modules/browser/mock");
const { watchBrowserIdentities } = await import("../src/renderer/src/modules/browser/identities");
const { acceptEgressState, endpointProblem, egressRequest, useBrowserEgress } = await import("../src/renderer/src/modules/browser/egress");
const { BrowserEgressExitsSection, IdentityEgressSection } = await import("../src/renderer/src/modules/browser/IdentityEgress");
const { ProfileIsolation } = await import("../src/renderer/src/components/settings/ProfileIsolation");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
type Bridge = ReturnType<typeof mockBrowserIdentities>;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let ids: Bridge;
let unwatch: () => void;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const install = (bridge: unknown) => { (window as { __cutexPreviewBrowserIdentities?: unknown }).__cutexPreviewBrowserIdentities = bridge; };
const WORK_EXIT = "exit-3f9a0c51e27b44d819a6c3725e0b8fd1";
const SOCKS_EXIT = "exit-264c9eb70358aae4611df289c5376b0e";

beforeEach(() => {
  ids = mockBrowserIdentities();
  install(ids);
  useBrowserEgress.setState({ supported: false, state: null, failed: null, error: null });
  unwatch = watchBrowserIdentities();
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
});
afterEach(() => { act(() => root.unmount()); div.remove(); unwatch(); install(undefined); vi.useRealTimers(); });

const type = async (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const enter = async (input: HTMLInputElement) => act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
const button = (text: string) => [...div.querySelectorAll("button")].find((b) => b.textContent === text) as HTMLButtonElement | undefined;
const SECRET = "zz-synthetic-secret-91";
const snapshot = (sequence: number): BrowserIdentityEgressState => ({ sequence, exits: [], identities: {} });

describe("egress store", () => {
  it("keeps the newest sequence; an older answer never replaces a newer event", () => {
    acceptEgressState(snapshot(5));
    acceptEgressState(snapshot(3));
    expect(useBrowserEgress.getState().state?.sequence).toBe(5);
    acceptEgressState(snapshot(6));
    expect(useBrowserEgress.getState().state?.sequence).toBe(6);
  });

  it("keeps main's error code for the row that asked, unknown codes included", async () => {
    const egress = ids.egress!;
    install({ ...ids, egress: { ...egress, removeExit: async () => { throw new Error("Error invoking remote method 'browser:identities': Error: proxy_on_fire"); } } });
    expect(await egressRequest("exit:x", (e) => e.removeExit("x"))).toBe(false);
    expect(useBrowserEgress.getState().error).toEqual({ target: "exit:x", code: "proxy_on_fire" });
  });

  it("checks the address form before main does", () => {
    expect(endpointProblem("")).toBe("empty");
    expect(endpointProblem("http://user:pw@10.0.0.1:3128")).toBe("credentials");
    expect(endpointProblem("https://10.0.0.1:3128")).toBe("scheme");
    expect(endpointProblem("http://10.0.0.1")).toBe("format");
    expect(endpointProblem("socks5://proxy.example:70000")).toBe("format");
    expect(endpointProblem("http://203.0.113.24:3128")).toBeNull();
    expect(endpointProblem("socks5://[::1]:1080")).toBeNull();
  });
});

describe("设置 → 浏览器 → 固定出口", () => {
  it("lists exits with only whether credentials are saved; SOCKS5 import explains why it cannot", async () => {
    await act(async () => root.render(h(BrowserEgressExitsSection)));
    await flush();
    expect(div.querySelector(`[data-egress-exit="${WORK_EXIT}"] [data-egress-credentials]`)!.getAttribute("data-egress-credentials")).toBe("saved");
    expect(div.querySelector(`[data-egress-exit="${SOCKS_EXIT}"] [data-egress-credentials]`)!.getAttribute("data-egress-credentials")).toBe("socks");
    const socks = div.querySelector(`[data-egress-import="${SOCKS_EXIT}"]`) as HTMLButtonElement;
    expect(socks.getAttribute("aria-disabled")).toBe("true");
    expect(socks.getAttribute("data-disabled-reason")).toBe("browser.egress.exit.importSocks");
    // No field ever takes a user name or password.
    expect(div.querySelectorAll('input[type="password"]').length).toBe(0);
    await act(async () => socks.click());
    expect((await ids.egress!.state()).exits.find((x) => x.id === SOCKS_EXIT)!.hasCredentials).toBe(false);
  });

  it("drops an address with credentials from either field at once; never sends or shows it", async () => {
    const egress = ids.egress!;
    const sent: unknown[] = [];
    install({ ...ids, egress: { ...egress, saveExit: async (input: { id?: string; name: string; endpoint: string }) => { sent.push(input); return egress.saveExit(input); } } });
    await act(async () => root.render(h(BrowserEgressExitsSection)));
    await flush();
    await act(async () => button("browser.egress.exits.add")!.click());
    const [name, endpoint] = [...div.querySelectorAll('[data-egress-form="new"] input')] as HTMLInputElement[];
    // Pasted into the name (the field that has focus first), then Enter.
    await type(name!, `http://user:${SECRET}@203.0.113.9:3128`);
    await type(endpoint!, "http://10.0.0.3:8080");
    await enter(name!);
    expect(name!.value).toBe("");
    expect(div.querySelector("[data-egress-dropped]")).not.toBeNull();
    // Into the address: the same.
    await type(name!, "Lab");
    await type(endpoint!, `http://u:${SECRET}@10.0.0.3:8080`);
    await act(async () => (div.querySelector("[data-egress-save]") as HTMLButtonElement).click());
    expect(endpoint!.value).toBe("");
    expect(div.innerHTML).not.toContain(SECRET);
    expect(JSON.stringify(sent)).not.toContain(SECRET);
    expect(JSON.stringify(await egress.state())).not.toContain(SECRET);
    // A plain name with @ is fine.
    await type(name!, "Lab @ home");
    expect(name!.value).toBe("Lab @ home");
    await type(endpoint!, "http://10.0.0.3:8080");
    const save = div.querySelector("[data-egress-save]") as HTMLButtonElement;
    expect(save.getAttribute("aria-disabled")).toBeNull();
    await act(async () => save.click());
    await flush();
    expect((await ids.egress!.state()).exits.map((x) => x.endpoint)).toContain("http://10.0.0.3:8080");
    expect(div.querySelector('[data-egress-form="new"]')).toBeNull();
    expect(sent).toEqual([{ name: "Lab @ home", endpoint: "http://10.0.0.3:8080" }]);
  });

  it("the name follows main's limit (UTF-16 length 40): 41 letters or 21 emoji are refused on the button and Enter", async () => {
    await act(async () => root.render(h(BrowserEgressExitsSection)));
    await flush();
    await act(async () => button("browser.egress.exits.add")!.click());
    const [name, endpoint] = [...div.querySelectorAll('[data-egress-form="new"] input')] as HTMLInputElement[];
    await type(endpoint!, "http://10.0.0.3:8080");
    const save = () => div.querySelector("[data-egress-save]") as HTMLButtonElement;
    for (const value of ["a".repeat(41), "😀".repeat(21)]) {
      await type(name!, value);
      expect(save().getAttribute("data-disabled-reason")).toBe("browser.egress.form.nameLong(40)");
      await enter(name!);
      await flush();
      expect(div.querySelector('[data-egress-form="new"]')).not.toBeNull();
    }
    await type(name!, "a".repeat(40));
    expect(save().getAttribute("aria-disabled")).toBeNull();
  });

  it("a real address change on an exit with saved credentials asks once (button or Enter); an equivalent address does not", async () => {
    const egress = ids.egress!;
    await act(async () => root.render(h(BrowserEgressExitsSection)));
    await flush();
    const edit = () => [...div.querySelectorAll(`[data-egress-exit="${WORK_EXIT}"]`)].length ? [...div.querySelectorAll("button")].find((b) => b.textContent === "browser.egress.exit.edit")! : null;
    await act(async () => edit()!.click());
    const endpoint = div.querySelectorAll(`[data-egress-form="${WORK_EXIT}"] input`)[1] as HTMLInputElement;
    // Trailing slash: the same address for main, saved without a question, credentials kept.
    await type(endpoint, "http://203.0.113.24:3128/");
    expect(div.querySelector("[data-egress-endpoint-change]")).toBeNull();
    // A new port: first Enter only asks.
    await type(endpoint, "http://203.0.113.24:3129");
    expect(button("browser.egress.form.saveClear")).toBeDefined();
    await enter(endpoint);
    await flush();
    expect((await egress.state()).exits.find((x) => x.id === WORK_EXIT)!.endpoint).toBe("http://203.0.113.24:3128");
    expect(div.querySelector('[data-egress-save="confirm"]')).not.toBeNull();
    await act(async () => button("browser.egress.form.saveClearArmed")!.click());
    await flush();
    const after = (await egress.state()).exits.find((x) => x.id === WORK_EXIT)!;
    expect(after).toMatchObject({ endpoint: "http://203.0.113.24:3129", hasCredentials: false });
  });

  it("a held Enter (auto-repeat) never confirms: the confirmation takes a new press, in the name and the address", async () => {
    const egress = ids.egress!;
    await act(async () => root.render(h(BrowserEgressExitsSection)));
    await flush();
    await act(async () => [...div.querySelectorAll("button")].find((b) => b.textContent === "browser.egress.exit.edit")!.click());
    const [name, endpoint] = [...div.querySelectorAll(`[data-egress-form="${WORK_EXIT}"] input`)] as HTMLInputElement[];
    await type(endpoint!, "http://203.0.113.24:3129");
    const hold = async (input: HTMLInputElement) => {
      await enter(input);
      for (let i = 0; i < 5; i++) await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true })); });
      await flush();
    };
    let port = 3130;
    for (const input of [name!, endpoint!]) {
      await hold(input);
      expect(div.querySelector('[data-egress-save="confirm"]')).not.toBeNull();
      const kept = (await egress.state()).exits.find((x) => x.id === WORK_EXIT)!;
      expect(kept).toMatchObject({ endpoint: "http://203.0.113.24:3128", hasCredentials: true });
      // Back out of the confirmation (an edit resets it) before trying the other field.
      await type(endpoint!, `http://203.0.113.24:${port++}`);
      expect(div.querySelector('[data-egress-save="confirm"]')).toBeNull();
    }
    // A first press asks, a new press confirms.
    await enter(endpoint!);
    await enter(endpoint!);
    await flush();
    expect((await egress.state()).exits.find((x) => x.id === WORK_EXIT)).toMatchObject({ endpoint: "http://203.0.113.24:3131", hasCredentials: false });
  });

  it("an exit removed while its form is open leaves no stale form; 添加出口 comes back", async () => {
    await act(async () => root.render(h(BrowserEgressExitsSection)));
    await flush();
    await act(async () => [...div.querySelectorAll("button")].find((b) => b.textContent === "browser.egress.exit.edit")!.click());
    expect(button("browser.egress.exits.add")).toBeUndefined();
    await act(async () => { await ids.egress!.removeExit(WORK_EXIT); });
    await flush();
    expect(div.querySelector(`[data-egress-form="${WORK_EXIT}"]`)).toBeNull();
    expect(button("browser.egress.exits.add")).toBeDefined();
  });

  it("shows nothing on a preload without egress", async () => {
    const { egress: _drop, ...old } = ids;
    install(old);
    await act(async () => root.render(h(BrowserEgressExitsSection)));
    await flush();
    expect(div.innerHTML).toBe("");
  });

  it("a failed read: the card stays (search and 快捷导航 lead here), says so with the code, and 重试 brings the list", async () => {
    const egress = ids.egress!;
    let broken = true;
    install({ ...ids, egress: { ...egress, state: async () => { if (broken) throw new Error("Error invoking remote method 'browser:identities': Error: store_on_fire"); return egress.state(); } } });
    await act(async () => root.render(h(BrowserEgressExitsSection)));
    await flush();
    expect(div.querySelector("[data-egress-read-failed]")!.getAttribute("data-egress-read-failed")).toBe("store_on_fire");
    expect(div.querySelector("#settings-card-browser-egress, [id$=browser-egress]")).not.toBeNull();
    const retry = () => act(async () => div.querySelector<HTMLButtonElement>("[data-error-retry]")!.click());
    await retry();
    expect(div.querySelector("[data-egress-read-failed]")).not.toBeNull();
    broken = false;
    await retry();
    await flush();
    expect(div.querySelector("[data-egress-read-failed]")).toBeNull();
    expect(div.querySelector("[data-egress-exits]")).not.toBeNull();
  });
});

describe("浏览器身份 → 网络出口", () => {
  it("only for identities main lists; choosing 沿用浏览器设置 sends null", async () => {
    await act(async () => root.render(h("div", null, h(IdentityEgressSection, { identityId: "default" }))));
    await flush();
    expect(div.querySelector("[data-identity-egress]")).toBeNull();
    await act(async () => root.render(h(IdentityEgressSection, { identityId: "1a2b3c4d" })));
    await flush();
    expect(div.querySelector("[data-egress-status]")!.getAttribute("data-egress-status")).toBe("ready");
    const select = div.querySelector("select") as HTMLSelectElement;
    expect(select.value).toBe(WORK_EXIT);
    await act(async () => { select.value = "__inherit"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await flush();
    expect((await ids.egress!.state()).identities["1a2b3c4d"]).toEqual({ exitId: null, status: "inherit" });
    expect(div.querySelector("[data-egress-status]")!.getAttribute("data-egress-status")).toBe("inherit");
  });

  it("a deleted exit: 所选出口已移除, and 重试 explains it needs another exit first", async () => {
    await ids.egress!.removeExit(WORK_EXIT);
    await act(async () => root.render(h(IdentityEgressSection, { identityId: "1a2b3c4d" })));
    await flush();
    const select = div.querySelector("select") as HTMLSelectElement;
    expect(select.value).toBe("__removed");
    expect(div.querySelector("[data-egress-reason]")!.getAttribute("data-egress-reason")).toBe("exit_missing");
    expect(div.querySelector("[data-egress-retry]")!.getAttribute("data-disabled-reason")).toBe("browser.egress.identity.retryRemoved");
  });

  it("follows main's egress events and shows unknown status / reason codes as they are", async () => {
    await act(async () => root.render(h(IdentityEgressSection, { identityId: "1a2b3c4d" })));
    await flush();
    const state = await ids.egress!.state();
    await act(async () => acceptEgressState({ ...state, sequence: state.sequence + 1, identities: { ...state.identities, "1a2b3c4d": { exitId: WORK_EXIT, status: "throttled" as never, reason: "geo_blocked" as never } } }));
    expect(div.textContent).toContain("unknownCode.with(browser.egress.status.other,throttled)");
    expect(div.textContent).toContain("unknownCode.with(browser.egress.reason.other,geo_blocked)");
  });
});

describe("Profile → 隔离范围", () => {
  const detail = (isolation?: unknown) => ({ id: "p", name: "p", runtimeVariants: [{ id: "codex", runtime: "codex", primary: true }, { id: "claude-work", runtime: "claude", primary: false }], ...(isolation ? { isolation } : {}) }) as unknown as ProfileDetail;

  it("nothing on a host without the field", async () => {
    await act(async () => root.render(h(ProfileIsolation, { detail: detail() })));
    expect(div.innerHTML).toBe("");
  });

  const showFingerprint = async (patch: Record<string, unknown>) => {
    const item = detail({ browserEgress: "independent", variants: [
      { id: "claude-work", credential: "account", device: "unknown", runtimeEgress: "unknown" },
      { id: "codex", credential: "profile", device: "account", runtimeEgress: "profile" },
    ] });
    Object.assign(item.runtimeVariants![0]!, { fingerprint: { installationId: "9c82df83-e0be-4ead-a162-c745fd22f31a",
      installationIdSource: "profile", shared: false, telemetry: "off", telemetryScope: "managed",
      disabledChannels: ["analytics", "statsig", "otel", "feedback", "startupUpdateCheck"], runtimeVersion: "1.2.3", userAgent: null, ...patch } });
    await act(async () => root.render(h(ProfileIsolation, { detail: item })));
    return div.querySelector("[data-profile-fingerprint]")!;
  };

  it("matches by variant id and renders the whole copyable ID, source, channels and version without a null UA", async () => {
    const row = await showFingerprint({});
    expect(row.getAttribute("data-isolation-variant")).toBe("codex");
    expect(row.querySelector("code")!.textContent).toBe("9c82df83-e0be-4ead-a162-c745fd22f31a");
    expect(row.querySelector("[data-installation-id] button")).toBeTruthy();
    for (const name of ["profile", "off", "analytics", "statsig", "otel", "feedback", "startupUpdateCheck"])
      expect(row.textContent).toContain("proxy.isolation.fingerprint." + name);
    expect(row.textContent).toContain("1.2.3");
    expect(row.textContent).not.toContain("fingerprint.ua");
  });

  it("distinguishes a pending ID and an unknown ID, neither copyable, and preserves future codes", async () => {
    let row = await showFingerprint({ installationId: "notGeneratedYet", telemetry: "on" });
    expect(row.textContent).toContain("fingerprint.pending");
    expect(row.textContent).toContain("fingerprint.on");
    expect(row.querySelector("[data-installation-id]")).toBeNull();
    row = await showFingerprint({ installationId: null, installationIdSource: "__proto__", telemetryScope: "scopeV2",
      disabledChannels: ["extraChannel"], userAgent: "ua-value", runtimeVersion: null });
    expect(row.querySelector("[data-installation-id]")).toBeNull();
    for (const code of ["__proto__", "scopeV2", "extraChannel", "ua-value", "fingerprint.unknown"]) expect(row.textContent).toContain(code);
    expect((await showFingerprint({ telemetry: "futureState" })).textContent).toContain("futureState");
  });

  it("explains unverified reporting separately from a missing selection or an unreadable ID", async () => {
    const unverified = { telemetry: "unknown", telemetryScope: "unknown" };
    const shared = await showFingerprint({ ...unverified, shared: true, installationIdSource: "nativeHome" });
    expect(shared.textContent).toContain("fingerprint.unverified");
    expect(shared.textContent).not.toContain("fingerprint.off");
    const missing = await showFingerprint({ ...unverified, shared: null, installationId: null, installationIdSource: "unknown", runtimeVersion: null });
    expect(missing.textContent).toContain("fingerprint.noVersion");
    expect(missing.textContent).toContain("fingerprint.unknown");
    expect(missing.textContent).not.toContain("fingerprint.unreadable");
    expect(missing.querySelector("[data-installation-id]")).toBeNull();
    const unreadable = await showFingerprint({ installationId: null });
    expect(unreadable.textContent).toContain("fingerprint.unreadable");
    expect(unreadable.textContent).not.toContain("fingerprint.pending");
    expect(unreadable.textContent).toContain("fingerprint.off");
  });

  it("per variant: every fact with the version it needs or what the version lacks, never a bare 「unknown」; codes it does not know stay codes", async () => {
    const item = detail({ browserEgress: "independent", variants: [
      { id: "codex", credential: "profile", device: "nativeHome", runtimeEgress: "profile" },
      { id: "claude-work", credential: "account", device: "account", runtimeEgress: "unknown" },
      { id: "kimi", credential: "account", device: "account", runtimeEgress: "host" },
      { id: "codex-2", credential: "unknown", device: "unknown", runtimeEgress: "profile" },
      { id: "gone", credential: "keychain", device: "unknown", runtimeEgress: "host" },
    ] });
    item.runtimeVariants!.push({ id: "kimi", runtime: "kimi" } as never, { id: "codex-2", runtime: "codex" } as never);
    await act(async () => root.render(h(ProfileIsolation, { detail: item })));
    const row = (id: string) => div.querySelector(`[data-isolation-variant="${id}"]`)!;
    const note = (id: string, fact: string) => row(id).querySelector(`[data-isolation-fact=${fact}] [data-isolation-note]`)?.textContent ?? null;
    expect([...row("codex").querySelectorAll("[data-isolation-fact]")].map((e) => e.getAttribute("data-isolation-value"))).toEqual(["profile", "nativeHome", "profile"]);
    expect(note("codex", "credential")).toBeNull();
    // Both halves: Native reads the ID (r81), cutex hands it over (r340).
    expect(note("codex", "device")).toContain("proxy.isolation.device.needs(TethysUNE Core r340 + Native 0.177.3-r81");
    expect(note("codex", "runtimeEgress")).toContain("proxy.isolation.since(TethysUNE Core r241");
    expect(note("claude-work", "device")).toContain("proxy.isolation.since(TethysUNE Core r219");
    // The host is too old for account proxies: from which version.
    expect(row("claude-work").textContent).toContain("proxy.isolation.notReported");
    expect(note("claude-work", "runtimeEgress")).toContain("proxy.isolation.needs(TethysUNE Core r241");
    expect(note("kimi", "runtimeEgress")).toContain("proxy.isolation.runtimeEgress.unsupported");
    expect(row("codex-2").textContent).toContain("proxy.isolation.device.unconfirmed");
    expect(note("codex-2", "device")).toBeNull();
    expect(note("kimi", "credential")).toContain("proxy.isolation.since(TethysUNE Core r267");
    expect(row("gone").textContent).toContain("unknownCode.with(proxy.isolation.other,keychain)");
    expect(div.querySelector("[data-isolation-unknown]")).toBeNull();
    // A shared credential, one not set up and a device without evidence: no version, and no advice to update cutex.
    const shared = detail({ browserEgress: "independent", variants: [
      { id: "kimi", credential: "none", device: "unknown", runtimeEgress: "host" },
      { id: "dsh", credential: "environment", device: "agent", runtimeEgress: "host" },
      { id: "antigravity", credential: "host", device: "unknown", runtimeEgress: "host" },
    ] });
    shared.runtimeVariants!.push(...["kimi", "dsh", "antigravity"].map((id) => ({ id, runtime: id }) as never));
    await act(async () => root.render(h(ProfileIsolation, { detail: shared })));
    expect(row("kimi").textContent).toContain("proxy.isolation.credential.none");
    for (const id of ["kimi", "dsh", "antigravity"]) expect(note(id, "credential"), id).toBeNull();
    for (const id of ["kimi", "antigravity"]) {
      expect(row(id).querySelector("[data-isolation-fact=device]")!.textContent, id).toContain("proxy.isolation.notReported");
      expect(note(id, "device"), id).toBeNull();
    }
    expect(note("dsh", "device")).toContain("proxy.isolation.since(TethysUNE Core r265");
    await act(async () => root.render(h(ProfileIsolation, { detail: item })));
    expect(div.textContent).toContain("Claude Code · claude-work");
    expect(div.textContent).toContain("gone");
    expect(div.querySelector("[data-isolation-browser]")!.getAttribute("data-isolation-browser")).toBe("independent");
  });
});

describe("contract v2", () => {
  it("a bound identity says where public names are resolved; an unknown value stays visible", async () => {
    await act(async () => root.render(h(IdentityEgressSection, { identityId: "1a2b3c4d" })));
    await flush();
    expect(div.querySelector("[data-egress-dns]")!.getAttribute("data-egress-dns")).toBe("proxy");
    expect(div.textContent).toContain("browser.egress.dns.proxy");
    const state = await ids.egress!.state();
    await act(async () => acceptEgressState({ ...state, sequence: state.sequence + 1, identities: { ...state.identities, "1a2b3c4d": { exitId: WORK_EXIT, status: "ready", publicDns: "doh" as never } } }));
    expect(div.textContent).toContain("unknownCode.with(browser.egress.dns.other,doh)");
    // 沿用浏览器设置: no exit, no line.
    await act(async () => acceptEgressState({ ...state, sequence: state.sequence + 2, identities: { ...state.identities, "1a2b3c4d": { exitId: null, status: "inherit", publicDns: "desktop" } } }));
    expect(div.querySelector("[data-egress-dns]")).toBeNull();
  });

  it("a credentialed HTTP exit notes the unencrypted Basic credentials; SOCKS5 does not", async () => {
    await act(async () => root.render(h(BrowserEgressExitsSection)));
    await flush();
    expect(div.querySelector(`[data-egress-basic="${WORK_EXIT}"]`)).not.toBeNull();
    expect(div.querySelector(`[data-egress-basic="${SOCKS_EXIT}"]`)).toBeNull();
  });

  it("a damaged exit table: the reason and main's reset; a damaged binding asks for a new choice before 重试", async () => {
    const egress = ids.egress!;
    let resets = 0;
    const damaged = { ...(await egress.state()), sequence: 50, storageDamaged: true, exits: [], identities: { "5e6f7a8b": { exitId: null, status: "paused" as const, reason: "storage_damaged" as const } } };
    install({ ...ids, egress: { ...egress, state: async () => damaged, resetStorage: async () => { resets++; return { ...damaged, sequence: 51, storageDamaged: false }; } } });
    await act(async () => root.render(h("div", null, h(BrowserEgressExitsSection), h(IdentityEgressSection, { identityId: "5e6f7a8b" }))));
    await flush();
    expect(div.querySelectorAll("[data-egress-storage-damaged]").length).toBe(2);
    // A damaged binding: 恢复沿用浏览器设置 in 重试's place.
    expect(div.querySelector("[data-egress-retry]")).toBeNull();
    expect(div.querySelector('[data-egress-inherit="5e6f7a8b"]')).not.toBeNull();
    const reset = [...div.querySelectorAll("button")].find((b) => b.textContent === "browser.egress.storage.reset")!;
    await act(async () => reset.click());
    await flush();
    expect(resets).toBe(1);
    expect(div.querySelectorAll("[data-egress-storage-damaged]").length).toBe(0);
  });

  it("a damaged binding (alone, or into a damaged table) can go back to 沿用浏览器设置 directly", async () => {
    const egress = ids.egress!;
    const calls: unknown[][] = [];
    const damaged = { sequence: 60, storageDamaged: true, exits: [], identities: {
      "1a2b3c4d": { exitId: WORK_EXIT, status: "paused" as const, reason: "storage_damaged" as const },
      "5e6f7a8b": { exitId: null, status: "paused" as const, reason: "storage_damaged" as const },
    } };
    install({ ...ids, egress: { ...egress, state: async () => damaged, setExit: async (id: string, exitId: string | null) => { calls.push([id, exitId]); return { ...damaged, sequence: 61 + calls.length, identities: { ...damaged.identities, [id]: { exitId: null, status: "inherit" as const } } }; } } });
    await act(async () => root.render(h("div", null, h(BrowserEgressExitsSection), h(IdentityEgressSection, { identityId: "1a2b3c4d" }))));
    await flush();
    // No 添加出口 on a damaged table; the binding shows 出口设置已损坏, never 已移除 or 沿用.
    expect(button("browser.egress.exits.add")).toBeUndefined();
    const select = div.querySelector("[data-identity-egress] select") as HTMLSelectElement;
    expect(select.value).toBe("__damaged");
    expect(div.textContent).not.toContain("browser.egress.identity.removed");
    await act(async () => { select.value = "__inherit"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await flush();
    expect(calls).toEqual([["1a2b3c4d", null]]);
    // 恢复沿用浏览器设置 does the same for the binding whose file is damaged (exitId null).
    await act(async () => root.render(h(IdentityEgressSection, { identityId: "5e6f7a8b" })));
    await act(async () => (div.querySelector('[data-egress-inherit="5e6f7a8b"]') as HTMLButtonElement).click());
    await flush();
    expect(calls).toEqual([["1a2b3c4d", null], ["5e6f7a8b", null]]);
    expect(div.querySelector("[data-egress-status]")!.getAttribute("data-egress-status")).toBe("inherit");
  });

  it("external pages turned off: 重试 says to turn them on first", async () => {
    const state = await ids.egress!.state();
    acceptEgressState({ ...state, sequence: state.sequence + 5, identities: { ...state.identities, "1a2b3c4d": { exitId: WORK_EXIT, status: "paused", reason: "external_disabled" } } });
    await act(async () => root.render(h(IdentityEgressSection, { identityId: "1a2b3c4d" })));
    await flush();
    expect(div.querySelector("[data-egress-retry]")!.getAttribute("data-disabled-reason")).toBe("browser.egress.identity.retryExternal");
  });

  it("a failed first read keeps a snapshot that already arrived", async () => {
    const egress = ids.egress!;
    let fail!: (e: Error) => void;
    install({ ...ids, egress: { ...egress, state: () => new Promise((_, reject) => { fail = reject; }) } });
    await act(async () => root.render(h(BrowserEgressExitsSection)));
    await act(async () => acceptEgressState({ sequence: 9, exits: [], identities: {} }));
    await act(async () => { fail(new Error("busy")); });
    await flush();
    expect(useBrowserEgress.getState().state?.sequence).toBe(9);
    expect(div.querySelector("[data-egress-exits]")).not.toBeNull();
  });

  it("no reset button when main has no resetStorage", async () => {
    const { resetStorage: _drop, ...egress } = ids.egress!;
    install({ ...ids, egress: { ...egress, state: async () => ({ sequence: 9, storageDamaged: true, exits: [], identities: {} }) } });
    await act(async () => root.render(h(BrowserEgressExitsSection)));
    await flush();
    expect(div.querySelector("[data-egress-storage-damaged]")).not.toBeNull();
    expect([...div.querySelectorAll("button")].some((b) => b.textContent === "browser.egress.storage.reset")).toBe(false);
  });
});

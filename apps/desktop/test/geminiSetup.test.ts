import { afterEach, describe, expect, it, vi } from "vitest";
import { readComponentsList } from "../src/shared/components";
import { readRuntimeSetup, setupChoices, validHostPath, validSetupPaths } from "../src/shared/runtimeSetup";
import { geminiSetup, publicGeminiSetup } from "../src/renderer/src/lib/geminiSetup";
import { checkGeminiSignIn, EMPTY_SETUP, hostSetup, loadRuntimeSetup, runtimeSetupAction, useRuntimeSetupStore, watchRuntimeSetup } from "../src/renderer/src/lib/runtimeSetupStore";
import { fireHostReset } from "../src/renderer/src/lib/hostSwitch";
import { EMPTY_COMPONENTS, useComponentStore } from "../src/renderer/src/lib/componentStore";

const api = vi.hoisted(() => ({ refreshAntigravityStatus: vi.fn(), runtimeSetup: vi.fn(), runtimeSetupAction: vi.fn(), components: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: undefined, apiFor: () => api }));

const name = "antigravity-runtime";
const version = "a-new-version";
const row = { version, sizeBytes: 42, signatureStatus: "indexVerified", installable: true };
const ready = [{ id: "agy", status: "ready", path: "/opt/bin/agy" }];
const missing = [{ id: "agy", status: "missing", reasonCode: "external_dependency_missing", message: "CLI not found" }];
const setup = (fields: object = {}, overrides: object = {}) => readRuntimeSetup({
  managed: true, index: { status: "ready" }, requirements: [],
  components: [{ name, recommendedVersion: version, installable: true, versions: [row], ...fields }], ...overrides,
});
const model = (fields: object, overrides?: object) => geminiSetup({ ...EMPTY_SETUP, setup: setup(fields, overrides) });
describe("Google account setup", () => {
  it("leaves explicit source installs on the existing path", () => {
    expect(publicGeminiSetup(readComponentsList({ managed: true, installFrom: "source-only", components: [] }))).toBe(false);
    expect(publicGeminiSetup(readComponentsList({ managed: true, installFrom: "release", components: [] }))).toBe(true);
  });

  it("offers only a verified, installable recommendation from the host", () => {
    expect(model({})).toMatchObject({ state: "missing", installVersion: version, source: "componentIndex" });
    const cold = { index: { status: "notChecked" } };
    expect(model({}, cold).installVersion).toBeNull();
    expect(model({ versions: [{ ...row, signatureStatus: "manifestVerified" }] }, cold).installVersion).toBe(version);
    for (const fields of [{ reasonCode: "component_yanked" }, { reasonCode: "component_signature_invalid" }, { offerSource: "unknown" }, { recommendedVersion: null }, { installable: false }, { supported: false },
      { versions: [{ ...row, installable: false }] }, { versions: [{ ...row, signatureStatus: "unknown" }] }, { setupStage: "future" }]) {
      expect(model(fields).installVersion).toBeNull();
    }
    expect(model({}, { managed: false }).installVersion).toBeNull();
  });

  it("a working adapter the channel does not offer is a note, not a failure (EVA 12-26: private-r269 has no Gemini)", () => {
    const notOffered = { reasonCode: "component_not_offered", recommendedVersion: null, installable: false, versions: [] };
    const working = model({ ...notOffered, installed: true, selectedVersion: "antigravity-r10-source-ac32c847bd87", setupStage: "ready", loginStatus: "ready" });
    expect(working).toMatchObject({ notOffered: true, active: true, state: "ready" });
    expect(working.diagnostics).not.toContain("component_not_offered");
    // Nothing installed: the code stays a visible problem (the card puts words in front of it).
    const absent = model({ ...notOffered, setupStage: "missing" });
    expect(absent.active).toBe(false);
    expect(absent.diagnostics).toContain("component_not_offered");
  });

  it("keeps the original refusal next to the verified fallback", () => {
    const refusal = { name, action: "install" as const, error: { status: 409, code: "component_not_in_release", message: "not listed" } };
    const view = geminiSetup({ ...EMPTY_SETUP, setup: setup() }, { ...EMPTY_COMPONENTS, refusal });
    expect(view.diagnostics).toContain("HTTP 409 · component_not_in_release · not listed");
    expect(view.installVersion).toBe(version);
    const stale = setup({ offerSource: "releaseManifest", versions: [{ ...row, signatureStatus: "manifestVerified" }] });
    expect(geminiSetup({ ...EMPTY_SETUP, setup: stale, refusal })).toMatchObject({ needsSource: true, installVersion: null, source: null });
  });

  it("recognizes a legacy receipt and done/needsUser, without claiming success or inventing an error", () => {
    const operation = { id: "i", name, action: "install", state: "done", result: { outcome: "needsUser", prepare: { needsUser: ["Configure CLI"] } } };
    const legacy = { versions: [{ ...row, installed: true }], installed: false, dependencies: missing };
    expect(model(legacy, { operation })).toMatchObject({ state: "dependencies", receipt: version, installVersion: null, diagnostics: ["Configure CLI"], deps: missing });
    expect(model({ ...legacy, dependencies: [] }, { operation: { ...operation, action: "detect", result: { dependencies: ready } } })).toMatchObject({ state: "downloaded", installVersion: version, deps: ready });
    expect(model(legacy, { operation: { ...operation, name: "kimi-runtime", state: "failed", error: "wrong component" } }).diagnostics).toEqual([]);
  });

  it("keeps the active version and selects the receipt rather than a newer offer", () => {
    const candidate = { setupStage: "dependencies", downloadedVersion: version, selectedVersion: "keep-me", recommendedVersion: "other", dependencies: [{ ...missing[0], status: "incompatible" }] };
    expect(model(candidate)).toMatchObject({ state: "incompatible", installVersion: null, selected: "keep-me" });
    const selectable = { ...candidate, setupStage: "downloaded", dependencies: ready };
    expect(model(selectable)).toMatchObject({ state: "downloaded", installVersion: version });
    expect(model({ ...selectable, versions: [{ ...row, version: "other" }] })).toMatchObject({ needsSource: true, installVersion: null });
    expect(model({}, { operation: { id: "1", name, action: "install", state: "failed", errorCode: "new_code", error: "original" } }).diagnostics).toContain("new_code · original");
  });

  it.each([["unknown", "selected"], ["signedOut", "login"], ["verificationRequired", "verify"], ["ready", "ready"]])("keeps selection distinct from %s", (loginStatus, state) => {
    expect(model({ setupStage: loginStatus === "ready" ? "ready" : "selected", selectedVersion: version, loginStatus })).toMatchObject({ state, installVersion: null });
  });

  const checked = [...ready, { id: "node", status: "ready" }, { id: "npmPackages", status: "ready" }];
  const selected = { installed: true, selectedVersion: version, downloadedVersion: version };

  const signedIn = { ...selected, setupStage: "ready", loginStatus: "ready", dependencies: checked };
  it.each([
    [{ needsApply: true }, "needsApply", version],
    [{ needsApply: false }, "ready", null],
    [{}, "ready", null],
    [{ needsApply: "true" }, "ready", null],
  ] as const)("respects the host's path selection flag %j even if sign-in is ready", (flag, state, installVersion) => {
    const fields = { ...signedIn, ...flag };
    const read = setup(fields, { requirements: [{ profileKind: "antigravity", status: "ready", issues: [] }] });
    const wire = "needsApply" in flag && typeof flag.needsApply === "boolean" ? flag.needsApply : undefined;
    expect(read.components[0]?.needsApply).toBe(wire);
    expect(geminiSetup({ ...EMPTY_SETUP, setup: read })).toMatchObject({ state, installVersion, login: "ready" });
  });

  it("retains all host, dependency and receipt checks before applying a change", () => {
    const pending = { ...signedIn, needsApply: true };
    for (const change of [{ dependencies: missing }, { dependencies: ready }, { downloadedVersion: null },
      { versions: [{ ...row, signatureStatus: "unknown" }] }, { versions: [{ ...row, installable: false }] },
      { reasonCode: "component_version_yanked" }, { supported: false }]) {
      const view = model({ ...pending, ...change });
      expect(view.state).not.toBe("ready");
      expect(view.installVersion).toBeNull();
    }
    expect(model(pending, { managed: false }).installVersion).toBeNull();
    expect(model({ ...signedIn, setupStage: "needsApply" })).toMatchObject({ state: "unavailable", installVersion: null });
    expect(model(pending, { index: { status: "notChecked" } }).installVersion).toBeNull();
  });

  it("offers to apply the verified paths even if the selected deployment still lacks its CLI", () => {
    const fixed = { ...selected, setupStage: "dependencies", loginStatus: "cliMissing", dependencies: checked };
    expect(model(fixed)).toMatchObject({ installVersion: version, diagnostics: ["cliMissing"] });
    for (const dependencies of [[], ready, [...ready, { id: "node", status: "unchecked" }], missing]) {
      expect(model({ ...fixed, dependencies }).installVersion).toBeNull();
    }
  });

  it("uses the downloaded version's own source when the recommended version comes from the other list", () => {
    const downloaded = { setupStage: "downloaded", dependencies: checked, downloadedVersion: version, recommendedVersion: "newer",
      offerSource: "releaseManifest", versions: [{ ...row, installed: true }, { ...row, version: "newer", signatureStatus: "manifestVerified" }] };
    expect(model(downloaded)).toMatchObject({ source: "componentIndex", installVersion: version });
    expect(model(downloaded, { index: { status: "notChecked" } }).installVersion).toBeNull();
    for (const change of [{ installable: false }, { signatureStatus: "unknown" }]) {
      expect(model({ ...downloaded, versions: [{ ...row, ...change }] }).installVersion).toBeNull();
    }
  });

  it("takes current dependency rows over the last detection in both directions", () => {
    const last = (dependencies: object[]) => ({ operation: { name, id: "old", action: "detect", state: "done", result: { dependencies } } });
    const c = { downloadedVersion: version, setupStage: "downloaded" };
    expect(model({ ...c, dependencies: missing }, last(checked))).toMatchObject({ deps: missing, state: "dependencies", installVersion: null });
    expect(model({ ...c, dependencies: checked }, last(missing))).toMatchObject({ deps: checked, state: "downloaded", installVersion: version });
  });

  it("keeps an authenticated deployment with missing packages out of ready", () => {
    const deps = [...checked.slice(0, 2), { id: "npmPackages", status: "missing", reasonCode: "external_dependency_missing", message: "restore packages" }];
    const active = { ...selected, setupStage: "ready", loginStatus: "ready" };
    expect(model({ ...active, dependencies: deps })).toMatchObject({ state: "dependencies", login: "ready", configuring: true, installVersion: null });
    const requirements = [{ profileKind: "antigravity", status: "setupRequired", issues: [{ code: "external_dependency_missing" }] }];
    expect(model(active, { requirements }).state).toBe("dependencies");
    expect(model({ ...active, setupStage: "selected" }).state).toBe("selected");
  });

  it("takes a fresh sign-in reading over a cached success on the same version", () => {
    const current = setup({ ...selected, setupStage: "login", loginStatus: "signedOut" });
    expect(geminiSetup({ ...EMPTY_SETUP, setup: current, signIn: { version, busy: false, status: "ready" } }).state).toBe("login");
  });

  it("validates host paths, preserving an intentional auto-detect reset", () => {
    expect(validSetupPaths({})).toBe(true);
    expect(validSetupPaths({ agy: "C:\\Program Files\\agy.exe", node: "D:/node.exe", npmPackages: "\\\\server\\share\\deps" })).toBe(true);
    expect(validHostPath("/opt/google/agy", "windows-x64")).toBe(false);
    expect(validHostPath("C:\\node.exe", "linux-x64")).toBe(false);
    expect(validHostPath("/opt/google/agy", "linux-x64")).toBe(true);
    for (const p of [null, [], "", { unknown: "/agy" }, { agy: null }, { node: "" }, { node: "node --version" },
      { agy: "/bin/agy --login" }, { agy: "D:relative" }, { node: "/opt/bin\n" }, { npmPackages: "https://example.org" }]) expect(validSetupPaths(p)).toBe(false);
  });
});

afterEach(() => {
  useRuntimeSetupStore.setState({ byHost: {} });
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.resetAllMocks();
});

it("ignores stale completion on the same host and reloads both views when the accepted operation ends", async () => {
  vi.useFakeTimers();
  const operation = { name, id: "current", action: "detect", state: "done", result: { dependencies: ready } };
  api.runtimeSetupAction.mockResolvedValue({ ok: true, value: { ...operation, state: "running" } });
  await runtimeSetupAction("one", "detect", { name, paths: {} }, []);
  api.runtimeSetup.mockResolvedValue(setup({}, { operation: { ...operation, id: "previous" } }));
  await loadRuntimeSetup("one", []);
  expect(hostSetup("one").pending?.id).toBe("current");
  expect(hostSetup("two")).toEqual(EMPTY_SETUP);
  expect(api.components).not.toHaveBeenCalled();
  api.runtimeSetup.mockResolvedValue(setup({}, { operation }));
  await vi.advanceTimersByTimeAsync(310);
  expect(hostSetup("one").pending).toBeNull();
  expect(hostSetup("one").detected[name]?.id).toBe("current");
  expect(api.components).toHaveBeenCalledTimes(1);
});

it("releases the action when the host clears a matching running index operation", async () => {
  vi.useFakeTimers();
  const running = { id: "index-123", action: "indexCheck", state: "running" };
  api.runtimeSetupAction.mockResolvedValue({ ok: true, value: running });
  api.runtimeSetup.mockResolvedValueOnce(setup({}, { indexOperation: running })).mockResolvedValueOnce(setup());
  const stop = watchRuntimeSetup("index", setupChoices());
  try {
    await runtimeSetupAction("index", "refresh", {}, []);
    await vi.advanceTimersByTimeAsync(0);
    expect(hostSetup("index").pending?.id).toBe("index-123");
    await vi.advanceTimersByTimeAsync(2100);
    expect(hostSetup("index").pending).toBeNull();
    expect(api.components).toHaveBeenCalledTimes(1);
  } finally { stop(); }
});

it("ignores a late login response after a version change", async () => {
  vi.useFakeTimers();
  api.runtimeSetup.mockResolvedValueOnce(setup({ selectedVersion: "first", setupStage: "selected" }));
  await loadRuntimeSetup("signIn", []);
  let complete!: () => void;
  api.refreshAntigravityStatus.mockReturnValue(new Promise((resolve) => {
    complete = () => resolve({ ok: true, status: { status: "ready" } });
  }));
  const checking = checkGeminiSignIn("signIn", "first", true);
  api.runtimeSetup.mockResolvedValueOnce(setup({ selectedVersion: "second", setupStage: "login", loginStatus: "signedOut" }));
  await loadRuntimeSetup("signIn", []);
  complete();
  await checking;
  expect(geminiSetup(hostSetup("signIn"))).toMatchObject({ state: "login", selected: "second" });
});

it("refreshes the public list once on a cold host without a manifest offer", async () => {
  vi.useFakeTimers();
  api.runtimeSetup.mockResolvedValue(setup({ installable: false, versions: [] }, { index: { status: "notChecked" } }));
  api.runtimeSetupAction.mockResolvedValue({ ok: false, error: { status: 409, code: "signature_rejected", message: "unsigned" } });
  const stop = watchRuntimeSetup("cold", setupChoices(), { autoRefresh: "gemini" });
  try {
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.runtimeSetupAction).toHaveBeenCalledExactlyOnceWith("refresh", {});
    expect(geminiSetup(hostSetup("cold")).diagnostics).toContain("HTTP 409 · signature_rejected · unsigned");
  } finally { stop(); }
});

it("drops cached paths and refuses late replies even when the last view closed before reconnect", async () => {
  vi.useFakeTimers();
  api.runtimeSetup.mockResolvedValueOnce(setup({ dependencies: ready }));
  const stop = watchRuntimeSetup("same", []);
  await vi.advanceTimersByTimeAsync(0);
  expect(hostSetup("same").setup?.components[0]?.dependencies[0]?.path).toBe("/opt/bin/agy");
  api.runtimeSetupAction.mockResolvedValue({ ok: false, error: { code: "stale" } });
  const refusal = { action: "install" as const, name, error: { status: 409, code: "component_not_in_release", message: "old" } };
  useComponentStore.setState({ byHost: { same: { ...EMPTY_COMPONENTS, refusal } } });
  const saving = runtimeSetupAction("same", "detect", { name }, []);
  stop();
  fireHostReset("same");
  await saving;
  expect(hostSetup("same")).toEqual(EMPTY_SETUP);
  expect(useComponentStore.getState().byHost.same).toBeUndefined();
});

it("immediately reloads a mounted view when an earlier connection's GET is still in flight", async () => {
  vi.useFakeTimers();
  let complete!: () => void;
  api.runtimeSetup.mockReturnValueOnce(new Promise((resolve) => {
    complete = () => resolve(setup({ dependencies: ready }));
  })).mockResolvedValueOnce(setup({ dependencies: missing }));
  const stop = watchRuntimeSetup("mounted", []);
  try {
    await vi.advanceTimersByTimeAsync(0);
    fireHostReset("mounted");
    await vi.advanceTimersByTimeAsync(5);
    complete();
    await vi.advanceTimersByTimeAsync(5);
    expect(hostSetup("mounted").setup?.components[0]?.dependencies).toMatchObject(missing);
  } finally { stop(); }
});

it("ignores a previous connection's successful sign-in on the same version and avoids an extra reload", async () => {
  vi.useFakeTimers();
  api.runtimeSetup.mockResolvedValue(setup({ selectedVersion: version }));
  await loadRuntimeSetup("again", []);
  api.refreshAntigravityStatus.mockResolvedValue({ ok: true, status: { status: "ready" } });
  const request = checkGeminiSignIn("again", version, true);
  fireHostReset("again");
  await loadRuntimeSetup("again", []);
  await request;
  await vi.advanceTimersByTimeAsync(1000);
  expect(api.runtimeSetup).toHaveBeenCalledTimes(2);
  expect(hostSetup("again").signIn).toBeUndefined();
});

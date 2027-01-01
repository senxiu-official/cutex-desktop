// cutex runtime setup (runtime-setup-v1 + onboarding extension) as the desktop reads it (shared/runtimeSetup) and what
// 开始使用 step 2 shows for each option (modules/start/setupView): owner decisions 2026-12-09 — seven options, Gemini and
// DSH switched in one place, install / external program / cutex update / unsupported, unknown codes kept.
import { describe, expect, it, vi } from "vitest";
import { readRuntimeSetup, readSetupOperation, requirementFor, safeHttpsUrl, setupChoices, setupPath, type SetupRequirement } from "../src/shared/runtimeSetup";
import { hostSetup, useRuntimeSetupStore, watchRuntimeSetup } from "../src/renderer/src/lib/runtimeSetupStore";
import { formatDownload, optionState, progressOf, rowStatus } from "../src/renderer/src/modules/start/setupView";

const setupApi = vi.hoisted(() => ({ runtimeSetup: vi.fn(), runtimeSetupAction: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: undefined, apiFor: () => setupApi }));

const req = (over: Partial<SetupRequirement> = {}): SetupRequirement => ({
  profileKind: "claude",
  provider: null,
  runtime: "claude",
  component: "claude-runtime",
  status: "setupRequired",
  issues: [],
  presetId: null,
  recommendedRuntime: "claude",
  canCreateProfile: true,
  ...over,
});

const claude = {
  name: "claude-runtime",
  supported: true,
  installed: false,
  selectedVersion: null,
  recommendedVersion: "2.1.0",
  installable: true,
  reasonCode: null,
  profileKinds: ["claude"],
  dependencies: [],
  versions: [
    { version: "2.0.9", sizeBytes: 37_000_000, installed: false, signatureStatus: "indexVerified", installable: true },
    { version: "2.1.0", sizeBytes: 38_400_000, installed: false, signatureStatus: "indexVerified", installable: true },
  ],
};

const setup = (over: Record<string, unknown> = {}) => readRuntimeSetup({ contractVersion: 1, platform: "windows-x64", managed: true, index: { status: "ready" }, components: [claude], ...over });

it("reads an unchecked index on card mount and refreshes only when onboarding also watches", async () => {
  const hostId = "runtime-card-host";
  setupApi.runtimeSetup.mockResolvedValue(setup({ index: { status: "notChecked" } }));
  setupApi.runtimeSetupAction.mockResolvedValue({ ok: true, value: { state: "running" } });
  vi.useFakeTimers();
  const unwatchCard = watchRuntimeSetup(hostId, [], { autoRefresh: false });
  let unwatchOnboarding: (() => void) | undefined;
  try {
    await vi.advanceTimersByTimeAsync(0);
    expect(setupApi.runtimeSetup).toHaveBeenCalledExactlyOnceWith(null);
    expect(hostSetup(hostId).setup?.index.status).toBe("notChecked");
    expect(setupApi.runtimeSetupAction).not.toHaveBeenCalled();
    unwatchOnboarding = watchRuntimeSetup(hostId, []);
    await vi.advanceTimersByTimeAsync(0);
    expect(setupApi.runtimeSetupAction).toHaveBeenCalledExactlyOnceWith("refresh", {});
  } finally {
    unwatchOnboarding?.();
    unwatchCard();
    vi.clearAllTimers();
    vi.useRealTimers();
    setupApi.runtimeSetup.mockReset();
    setupApi.runtimeSetupAction.mockReset();
    useRuntimeSetupStore.setState({ byHost: {} });
  }
});

describe("the options (owner 2026-12-09)", () => {
  it("shows seven by default: Gemini on, DSH off", () => {
    expect(setupChoices().map((c) => c.id)).toEqual(["chatgpt", "claude", "google", "kimiAccount", "apiKey", "custom", "other"]);
  });
  it("turns Gemini off and DSH on, each on its own", () => {
    expect(setupChoices({ gemini: false, dsh: false }).map((c) => c.id)).not.toContain("google");
    expect(setupChoices({ gemini: true, dsh: true }).map((c) => c.id)).toContain("dsh");
  });
  it("matches an account choice without a preset and API key to the best preset row", () => {
    const [, claudeChoice] = setupChoices();
    const rows = [req({ presetId: "x" }), req({ status: "ready" })];
    expect(requirementFor(claudeChoice!, rows)?.status).toBe("ready");
    const api = setupChoices().find((c) => c.id === "apiKey")!;
    expect(requirementFor(api, [req({ profileKind: "apiKey", presetId: "a", status: "unsupported" }), req({ profileKind: "apiKey", presetId: "b", status: "ready" })])?.presetId).toBe("b");
    expect(requirementFor(setupChoices().find((c) => c.id === "other")!, rows)).toBeNull();
  });
});

describe("reading the host", () => {
  it("keeps unknown values, drops malformed rows and non-https links", () => {
    const s = setup({
      requirements: [{ profileKind: "claude", status: "brandNew", issues: [{ code: "x_new" }, { nope: 1 }] }, { status: "ready" }],
      components: [{ ...claude, dependencies: [{ id: "agy", status: "missing", instructionsUrl: "javascript:alert(1)" }, { id: "node", instructionsUrl: "https://nodejs.org/" }] }],
    });
    expect(s.requirements).toHaveLength(1);
    expect(s.requirements![0]).toMatchObject({ status: "brandNew", issues: [{ code: "x_new", dependency: null }], canCreateProfile: true, recommendedRuntime: null });
    expect(s.components[0]!.dependencies).toEqual([
      { id: "agy", status: "missing", reasonCode: null, instructionsUrl: null },
      { id: "node", status: "unchecked", reasonCode: null, instructionsUrl: "https://nodejs.org/" },
    ]);
  });
  it("without the onboarding extension: no requirement list, unsupported cannot create", () => {
    const s = setup({ requirement: { profileKind: "claude", status: "unsupported" } });
    expect(s.requirements).toBeNull();
    expect(s.requirement?.canCreateProfile).toBe(false);
    expect(readRuntimeSetup(null).index.status).toBe("notChecked");
  });
  it("reads byte counts and detect results on an operation", () => {
    const op = readSetupOperation({ id: "op-1", name: "antigravity-runtime", action: "detect", state: "succeeded", downloadedBytes: 5, totalBytes: -1, result: { dependencies: [{ id: "agy", status: "ready" }] } });
    expect(op).toMatchObject({ downloadedBytes: 5, totalBytes: null, dependencies: [{ id: "agy", status: "ready" }] });
  });
  it("keeps the 0.2.9 install preparation instructions without treating the runtime as selected", () => {
    const step = "Set CUTEX_ANTIGRAVITY_CLI to the official agy executable on this host";
    expect(readSetupOperation({
      id: "op-2", name: "antigravity-runtime", action: "install", state: "done",
      result: { version: "antigravity-r10", outcome: "needsUser", selected: false, prepare: { needsUser: [step] } },
    })).toMatchObject({ preparationSteps: [step], result: { outcome: "needsUser", selected: false } });
  });
  it("opens only plain https pages", () => {
    expect(safeHttpsUrl("https://antigravity.google/download")).toBe("https://antigravity.google/download");
    expect(safeHttpsUrl("http://example.com")).toBeNull();
    expect(safeHttpsUrl("https://u:p@example.com")).toBeNull();
  });
  it("builds the query path and refuses free text", () => {
    expect(setupPath()).toBe("/v2/components/runtime-setup");
    expect(setupPath({ profileKind: "apiKey", provider: "openrouter", runtime: "codex" })).toBe("/v2/components/runtime-setup?profileKind=apiKey&provider=openrouter&runtime=codex");
    expect(setupPath({ profileKind: "a b" })).toBeNull();
    expect(setupPath({ profileKind: "claude", runtime: "shell" as never })).toBeNull();
  });
});

describe("one option's state", () => {
  it("is checking until cutex answered", () => {
    expect(optionState(null, setup())).toEqual({ kind: "checking" });
  });
  it("is ready with no issues", () => {
    expect(optionState(req({ status: "ready" }), setup()).kind).toBe("ready");
  });
  it("offers the recommended installable version with its size", () => {
    const s = optionState(req({ issues: [{ code: "component_missing", dependency: null }] }), setup());
    expect(s).toMatchObject({ kind: "install", component: "claude-runtime", version: { version: "2.1.0", sizeBytes: 38_400_000 }, running: null });
    expect(rowStatus(s)).toBe("install");
  });
  it("puts cannot-work-here before a cutex update, and an update before installing", () => {
    expect(optionState(req({ issues: [{ code: "component_missing", dependency: null }, { code: "runtime_platform_unsupported", dependency: null }] }), setup()).kind).toBe("unsupported");
    expect(optionState(req({ issues: [{ code: "component_missing", dependency: null }, { code: "component_requires_cutex_update", dependency: null }] }), setup())).toMatchObject({ kind: "update", code: "component_requires_cutex_update" });
  });
  it("shows a running install even before the index is read", () => {
    const s = setup({ operation: { id: "op", name: "claude-runtime", action: "install", state: "running", step: "download", downloadedBytes: 10, totalBytes: 40 } });
    const st = optionState(req({ issues: [{ code: "component_index_not_checked", dependency: null }] }), s);
    expect(st.kind).toBe("install");
    expect(rowStatus(st)).toBe("installing");
    expect(progressOf(st.kind === "install" ? st.running : null)).toBe(0.25);
  });
  it("lists the external programs the issues name, from a later detect when there is one", () => {
    const s = setup({ components: [{ ...claude, name: "antigravity-runtime", dependencies: [{ id: "agy", status: "missing", instructionsUrl: "https://antigravity.google/" }] }] });
    const r = req({ component: "antigravity-runtime", issues: [{ code: "external_dependency_missing", dependency: "agy" }] });
    expect(optionState(r, s)).toMatchObject({ kind: "external", dependencies: [{ id: "agy", status: "missing", instructionsUrl: "https://antigravity.google/" }] });
    const detected = readSetupOperation({ id: "d", name: "antigravity-runtime", action: "detect", state: "succeeded", result: { dependencies: [{ id: "agy", status: "incompatible", reasonCode: "agy_too_old" }] } })!;
    expect(optionState(r, s, detected)).toMatchObject({ kind: "external", dependencies: [{ id: "agy", status: "incompatible", reasonCode: "agy_too_old" }] });
  });
  it("keeps codes it has no words for", () => {
    const s = optionState(req({ status: "brandNew", issues: [{ code: "x_new", dependency: null }] }), setup());
    expect(s).toEqual({ kind: "unknown", status: "brandNew", codes: ["x_new"] });
    expect(rowStatus(s)).toBe("attention");
  });
  it("says a hand-set-up cutex cannot install from here", () => {
    expect(optionState(req({ issues: [{ code: "unmanaged_install", dependency: null }] }), setup()).kind).toBe("unmanaged");
  });
  it("formats sizes in decimal units", () => {
    expect(formatDownload(38_400_000, "en")).toBe("38.4 MB");
    expect(formatDownload(null, "en")).toBeNull();
  });
});

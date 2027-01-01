// audit3 P2-08: the runtime card reads the host's setup with no options; 开始使用 asks for its options while that read is
// in flight and joined the same promise, so their requirements were never filled in (rows stayed 「检查中」).
import { beforeEach, expect, it, vi } from "vitest";
import { readRuntimeSetup, setupChoices } from "../src/shared/runtimeSetup";

const setupApi = vi.hoisted(() => ({ runtimeSetup: vi.fn(), runtimeSetupAction: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: undefined, apiFor: () => setupApi }));
const { hostSetup, loadRuntimeSetup } = await import("../src/renderer/src/lib/runtimeSetupStore");
const { fireHostReset } = await import("../src/renderer/src/lib/hostSwitch");

const claude = { name: "claude-runtime", supported: true, installed: false, selectedVersion: null, recommendedVersion: "2.1.0", installable: true, reasonCode: null, profileKinds: ["claude"], dependencies: [], versions: [] };
const claudeRequirement = { profileKind: "claude", provider: null, runtime: "claude", component: "claude-runtime", status: "setupRequired", issues: [{ code: "component_missing" }], presetId: null, recommendedRuntime: "claude", canCreateProfile: true };
const raw = (over: Record<string, unknown> = {}) => ({ contractVersion: 1, platform: "windows-x64", managed: true, index: { status: "ready" }, components: [claude], ...over });
const deferred = <T,>() => { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; };
const claudeChoice = () => setupChoices().find((c) => c.id === "claude")!;

beforeEach(() => { fireHostReset("h"); setupApi.runtimeSetup.mockReset(); });

it("a wide read that joins a narrow one in flight still gets its options (host with requirements[])", async () => {
  const first = deferred<unknown>();
  setupApi.runtimeSetup.mockReturnValueOnce(first.promise);
  const narrow = loadRuntimeSetup("h", []);
  const wide = loadRuntimeSetup("h", [claudeChoice()]);
  first.resolve(readRuntimeSetup(raw({ requirements: [claudeRequirement] })));
  await Promise.all([narrow, wide]);
  expect(hostSetup("h").byChoice.claude).toMatchObject({ status: "setupRequired", component: "claude-runtime" });
  expect(setupApi.runtimeSetup).toHaveBeenCalledTimes(1);
  // A later narrow read keeps what the wide one asked for.
  setupApi.runtimeSetup.mockResolvedValueOnce(readRuntimeSetup(raw({ requirements: [{ ...claudeRequirement, status: "ready", issues: [] }] })));
  await loadRuntimeSetup("h", []);
  expect(hostSetup("h").byChoice.claude).toMatchObject({ status: "ready" });
});

it("an older host without requirements[] is asked for each joined option too", async () => {
  const first = deferred<unknown>();
  setupApi.runtimeSetup.mockImplementation((q: unknown) => q === null ? first.promise : Promise.resolve({ ...readRuntimeSetup(raw())!, requirement: claudeRequirement }));
  const narrow = loadRuntimeSetup("h", []);
  const wide = loadRuntimeSetup("h", [claudeChoice()]);
  first.resolve(readRuntimeSetup(raw()));
  await Promise.all([narrow, wide]);
  expect(hostSetup("h").byChoice.claude).toMatchObject({ status: "setupRequired" });
  expect(setupApi.runtimeSetup.mock.calls.filter(([q]) => q !== null).map(([q]) => q)).toEqual([{ profileKind: "claude", runtime: "claude" }]);
});

it("an autoRefresh asked while a read is in flight is kept", async () => {
  const first = deferred<unknown>();
  setupApi.runtimeSetup.mockReturnValueOnce(first.promise);
  setupApi.runtimeSetupAction.mockResolvedValue({ ok: true, value: null });
  const narrow = loadRuntimeSetup("h", [], false);
  const wide = loadRuntimeSetup("h", [claudeChoice()], true);
  first.resolve(readRuntimeSetup(raw({ index: { status: "notChecked" }, requirements: [claudeRequirement] })));
  await Promise.all([narrow, wide]);
  expect(setupApi.runtimeSetupAction).toHaveBeenCalledWith("refresh", {});
  expect(hostSetup("h").autoRefreshed).toBe(true);
});

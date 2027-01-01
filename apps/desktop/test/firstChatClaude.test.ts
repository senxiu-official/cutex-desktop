import { EventEmitter, once } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LocalClaudeLogin, LOGIN_ARGS, LOGIN_TIMEOUT_MS, loginEnvironment } from "../src/main/firstChatClaude";

const fixture = vi.hoisted(() => ({
  home: "C:\\Users\\Fixture",
  lstat: vi.fn(), spawn: vi.fn(), taskkill: vi.fn(), realpath: vi.fn(), manifest: vi.fn(),
}));
vi.mock("node:child_process", () => ({ spawn: fixture.spawn, spawnSync: fixture.taskkill }));
vi.mock("node:fs/promises", () => ({
  lstat: fixture.lstat, realpath: fixture.realpath, readFile: fixture.manifest, rename: vi.fn(), writeFile: vi.fn(),
}));
vi.mock("node:fs", () => ({ createReadStream: () => [Buffer.from("simulated program")] }));
vi.mock("node:os", () => ({ homedir: () => fixture.home }));

const config = async () => fixture.home + "\\.cutex\\claude-home";
const local = fixture.home + "\\AppData\\Local";
const current = () => true;
const child = () => Object.assign(new EventEmitter(), {
  pid: 4312, exitCode: null, signalCode: null, kill: vi.fn(),
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("process", Object.create(process, {
    platform: { value: "win32" },
    env: { value: { LOCALAPPDATA: local, HTTPS_PROXY: "http://fixture.invalid", ANTHROPIC_API_KEY: "fixture" } },
  }));
  fixture.lstat.mockImplementation(async (path: string) => {
    if (path.endsWith("tethys-une-core") || path.endsWith("\\.tethys-une")) throw Object.assign(new Error(), { code: "ENOENT" });
    return { isDirectory: () => true, isSymbolicLink: () => false, isFile: () => true };
  });
  fixture.realpath.mockImplementation(async path => path);
  fixture.manifest.mockResolvedValue(JSON.stringify({ schema: "cutex/install/v1", os: "windows", activeRelease: "0.3.0" }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetAllMocks();
});

it("allows proxy settings without passing provider credentials or desktop tooling", () => {
  const proxy = { HTTPS_PROXY: "https://proxy.invalid", HTTP_PROXY: "http://proxy.invalid", NO_PROXY: "localhost", ALL_PROXY: "socks://proxy.invalid" };
  expect(loginEnvironment({ ...proxy, NODE_OPTIONS: "--inspect", CLAUDE_CONFIG_DIR: "other", ANTHROPIC_AUTH_TOKEN: "fixture", OPENAI_API_KEY: "fixture" })).toEqual(proxy);
  expect(loginEnvironment({ https_proxy: "http://fallback.invalid" })).toEqual({ HTTPS_PROXY: "http://fallback.invalid" });
});

it("pins the executable and resolves only after the login exits successfully", async () => {
  const login = new LocalClaudeLogin();
  const process = child();
  fixture.spawn.mockReturnValue(process);
  const result = login.start(config, current);
  await vi.advanceTimersByTimeAsync(0);
  expect(fixture.spawn).toHaveBeenCalledWith(local + "\\cutex\\bin\\cutex.exe", [...LOGIN_ARGS], {
    shell: false, windowsHide: true, stdio: "ignore", cwd: local + "\\cutex",
    env: { LOCALAPPDATA: local, HTTPS_PROXY: "http://fixture.invalid" },
  });
  process.emit("spawn");
  expect(await login.start(config, current)).toBe(false);
  expect(fixture.spawn).toHaveBeenCalledOnce();
  process.emit("exit", 0);
  expect(await result).toBe(true);
  await vi.advanceTimersByTimeAsync(LOGIN_TIMEOUT_MS);
  expect(fixture.taskkill).not.toHaveBeenCalled();
});

it("cancels the process tree and disregards late exits while a retry is active", async () => {
  const login = new LocalClaudeLogin();
  const first = child(), retry = child();
  fixture.spawn.mockReturnValueOnce(first).mockReturnValueOnce(retry);
  const result = login.start(config, current);
  await vi.advanceTimersByTimeAsync(0);
  login.cancel();
  login.cancel();
  expect(await result).toBe(false);
  expect(fixture.taskkill).toHaveBeenCalledOnce();
  expect(fixture.taskkill).toHaveBeenCalledWith("taskkill", ["/pid", "4312", "/T", "/F"], expect.objectContaining({ windowsHide: true }));
  expect(first.kill).toHaveBeenCalledOnce();
  const next = login.start(config, current);
  await vi.advanceTimersByTimeAsync(0);
  first.emit("exit", 0);
  await vi.advanceTimersByTimeAsync(LOGIN_TIMEOUT_MS - 1);
  expect(retry.kill).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(await next).toBe("timeout");
  expect(retry.kill).toHaveBeenCalledOnce();
});

it("covers preflight with the deadline and never spawns on a late result or stale host", async () => {
  const login = new LocalClaudeLogin();
  let finish!: (value: string) => void;
  const pending = new Promise<string>(resolve => { finish = resolve; });
  const first = login.start(() => pending, current);
  await vi.advanceTimersByTimeAsync(LOGIN_TIMEOUT_MS);
  expect(await first).toBe("timeout");
  finish(await config());
  expect(await login.start(config, () => false)).toBe(false);
  fixture.realpath.mockResolvedValue("D:\\redirected");
  expect(await login.start(config, current)).toBe(false);
  expect(fixture.spawn).not.toHaveBeenCalled();
});

it("falls back without returning diagnostics on spawn error and nonzero exit", async () => {
  const login = new LocalClaudeLogin();
  for (const event of ["error", "exit"]) {
    const process = child();
    fixture.spawn.mockReturnValue(process);
    const result = login.start(config, current);
    await vi.advanceTimersByTimeAsync(0);
    process.emit(event, event === "error" ? new Error("private fixture") : 1);
    expect(await result).toBe(false);
  }
});

// The fixture is a real two-level process tree, with no CLI, credentials, or network.
// Its stdout cannot close until the grandchild releases its inherited write handle.
// Use the host's actual tree killer (Windows taskkill or a detached POSIX group).
it.each(["cancel", "timeout"])("reaps both the wrapper and its login helper on %s", async action => {
  const native = await vi.importActual<typeof import("node:child_process")>("node:child_process");
  const os = await vi.importActual<typeof import("node:os")>("node:os");
  const windows = os.platform() === "win32";
  const worker = 'process.stdout.write("ready"); setTimeout(() => process.exit(2), 20000)';
  const wrapper = `
    const helper = require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(worker)}],
      { stdio: ["ignore", "inherit", "ignore"], windowsHide: true });
    helper.on("exit", () => process.exit(0));
    process.on("SIGTERM", () => {});
  `;
  const root = native.spawn(process.execPath, ["-e", wrapper], {
    env: {}, detached: !windows, windowsHide: true, stdio: ["ignore", "pipe", "ignore"],
  });
  const closed = once(root, "close");
  await once(root.stdout, "data");
  fixture.spawn.mockReturnValueOnce(root);
  fixture.taskkill.mockImplementation(native.spawnSync);
  const login = new LocalClaudeLogin();
  const result = login.start(config, current);
  await vi.advanceTimersByTimeAsync(0);
  expect(fixture.spawn).toHaveBeenCalledOnce();
  vi.unstubAllGlobals();
  if (action === "cancel") login.cancel();
  else await vi.advanceTimersByTimeAsync(LOGIN_TIMEOUT_MS);
  expect(await result).toBe(action === "cancel" ? false : "timeout");
  await closed;
  if (windows) expect(fixture.taskkill).toHaveBeenCalledOnce();
  else expect(root.exitCode).toBe(0);
});

it("keeps proxy credentials, login output and thrown details out of logs and results", async () => {
  const logs = (["debug", "error", "warn", "info", "log"] as const).map(name => vi.spyOn(console, name).mockImplementation(() => {}));
  try {
    const login = new LocalClaudeLogin();
    const marker = "private-fixture-never-display";
    process.env.HTTPS_PROXY = "https://user:" + marker + "@proxy.invalid";
    fixture.spawn.mockImplementationOnce(() => { throw new Error(marker); });
    expect(await login.start(config, current)).toBe(false);
    expect(fixture.spawn.mock.calls[0]![2].stdio).toBe("ignore");
    expect(fixture.spawn.mock.calls[0]![1]).toEqual([...LOGIN_ARGS]);
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  } finally {
    for (const log of logs) log.mockRestore();
  }
});

it("accepts a single new install only with the confirmed instance and the original executable", async () => {
  const login = new LocalClaudeLogin();
  const childProcess = child();
  fixture.spawn.mockReturnValue(childProcess);
  fixture.lstat.mockImplementation(async (path: string) => {
    if (path.endsWith("cutex")) throw Object.assign(new Error(), { code: "ENOENT" });
    return { isDirectory: () => true, isSymbolicLink: () => false, isFile: () => true };
  });
  fixture.manifest.mockImplementation(async (path: string) => path.endsWith("instance-id")
    ? "ci-known-01\n" : JSON.stringify({ schema: "cutex/install/v1", os: "windows", activeRelease: "0.3.0" }));
  const next = async () => fixture.home + "\\.tethys-une\\claude-home";
  expect(await login.start(next, current)).toBe(false);
  expect(await login.start(next, current, "ci-different")).toBe(false);
  expect(fixture.spawn).not.toHaveBeenCalled();
  const result = login.start(next, current, "ci-known-01");
  await vi.advanceTimersByTimeAsync(0);
  expect(fixture.spawn).toHaveBeenCalledWith(local + "\\tethys-une-core\\bin\\cutex.exe", [...LOGIN_ARGS],
    expect.objectContaining({ shell: false, cwd: local + "\\tethys-une-core" }));
  childProcess.emit("exit", 0);
  expect(await result).toBe(true);
});

it.each(["install", "data"])("reports conflicting %s roots without starting login or returning paths", async kind => {
  const login = new LocalClaudeLogin();
  fixture.lstat.mockImplementation(async (path: string) => {
    if (path.endsWith(kind === "install" ? "\\.tethys-une" : "tethys-une-core")) throw Object.assign(new Error(), { code: "ENOENT" });
    return { isDirectory: () => true, isSymbolicLink: () => false, isFile: () => true };
  });
  expect(await login.start(config, current)).toBe("backendRootConflict");
  expect(fixture.spawn).not.toHaveBeenCalled();
});

it("refuses isolated runs without starting any login process", async () => {
  const login = new LocalClaudeLogin();
  for (const key of ["HOME", "DESKTOP_USER_DATA", "INSTALL_BASE", "DESKTOP_HOME", "DESKTOP_MULTI_INSTANCE"]) {
    for (const prefix of ["TETHYS_UNE_", "CUTEX_"]) {
      const get = vi.fn(config);
      process.env[prefix + key] = "test";
      expect(await login.start(get, current)).toBe(false);
      expect(get).not.toHaveBeenCalled();
      delete process.env[prefix + key];
    }
  }
  expect(fixture.spawn).not.toHaveBeenCalled();
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  readFile: vi.fn(), writeFile: vi.fn(), rename: vi.fn(), mkdtemp: vi.fn(), rmdir: vi.fn(),
  execFile: vi.fn(), spawnSync: vi.fn(), kill: vi.fn(),
}));
vi.mock("node:fs/promises", () => fake);
vi.mock("node:child_process", () => fake);

import { TunnelPidFile } from "../src/main/ssh";

const command = "ssh -N -o ExitOnForwardFailure=yes -o ServerAliveCountMax=3 -L 127.0.0.1:53122:127.0.0.1:24270 -- host";
const match = { born: "133812345678901234", command };
const snapshot = () => JSON.parse(fake.writeFile.mock.calls.at(-1)![1]).pids.sort((a: number, b: number) => a - b);
const platform = (value: string) => vi.stubGlobal("process", Object.create(process, { platform: { value }, kill: { value: fake.kill } }));
const reply = (text: string, error: Error | null = null) =>
  fake.execFile.mockImplementationOnce((_bin, _args, _opts, done) => done(error, text));

describe("startup tunnel cleanup (no real processes or filesystem)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    platform("win32");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    expect(fake.spawnSync).not.toHaveBeenCalled();
  });

  it("saves new tunnels together with unresolved history while a slow query is in flight", async () => {
    fake.readFile.mockResolvedValue(JSON.stringify({ pids: [41, 41, 42, 43, 44, -1, 0, "45"] }));
    let finish!: (err: Error | null, text: string) => void;
    fake.execFile.mockImplementationOnce((_bin, _args, _opts, done) => { finish = done; });
    const file = new TunnelPidFile("mock");
    const cleanup = file.reapStale();
    file.add(51);
    await file.saved();
    expect(fake.execFile).toHaveBeenCalledOnce();
    expect(snapshot()).toEqual([41, 42, 43, 44, 51]);
    file.add(41); // PID recycled while the query was pending
    file.remove(51);
    finish(null, JSON.stringify({ 41: match, 42: null, 43: "gone" })); // 44 missing: no positive result
    await cleanup;
    await file.saved();
    expect(fake.execFile).toHaveBeenCalledOnce();
    expect(fake.execFile.mock.calls[0]![1].at(-1)).toContain("ProcessId=41 OR ProcessId=42 OR ProcessId=43 OR ProcessId=44");
    expect(snapshot()).toEqual([41, 42, 44]);
    file.remove(41);
    await file.saved();
    expect(snapshot()).toEqual([42, 44]);
  });

  it("never probes a PID registered and removed before the initial read finishes", async () => {
    fake.readFile.mockResolvedValue(JSON.stringify({ pids: [31, 32] }));
    const file = new TunnelPidFile("mock");
    const cleanup = file.reapStale();
    file.add(31);
    file.remove(31);
    file.add(32);
    await cleanup;
    await file.saved();
    expect(fake.execFile).not.toHaveBeenCalled();
    expect(snapshot()).toEqual([32]);
  });

  it("rechecks birth time before ending a tree, retaining only unconfirmed outcomes", async () => {
    fake.readFile.mockResolvedValue(JSON.stringify({ pids: [41, 42, 43, 44] }));
    reply(JSON.stringify({ 41: match, 42: match, 43: { ...match, command: "another process" }, 44: { born: "bad", command }, 45: match }));
    reply("done");
    reply("", new Error("taskkill failed"));
    const file = new TunnelPidFile("mock");
    await file.reapStale();
    await file.saved();
    expect(snapshot()).toEqual([42, 44]);
    expect(fake.execFile).toHaveBeenCalledTimes(3);
    const [, args, options] = fake.execFile.mock.calls[1]!;
    expect(args.at(-1)).toContain("133812345678901234");
    expect(args.at(-1)).toContain("$target.Handle");
    expect(args.at(-1)).toContain("!$target.HasExited");
    expect(args.at(-1)).toContain("ProcessId=41");
    expect(args.at(-1)).toContain("taskkill");
    expect(args.at(-1)).not.toContain(command);
    expect(options).toMatchObject({ timeout: 5000, windowsHide: true });
  });

  it("batches only the read-only Windows query and keeps failed, malformed and incomplete results", async () => {
    const pids = Array.from({ length: 99 }, (_, i) => i + 1);
    fake.readFile.mockResolvedValue(JSON.stringify({ pids }));
    reply("", new Error("timeout"));
    reply("{");
    reply(JSON.stringify({ 65: "gone", 66: { born: match.born, command: " " }, 67: { born: 1, command } }));
    reply(JSON.stringify({ 97: "gone", 98: { born: "1;bad", command }, 99: {} }));
    const file = new TunnelPidFile("mock");
    await file.reapStale();
    await file.saved();
    expect(fake.execFile).toHaveBeenCalledTimes(4);
    for (const [, args, options] of fake.execFile.mock.calls) {
      expect(args.at(-1)).not.toContain("taskkill");
      expect(args.at(-1).match(/Get-CimInstance/g)).toHaveLength(1);
      expect(args.at(-1).match(/ProcessId=/g).length).toBeLessThanOrEqual(32);
      expect(options).toMatchObject({ timeout: 8000, windowsHide: true });
    }
    expect(snapshot()).toEqual(pids.filter(pid => pid !== 65 && pid !== 97));
  });

  it("checks ownership again before each individual termination in a Windows batch", async () => {
    fake.readFile.mockResolvedValue('{"pids":[41,42]}');
    reply(JSON.stringify({ 41: match, 42: match }));
    let finish!: (err: Error | null, text: string) => void;
    let entered!: () => void;
    const stopping = new Promise<void>(resolve => { entered = resolve; });
    fake.execFile.mockImplementationOnce((_bin, _args, _opts, done) => { finish = done; entered(); });
    const file = new TunnelPidFile("mock");
    const checking = file.reapStale();
    await stopping;
    file.add(42);
    finish(null, "done");
    await checking;
    await file.saved();
    expect(fake.execFile).toHaveBeenCalledTimes(2);
    expect(snapshot()).toEqual([42]);
  });

  it("does not overwrite an unreadable history and retries the merge on the next write", async () => {
    fake.readFile.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(JSON.stringify({ pids: [39] }));
    const file = new TunnelPidFile("mock");
    await file.reapStale();
    file.add(52);
    await file.saved();
    expect(fake.writeFile).not.toHaveBeenCalled();
    expect(fake.mkdtemp).not.toHaveBeenCalled();
    expect(fake.rename).not.toHaveBeenCalled();
    file.add(53);
    await file.saved();
    expect(snapshot()).toEqual([39, 52, 53]);
  });

  it("leaves damaged history alone when quarantine fails and retries with another directory", async () => {
    fake.readFile.mockResolvedValue("bad");
    fake.mkdtemp.mockRejectedValueOnce({ code: "EACCES" }).mockResolvedValueOnce("proof1").mockResolvedValueOnce("proof2");
    fake.rename.mockRejectedValueOnce({ code: "EBUSY" });
    const file = new TunnelPidFile("mock");
    await file.reapStale();
    file.add(30);
    await file.saved();
    expect(fake.writeFile).not.toHaveBeenCalled();
    expect(fake.rename).toHaveBeenCalledOnce();
    file.add(31);
    await file.saved();
    expect(fake.rename.mock.calls[1]![1]).toMatch(/^proof2[\\/]history\.json$/);
    expect(snapshot()).toEqual([30, 31]);
    expect(fake.execFile).not.toHaveBeenCalled();
  });

  it("flushes before replacement, preserving history when either operation fails", async () => {
    fake.readFile.mockResolvedValue('{"pids":[]}');
    fake.writeFile.mockRejectedValueOnce({ code: "ENOSPC" });
    fake.rename.mockRejectedValueOnce({ code: "EBUSY" });
    const file = new TunnelPidFile("mock");
    await file.reapStale();
    file.add(31);
    await file.saved();
    expect(fake.writeFile).toHaveBeenCalledWith("mock.tmp", expect.any(String), expect.objectContaining({ flush: true }));
    expect(fake.rename).not.toHaveBeenCalled();
    file.add(32);
    await file.saved();
    expect(fake.rename).toHaveBeenCalledOnce();
    expect(fake.rename).toHaveBeenCalledWith("mock.tmp", "mock");
    file.add(33);
    await file.saved();
    expect(snapshot()).toEqual([31, 32, 33]);
    expect(fake.rename).toHaveBeenCalledTimes(2);
  });

  it("on macOS retires only confirmed missing PIDs without signaling live processes", async () => {
    platform("darwin");
    fake.readFile.mockResolvedValue(JSON.stringify({ pids: [41, 42, 43, 44, 4294967295] }));
    fake.kill.mockImplementation((pid: number) => {
      if (pid === 41) throw Object.assign(new Error(), { code: "ESRCH" });
      if (pid === 42) throw Object.assign(new Error(), { code: "EPERM" });
      return true;
    });
    const file = new TunnelPidFile("mock");
    const checking = file.reapStale();
    file.add(44);
    await checking;
    await file.saved();
    expect(fake.kill.mock.calls).toEqual([[41, 0], [42, 0], [43, 0]]);
    expect(fake.readFile).toHaveBeenCalledOnce();
    expect(fake.execFile).not.toHaveBeenCalled();
    expect(snapshot()).toEqual([42, 43, 44, 4294967295]);
  });

  it("bounds macOS work and puts the unexamined tail first for the next launch", async () => {
    platform("darwin");
    const pids = Array.from({ length: 300 }, (_, i) => i + 1);
    fake.readFile.mockResolvedValue(JSON.stringify({ pids }));
    fake.kill.mockReturnValue(true);
    const file = new TunnelPidFile("mock");
    await file.reapStale();
    await file.saved();
    expect(fake.kill).toHaveBeenCalledTimes(256);
    expect(JSON.parse(fake.writeFile.mock.calls.at(-1)![1]).pids).toEqual([...pids.slice(256), ...pids.slice(0, 256)]);
  });

  it("checks Linux ownership after async reads and keeps uncertain failures", async () => {
    platform("linux");
    fake.readFile.mockResolvedValueOnce(JSON.stringify({ pids: [41, 42, 43, 44] }))
      .mockResolvedValueOnce(command.replaceAll(" ", "\0"))
      .mockRejectedValueOnce({ code: "ENOENT" }).mockRejectedValueOnce({ code: "EACCES" })
      .mockResolvedValueOnce(command);
    fake.kill.mockReturnValueOnce(true).mockImplementation(() => { throw new Error("denied"); });
    const file = new TunnelPidFile("mock");
    await file.reapStale();
    await file.saved();
    expect(fake.kill.mock.calls).toEqual([[-41, "SIGTERM"], [-44, "SIGTERM"], [44, "SIGTERM"]]);
    expect(snapshot()).toEqual([43, 44]);
  });
});

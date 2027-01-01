import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TunnelPidFile } from "../src/main/ssh";

// Only the PID file is real. Even an unexpected probe must never touch the host.
vi.mock("node:child_process", () => ({ execFile: vi.fn(), spawnSync: vi.fn(), spawn: vi.fn() }));
let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "cutex-pid-history-"));
  file = join(dir, "ssh-tunnels.json");
  vi.stubGlobal("process", Object.create(process, { kill: { value: vi.fn() } }));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(dir, { recursive: true, force: true });
});

it.each(["garbage", "", "{}", "null", '{"pids":12}', '{"pids":"[42]"}', '{"pids":[42'])(
  "preserves unreadable JSON %j byte for byte while restoring writes", async raw => {
    await writeFile(file, raw);
    const history = new TunnelPidFile(file);
    const start = history.reapStale();
    history.add(41);
    history.remove(41);
    history.add(42);
    await start;
    await history.saved();
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({ pids: [42] });
    const proof = (await readdir(dir)).filter(name => name.startsWith("ssh-tunnels.json.corrupt-"));
    expect(proof).toHaveLength(1);
    expect(await readFile(join(dir, proof[0]!, "history.json"))).toEqual(Buffer.from(raw));
    expect(await readdir(dir)).toHaveLength(2);
  },
);

it("retains both originals after consecutive corrupt launches and leaves valid empty history alone", async () => {
  for (const raw of ["first", "second", '{"pids":[]}']) {
    await writeFile(file, raw);
    const history = new TunnelPidFile(file);
    await history.reapStale();
    history.add(85);
    await history.saved();
  }
  const proof = (await readdir(dir)).filter(name => name.startsWith("ssh-tunnels.json.corrupt-"));
  expect((await Promise.all(proof.map(name => readFile(join(dir, name, "history.json"), "utf8")))).sort()).toEqual(["first", "second"]);
  expect(JSON.parse(await readFile(file, "utf8"))).toEqual({ pids: [85] });
});

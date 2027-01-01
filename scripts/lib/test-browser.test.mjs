// Run with node --test scripts/lib/test-browser.test.mjs. No UI or browser install required.
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, mkdir, mkdtemp, readdir, realpath, rename, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { startTestBrowser, sweepTestProfiles } from "./test-browser.mjs";

const root = await realpath(await mkdtemp(join(tmpdir(), "browser-probe-test-")));
const saved = { TMPDIR: process.env.TMPDIR, TEMP: process.env.TEMP, TMP: process.env.TMP };
Object.assign(process.env, { TMPDIR: root, TEMP: root, TMP: root });
after(async () => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
});

const absent = path => access(path).then(() => false, error => error.code === "ENOENT");
const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
const binary = process.execPath;
const waiting = ["-e", "setInterval(() => {}, 1000)", "--"];
const prefix = "loadout-sb-";

async function waitUntilGone({ profile, pid }) {
  const limit = Date.now() + 300_000;
  while (!await absent(profile) && Date.now() < limit) await sleep(100);
  assert(await absent(profile));
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
}

test("close waits for the recorded browser, is idempotent, and leaves other runs alone", async () => {
  const sibling = await mkdtemp(join(root, prefix));
  const browser = await startTestBrowser(prefix, binary, waiting);
  try {
    assert.equal(await absent(browser.profile), false);
    process.kill(browser.pid, 0);
  } finally { await Promise.all([browser.close(), browser.close()]); }
  assert.throws(() => process.kill(browser.pid, 0), { code: "ESRCH" });
  assert(await absent(browser.profile));
  assert(!await absent(sibling));
});

test("spawn failure cleans up before it rejects", async () => {
  const before = await readdir(root);
  await assert.rejects(startTestBrowser("agenttabs-chrome-", join(root, "missing"), []), /did not start/);
  assert.deepEqual(await readdir(root), before);
});

test("the browser can exit on its own before close", async () => {
  const browser = await startTestBrowser("cutex-press-", binary, ["-e", "process.exit(0)", "--"]);
  try { await waitUntilGone(browser); } finally { await browser.close(); }
});

test("close never deletes a replacement at the same path", async () => {
  const browser = await startTestBrowser("cutex-shot-", binary, waiting);
  try {
    await rename(browser.profile, join(root, "moved"));
    await mkdir(browser.profile);
  } finally { await browser.close(); }
  assert(!await absent(browser.profile));
});

test("only old, idle browser profiles for this exact prefix qualify", async () => {
  const make = async (name, date = old) => {
    const path = join(root, name);
    await mkdir(join(path, "Default"), { recursive: true });
    await writeFile(join(path, "Local State"), "{}");
    await utimes(path, date, date);
    return path;
  };
  const stale = await make(prefix + "ABC123");
  const orphan = await mkdtemp(join(root, prefix));
  const dead = spawn(binary, ["-e", ""], { windowsHide: true, stdio: "ignore" });
  await once(dead, "exit");
  await writeFile(join(orphan, ".cutex-test-browser"), JSON.stringify({ name: basename(orphan), pid: dead.pid }));
  await utimes(orphan, old, old);
  const keep = [
    await make(prefix + "New456", new Date()),
    await make("loadout-fr-ABC123"), await make(prefix + "ABC123-long"),
    await make(prefix + "Busy12"), await make(prefix + "Live34"),
  ];
  await writeFile(join(keep[4], ".cutex-test-browser"), JSON.stringify({ name: prefix + "Live34", pid: process.pid }));
  await utimes(keep[4], old, old);
  const unrelated = await mkdtemp(join(root, prefix));
  await utimes(unrelated, old, old);
  const link = join(root, prefix + "Link56");
  await symlink(keep[1], link, process.platform === "win32" ? "junction" : "dir");
  const busy = spawn(binary, [...waiting, "--user-data-dir=" + keep[3]], { windowsHide: true, stdio: "ignore" });
  await once(busy, "spawn");
  try {
    await assert.rejects(sweepTestProfiles("../"), /Unknown/);
    await sweepTestProfiles(prefix);
    assert(await absent(stale));
    assert(await absent(orphan));
    for (const path of [...keep, unrelated, link]) assert(!await absent(path), path);
  } finally {
    const exited = once(busy, "exit");
    busy.kill();
    await exited;
  }
});

for (const mode of ["throw", "exit", "interrupt"]) {
  test("a separate owner reaps the browser when the probe ends via " + mode, async () => {
    const uri = new URL("./test-browser.mjs", import.meta.url).href;
    const source = [
      "import { startTestBrowser } from " + JSON.stringify(uri),
      "const browser = await startTestBrowser('loadout-fr-',process.execPath," + JSON.stringify(waiting) + ")",
      "process.send({profile:browser.profile,pid:browser.pid})",
      mode === "throw" ? "throw Error('intentional fixture failure')" :
        mode === "exit" ? "process.exit(4)" : "setInterval(() => {}, 1000)",
    ].join(";\n");
    const probe = spawn(binary, ["--input-type=module", "-e", source], {
      stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true,
    });
    const exit = once(probe, "exit");
    const [owned] = await Promise.race([once(probe, "message"), exit.then(() => { throw Error("probe exited before startup"); })]);
    if (mode === "interrupt") probe.kill("SIGKILL");
    await exit;
    await waitUntilGone(owned);
  });
}

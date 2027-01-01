// One probe, one private profile. A small Node child owns Chrome so that a
// thrown error, process.exit(), or killing the probe also closes the IPC pipe.
import { execFileSync, fork, spawn } from "node:child_process";
import { once } from "node:events";
import { lstat, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const prefixes = new Set([
  "cutex-shot-", "cutex-press-", "cutex-perf-chrome-",
  "cutex-qa-avatar-", "cutex-qa-providers-", "cutex-qa-settings-",
  "loadout-sb-", "loadout-fr-", "agenttabs-chrome-",
]);
const marker = ".cutex-test-browser";
const day = 24 * 60 * 60 * 1000;

// Match the leaf even if a process uses different path separators or spelling
// for TEMP. Don't log command lines.
// A failed query is inconclusive, so leave the profiles for a later run.
function inUse(names, timeout = 30_000) {
  const options = { encoding: "utf8", windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024 };
  if (process.platform === "win32") {
    const script = [
      "$ErrorActionPreference='Stop'",
      "$tasks=Get-CimInstance -ClassName Win32_Process -Property Name,CommandLine",
      "if (!$tasks) { exit 2 }",
      "if ($tasks | Where-Object { $_.Name -match '^(chrome|chromium|msedge|electron|chrome-headless-shell)\\.exe$' -and !$_.CommandLine }) { exit 2 }",
      "$lines=$tasks.CommandLine -join [Environment]::NewLine",
      "foreach ($n in $env:CUTEX_PROFILE_NAMES.Split(',')) { if ($lines.IndexOf($n,[StringComparison]::OrdinalIgnoreCase) -ge 0) { $n } }",
    ].join("\n");
    const used = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script],
      { ...options, env: { ...process.env, CUTEX_PROFILE_NAMES: names.join(",") } });
    return new Set(used.trim().split(/\s+/));
  }
  const lines = execFileSync("ps", ["-axww", "-o", "command="], options).toLowerCase();
  if (!lines.trim()) throw new Error("Empty process list");
  return new Set(names.filter(name => lines.includes(name.toLowerCase())));
}

async function inspect(root, name, prefix) {
  if (!prefixes.has(prefix) || !name.startsWith(prefix) || !/^[a-zA-Z0-9]{6}$/.test(name.slice(prefix.length))) return;
  const path = resolve(root, name);
  const info = await lstat(path, { bigint: true });
  if (process.getuid && info.uid !== BigInt(process.getuid())) return;
  if (dirname(path) !== root || !info.isDirectory() || info.isSymbolicLink() || await realpath(path) !== path) return;
  return { root, name, prefix, path, ino: info.ino, dev: info.dev, mtime: Number(info.mtimeMs) };
}

async function reclaimable(entry) {
  const file = join(entry.path, marker);
  const info = await lstat(file).catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!info) {
    // Older one-off probes predate the marker. A matching name alone is
    // insufficient for deleting an unmarked directory in a shared TEMP.
    return (await lstat(join(entry.path, "Local State"))).isFile()
      && (await lstat(join(entry.path, "Default"))).isDirectory();
  }
  if (!info.isFile() || info.size > 256) return false;
  const owner = JSON.parse(await readFile(file, "utf8"));
  if (owner.name !== entry.name || !Number.isSafeInteger(owner.pid) || owner.pid < 1) return false;
  try { process.kill(owner.pid, 0); return false; }
  catch (error) { return error.code === "ESRCH"; }
}

async function remove(entry, stale) {
  const current = await inspect(entry.root, entry.name, entry.prefix);
  if (!current || current.ino !== entry.ino || current.dev !== entry.dev) return;
  if (stale && (current.mtime !== entry.mtime || Date.now() - current.mtime <= day || !await reclaimable(current))) return;
  await rm(current.path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

export async function sweepTestProfiles(prefix) {
  if (!prefixes.has(prefix)) throw new Error("Unknown browser test prefix");
  const root = await realpath(tmpdir());
  const old = [];
  for (const name of await readdir(root)) {
    if (!name.startsWith(prefix)) continue;
    try {
      const entry = await inspect(root, name, prefix);
      if (entry && Date.now() - entry.mtime > day && await reclaimable(entry)) old.push(entry);
    } catch { /* Unreadable, not a browser profile or already gone. */ }
  }
  if (!old.length) return;
  const busy = inUse(old.map(entry => entry.name));
  for (const entry of old) {
    if (!busy.has(entry.name)) await remove(entry, true).catch(() => {});
  }
}

async function ownBrowser({ prefix, binary, args }) {
  if (!prefixes.has(prefix) || args.some(arg => /^--user-data-dir(?:=|$)/i.test(arg))) throw new Error("Invalid browser test profile");
  let release;
  const done = new Promise(resolve => { release = resolve; });
  process.once("disconnect", release);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, release);
  await sweepTestProfiles(prefix).catch(() => console.warn("Browser profile scan unavailable, skipping old directories"));
  if (!process.connected) return;
  const root = await realpath(tmpdir());
  const profile = await mkdtemp(join(root, prefix));
  const entry = await inspect(root, basename(profile), prefix);
  if (!entry) throw new Error("Unexpected browser profile directory");
  let child;
  try {
    await writeFile(join(profile, marker), JSON.stringify({ pid: process.pid, name: entry.name }), { flag: "wx" });
    if (!process.connected) return;
    const flags = [...args];
    flags.splice(args.at(-1) === "about:blank" ? args.length - 1 : args.length, 0, "--user-data-dir=" + profile);
    child = spawn(binary, flags, { stdio: "ignore", windowsHide: true });
    await once(child, "spawn");
    const exited = new Promise(resolve => child.once("exit", resolve));
    try {
      if (process.connected) process.send({ pid: child.pid, profile }, error => { if (error) release(); });
      await Promise.race([done, exited]);
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill();
        const force = setTimeout(() => child.kill("SIGKILL"), 3000);
        try { await exited; } finally { clearTimeout(force); }
      }
    }
  } finally {
    if (!child?.pid) await remove(entry, false);
    else if (child.exitCode !== null || child.signalCode !== null) await removeAfterExit(entry);
    else throw new Error("Cannot confirm browser exit, retaining " + entry.name);
  }
}

async function removeAfterExit(entry) {
  // Chromium helpers can outlive the browser, particularly on Windows.
  // A process exiting during a CIM query may briefly have no command line.
  // On a busy Windows builder even starting PowerShell can consume a whole
  // scan timeout. Give subsequent attempts their own time to run.
  let reason = "still in use";
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      if (!inUse([entry.name], attempt ? 60_000 : 30_000).has(entry.name)) return remove(entry, false);
      reason = "still in use";
    } catch (error) {
      reason = "process scan failed (" + (error.code ?? error.status ?? "unknown") + ")";
      if (error.code === "ENOENT") break;
    }
    if (attempt < 4) await sleep(200 * (attempt + 1));
  }
  throw new Error("Retaining " + entry.name + ": " + reason);
}

export async function startTestBrowser(prefix, binary, args) {
  const owner = fork(new URL(import.meta.url), ["--own-browser"], {
    // On Windows a non-detached child belongs to the launching Node process's
    // kill-on-close job. It would die before the IPC disconnect could be handled.
    detached: true, execArgv: [], stdio: ["ignore", "ignore", "inherit", "ipc"], windowsHide: true,
  });
  const finished = once(owner, "exit");
  const ready = once(owner, "message").then(([message]) => message);
  owner.send({ prefix, binary, args });
  const browser = await Promise.race([ready, finished.then(() => { throw new Error("Browser did not start"); })]);
  owner.unref();
  owner.channel?.unref();
  return {
    ...browser,
    async close() {
      owner.ref();
      if (owner.connected) owner.disconnect();
      const [code] = await finished;
      // Do not mask the probe's original exception when called from finally.
      if (code !== 0) {
        console.error("Browser profile cleanup failed:", basename(browser.profile));
        process.exitCode ||= 1;
      }
    },
  };
}

if (process.argv[2] === "--own-browser" && process.send && pathToFileURL(process.argv[1]).href === import.meta.url) {
  process.once("message", async options => {
    try { await ownBrowser(options); }
    catch (error) { console.error("Test browser:", error.message); process.exitCode = 1; }
    finally { if (process.connected) process.disconnect(); }
  });
}

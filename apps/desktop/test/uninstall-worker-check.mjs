// Run with node --test. Each test waits for the local cleanup process before removing its private fixture.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, lstat, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
const windows = process.platform === "win32";
const supported = windows || process.platform === "linux";
const quote = (value) => `'${value.replace(/'/g, "'\\''")}'`;

async function target(path) {
  const info = await lstat(path, { bigint: true });
  return { path, dev: String(info.dev), ino: String(info.ino), created: Number(info.birthtimeMs),
    directory: info.isDirectory(), link: info.isSymbolicLink() };
}

async function workerFixture(t) {
  const root = await mkdtemp(join(process.cwd(), ".cutex-uninstall-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const base = join(root, "Cutex App");
  const data = join(root, "workspace");
  const dir = join(root, "receipt");
  const releases = join(base, "releases");
  await mkdir(releases, { recursive: true });
  await mkdir(data);
  await mkdir(dir);
  const sentinel = join(data, "keep.txt");
  await writeFile(sentinel, "keep");
  await symlink(data, join(releases, "link"), windows ? "junction" : "dir");
  const baseTarget = await target(base);
  const releaseTarget = await target(releases);
  const receipt = join(dir, "receipt.json");
  await writeFile(receipt, JSON.stringify({ status: "scheduled", completed: [], failure: null }));
  if (windows) {
    await copyFile(new URL("../src/main/uninstallWorker.ps1", import.meta.url), join(dir, "worker.ps1"));
    await writeFile(join(dir, "plan.json"), JSON.stringify({ base: baseTarget, targets: [releaseTarget], parentPid: process.pid, parentStart: -1 }));
  } else {
    await copyFile(new URL("../src/main/uninstallWorker.sh", import.meta.url), join(dir, "worker.sh"));
    await writeFile(join(dir, "plan.sh"), [
      `check_target ${quote(base)} ${baseTarget.dev}:${baseTarget.ino}`,
      `clean_target ${quote(releases)} ${releaseTarget.dev}:${releaseTarget.ino} dir 0`,
      `remove_empty_base ${quote(base)} ${baseTarget.dev}:${baseTarget.ino}`,
    ].join("\n") + "\n");
    await writeFile(join(dir, "failed.json"), JSON.stringify({ status: "failed" }));
    await writeFile(join(dir, "completed.json"), JSON.stringify({ status: "completed" }));
  }
  const execute = () => windows
    ? run(join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(dir, "worker.ps1")],
      { windowsHide: true, env: { ...process.env, TEMP: dir, TMP: dir } })
    : run("/bin/bash", [join(dir, "worker.sh")], { windowsHide: true });
  return { base, releases, sentinel, dir, receipt, execute };
}

test("the cleanup worker removes the owned release and preserves the linked workspace", { skip: !supported }, async (t) => {
  const fixture = await workerFixture(t);
  await fixture.execute();
  assert.equal(JSON.parse(await readFile(fixture.receipt, "utf8")).status, "completed");
  assert.equal(await readFile(fixture.sentinel, "utf8"), "keep");
  await assert.rejects(lstat(fixture.base), { code: "ENOENT" });
  await fixture.execute();
});

test("the cleanup worker preserves a replaced directory and leaves a retry record", { skip: !supported }, async (t) => {
  const fixture = await workerFixture(t);
  await rename(fixture.releases, join(fixture.base, "previous"));
  await mkdir(fixture.releases);
  const replacement = join(fixture.releases, "replacement.txt");
  await writeFile(replacement, "keep replacement");
  await assert.rejects(fixture.execute());
  assert.equal(JSON.parse(await readFile(fixture.receipt, "utf8")).status, "failed");
  assert.equal(await readFile(replacement, "utf8"), "keep replacement");
});

test("Windows keeps the Apps entry retryable after a partial uninstall", { skip: !windows }, async (t) => {
  const fixture = await workerFixture(t);
  const planPath = join(fixture.dir, "plan.json");
  const plan = JSON.parse(await readFile(planPath, "utf8"));
  const retry = "fixture retry command";
  await writeFile(planPath, JSON.stringify({ ...plan, registryKey: "MockRegistry:uninstall", registryRetryCommand: retry }));
  const wrapper = join(fixture.dir, "mock-registry.ps1");
  await writeFile(wrapper, String.raw`
function Get-Item {
    param([string] $LiteralPath, [switch] $Force)
    if ($LiteralPath -eq 'MockRegistry:uninstall') {
        $plan = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'plan.json') -Raw | ConvertFrom-Json
        $key = [pscustomobject]@{ InstallLocation = $plan.base.path }
        $key | Add-Member ScriptMethod GetValue { param([string] $name) $this.$name }
        return $key
    }
    Microsoft.PowerShell.Management\Get-Item -Force:$Force -LiteralPath $LiteralPath
}
function Set-ItemProperty {
    param([string] $LiteralPath, [string] $Name, [string] $Value)
    if ($LiteralPath -ne 'MockRegistry:uninstall' -or $Name -ne 'UninstallString') { throw 'Unexpected registry write' }
    [IO.File]::WriteAllText((Join-Path $PSScriptRoot 'registry-retry.txt'), $Value)
}
function Remove-Item {
    param([string] $LiteralPath)
    if ($LiteralPath -ne 'MockRegistry:uninstall') { throw 'Unexpected registry deletion' }
    throw 'Fixture leaves the registry entry in place'
}
& (Join-Path $PSScriptRoot 'worker.ps1')
exit $LASTEXITCODE
`);
  await assert.rejects(run(join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", wrapper],
    { windowsHide: true, env: { ...process.env, TEMP: fixture.dir, TMP: fixture.dir } }));
  await assert.rejects(lstat(fixture.base), { code: "ENOENT" });
  assert.equal(await readFile(join(fixture.dir, "registry-retry.txt"), "utf8"), retry);
  assert.equal(JSON.parse(await readFile(fixture.receipt, "utf8")).status, "failed");
});

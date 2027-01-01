import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { AppArmorPolicyError, requireRenamedLauncherPolicy } from "../src/main/updateAppArmor";

const policy = "/sys/kernel/security/apparmor/policy/profiles";
const config = "/etc/apparmor.d/cutex-desktop-123";
const profile = "cutex-desktop-123.77";
const loaded = `${policy}/${profile}/attach`;
const restriction = "/proc/sys/kernel/apparmor_restrict_unprivileged_userns";
const profileDir = "/etc/apparmor.d";
const linuxPathTest = it.skipIf(process.platform === "win32");
let base: string;
const files = new Map<string, string>();
const active = new Set<string>();
const io = {
  readText: (path: string) => files.get(path) ?? null,
  names: (path: string) => path === policy ? [...active] : [...files.keys()]
    .filter((file) => file.startsWith(profileDir + "/"))
    .map((file) => file.slice(profileDir.length + 1)),
};

function declaration(attachment: string, rules = "  userns,", name = "cutex-desktop-123"): string {
  return `profile ${name} "${attachment}" flags=(unconfined) {\n${rules}\n}\n`;
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "update-旧 root-")));
  files.clear();
  files.set(restriction, "1\n");
  active.clear();
  active.add(profile);
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

it("does not require a profile when AppArmor does not restrict user namespaces", () => {
  files.set(restriction, "0");
  expect(() => requireRenamedLauncherPolicy(base, io)).not.toThrow();
  files.delete(restriction);
  expect(() => requireRenamedLauncherPolicy(base, io)).not.toThrow();
});

linuxPathTest("requires a loaded double attachment for this real install root", () => {
  const both = `${base}/releases/*/{cutex,tethys-une}`;
  const old = `${base}/releases/*/cutex`;
  const setConfig = (attachment: string, permission = "userns,") => {
    files.set(config, declaration(attachment, `  ${permission}`));
  };
  setConfig(old);
  files.set(loaded, old);
  expect(() => requireRenamedLauncherPolicy(base, io)).toThrow(`bash '${base}/current/scripts/lib/linux-apparmor.sh' '${base}'`);
  setConfig(both);
  expect(() => requireRenamedLauncherPolicy(base, io)).toThrow(`sudo apparmor_parser -r '${config}'`);
  active.clear();
  expect(() => requireRenamedLauncherPolicy(base, io)).toThrow(/Reload the profile/);
  active.add(profile);
  files.delete(loaded);
  expect(() => requireRenamedLauncherPolicy(base, io)).toThrow(/could not verify/);
  files.set(loaded, both.replace(base, "/another/install"));
  expect(() => requireRenamedLauncherPolicy(base, io)).toThrow(/another attachment/);
  files.set(loaded, both);
  setConfig(both, "# userns,");
  expect(() => requireRenamedLauncherPolicy(base, io)).toThrow(/could not verify/);
  setConfig(both);
  expect(() => requireRenamedLauncherPolicy(base, io)).not.toThrow();
});

linuxPathTest("accepts the kernel's <unknown> only with one loaded name and a unique matching double-name declaration", () => {
  const both = `${base}/releases/*/{cutex,tethys-une}`;
  const old = `${base}/releases/*/cutex`;
  const check = () => requireRenamedLauncherPolicy(base, io);
  files.set(loaded, "<unknown>\n");
  files.set(config, declaration(both));
  expect(check).not.toThrow();
  files.set(loaded, "");
  expect(check).toThrow(/Reload the profile/);
  files.set(loaded, "<unknown>");
  active.delete(profile);
  active.add("another-install.77");
  expect(check).toThrow(/Reload the profile/);
  active.add(profile);
  files.set(config, declaration(old));
  expect(check).toThrow(/linux-apparmor\.sh/);
  files.set(config, declaration(both.replace(base, "/another/install")));
  expect(check).toThrow(/linux-apparmor\.sh/);
  files.set(config, declaration(both));
  expect(() => requireRenamedLauncherPolicy(base, { ...io, isRegularFile: () => false })).toThrow(/linked or unavailable/);
});

linuxPathTest("rejects ambiguous declarations and duplicate loaded profiles for this installation", () => {
  const both = `${base}/releases/*/{cutex,tethys-une}`;
  const other = join(profileDir, "other");
  const check = () => requireRenamedLauncherPolicy(base, io);
  files.set(loaded, "<unknown>");
  files.set(config, declaration(both));
  files.set(other, declaration(both, "  userns,", "second-name"));
  expect(check).toThrow(/Multiple profile declarations/);
  files.set(other, declaration(both.replace(base, "/another/install")));
  expect(check).toThrow(/reuse its profile name/);
  files.delete(other);
  files.set(config, declaration(both) + declaration(`${base}/releases/*/cutex`, "  userns,", "old-name"));
  expect(check).toThrow(/Multiple profile declarations/);
  files.set(config, declaration(both));
  active.add("cutex-desktop-123.14");
  expect(check).toThrow(/Multiple active profiles/);
});

linuxPathTest("requires userns in the matching profile body even when the kernel reports <unknown>", () => {
  const both = `${base}/releases/*/{cutex,tethys-une}`;
  const check = () => requireRenamedLauncherPolicy(base, io);
  files.set(loaded, "<unknown>");
  for (const rules of ["  # userns,", "  userns,\n  deny userns,", "  ^nested {\n    userns,\n  }"]) {
    files.set(config, declaration(both, rules));
    expect(check).toThrow(/could not verify/);
  }
  files.set(config, declaration(both, "") + declaration("/another/install/cutex", "  userns,", "another-name"));
  expect(check).toThrow(/could not verify/);
  files.set(config, declaration(both, "  userns, # Allow Chromium's sandbox"));
  expect(check).not.toThrow();
});

linuxPathTest("gives the installation's manual instructions when the kernel restriction is unreadable", () => {
  const denied = { ...io, readText: () => { throw Object.assign(new Error("permission denied"), { code: "EACCES" }); } };
  const check = () => requireRenamedLauncherPolicy(base, denied);
  expect(check).toThrow(AppArmorPolicyError);
  expect(check).toThrow(`could not read ${restriction} (EACCES)`);
  expect(check).toThrow(`bash '${base}/current/scripts/lib/linux-apparmor.sh' '${base}'`);
  files.set(restriction, "unknown");
  expect(() => requireRenamedLauncherPolicy(base, io)).toThrow(/could not interpret the kernel restriction/);
});

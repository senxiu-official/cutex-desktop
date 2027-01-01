import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";

const RESTRICTION = "/proc/sys/kernel/apparmor_restrict_unprivileged_userns";
const PROFILE_DIR = "/etc/apparmor.d";
const LOADED = "/sys/kernel/security/apparmor/policy/profiles";

export class AppArmorPolicyError extends Error {}

interface PolicyIo {
  readText(path: string): string | null;
  names(path: string): string[];
  isRegularFile?(path: string): boolean;
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (path === RESTRICTION && (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return null;
  }
}

function names(path: string): string[] {
  try {
    return readdirSync(path);
  } catch {
    return [];
  }
}

function isRegularFile(path: string): boolean {
  try {
    return lstatSync(path, { throwIfNoEntry: false })?.isFile() === true;
  } catch {
    return false;
  }
}

function quote(path: string): string {
  return `'${path.replace(/'/g, "'\\''")}'`;
}

function profileInstructions(root: string): string[] {
  return [
    `bash ${quote(join(root, "current", "scripts", "lib", "linux-apparmor.sh"))} ${quote(root)}`,
    "The script prints the sudo commands for this installation.",
  ];
}

/** Recognise a permission in this profile's body, outside comments, strings and nested profiles. */
function allowsUserNamespaces(lines: string[], start: number): boolean {
  let depth = 1;
  let allow = false;
  let deny = false;
  for (const line of lines.slice(start)) {
    const rule = /^(?:"(?:\\.|[^"\\])*"|\\.|[^#"\\])*/.exec(line)![0].trim();
    if (depth === 1) {
      if (/^(?:audit\s+)?(?:allow\s+)?userns\s*,$/.test(rule)) allow = true;
      if (/^(?:audit\s+)?deny\s+userns\b/.test(rule)) deny = true;
    }
    const braces = rule.replace(/"(?:\\.|[^"\\])*"|\\./g, "").match(/[{}]/g) ?? [];
    for (const brace of braces) {
      depth += brace === "{" ? 1 : -1;
      if (depth === 0) return allow && !deny;
    }
  }
  return false;
}

interface ProfileDeclaration {
  file: string;
  name: string;
  attachment: string | undefined;
  userns: boolean;
}

function profileDeclarations(io: PolicyIo, attachment: string): ProfileDeclaration[] {
  const profiles: ProfileDeclaration[] = [];
  for (const file of io.names(PROFILE_DIR).sort()) {
    if (!/^[a-zA-Z0-9_.-]+$/.test(file)) continue;
    const lines = io.readText(join(PROFILE_DIR, file))?.split(/\r?\n/) ?? [];
    for (const [index, line] of lines.entries()) {
      const declared = /^\s*profile\s+(?:"([\w.-]+)"|([\w.-]+))(?=[\s{])(.*)$/.exec(line);
      if (!declared) continue;
      const header = /^(?:"([^"]+)"|(\S+))(?:\s+flags\s*=\s*\([^)]*\))?\s+\{\s*(?:#.*)?$/.exec(declared[3]!.trim());
      const attached = header?.[1] ?? header?.[2];
      profiles.push({
        file, name: (declared[1] ?? declared[2])!, attachment: attached,
        userns: attached === attachment && allowsUserNamespaces(lines, index + 1),
      });
    }
  }
  return profiles;
}

/** Check the running kernel's attachment as well as the profile on disk. */
export function requireRenamedLauncherPolicy(baseDir: string, io: PolicyIo = { readText, names, isRegularFile }): void {
  let restriction: string | undefined;
  try {
    restriction = io.readText(RESTRICTION)?.trim();
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return;
    const detail = code && /^E[A-Z0-9]+$/.test(code) ? ` (${code})` : "";
    throw new AppArmorPolicyError([
      `AppArmor: could not read ${RESTRICTION}${detail}.`,
      "Ask your administrator to verify the kernel restriction. If unprivileged user namespaces are restricted, use the profile helper for this installation:",
      ...profileInstructions(realpathSync(baseDir)),
      "Retry once the desktop app can read the restriction and verify any required profile.",
    ].join("\n"));
  }
  if (restriction === undefined || restriction === "0") return;
  const root = realpathSync(baseDir);
  if (restriction !== "1") {
    throw new AppArmorPolicyError([
      `AppArmor: could not interpret the kernel restriction at ${RESTRICTION}.`,
      "Ask your administrator to verify the restriction, then retry the update.",
      ...profileInstructions(root),
    ].join("\n"));
  }
  const attachment = `${root}/releases/*/{cutex,tethys-une}`;
  const oldAttachment = `${root}/releases/*/cutex`;
  const paths = new Set([attachment, oldAttachment, `${root}/releases/*/tethys-une`, `${root}/releases/*/{tethys-une,cutex}`]);
  const profiles = profileDeclarations(io, attachment);
  const matching = profiles.filter((profile) => profile.attachment && paths.has(profile.attachment));
  const configured = matching[0];
  const fail = (why: string, instructions: string[]): never => {
    throw new AppArmorPolicyError([
      `AppArmor: could not verify a loaded user namespace profile for ${attachment}.`,
      why,
      ...instructions,
    ].join("\n"));
  };
  const manual = ["Ask your administrator to resolve the conflict for this installation, then retry the update."];
  if (matching.length > 1 || (configured && profiles.filter((profile) => profile.name === configured.name).length > 1)) {
    fail("Multiple profile declarations match this installation or reuse its profile name.", manual);
  }

  if (configured) {
    const path = join(PROFILE_DIR, configured.file);
    if (io.isRegularFile?.(path) === false) fail("The matching AppArmor file is linked or unavailable.", manual);
    const loaded = io.names(LOADED).filter((entry) => /^(.*)\.\d+$/.exec(entry)?.[1] === configured.name);
    if (loaded.length > 1) fail(`Multiple active profiles use the name ${configured.name}.`, manual);
    const active = loaded[0] ? io.readText(join(LOADED, loaded[0], "attach"))?.trim() : undefined;
    if (active && active !== attachment && active !== oldAttachment && active !== "<unknown>") {
      fail(`The active profile ${configured.name} declares another attachment.`, manual);
    }
    if (configured.attachment === attachment && configured.userns) {
      // DFA-compiled profiles may report "<unknown>". The unique loaded name and on-disk profile
      // establish the fallback; a positive mismatch or missing attachment remains a blocker.
      if (active === attachment || active === "<unknown>") return;
      fail("Reload the profile for this installation, then retry the update:", [`sudo apparmor_parser -r ${quote(path)}`]);
    }
  }
  fail("Follow the profile commands for this installation, then retry the update:", profileInstructions(root));
}

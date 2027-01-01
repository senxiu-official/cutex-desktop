import { lstat, readdir, rm } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";

export function portableTaskFileName(name: string): boolean {
  return !!name && name.length <= 255 && name === name.trim() && !name.endsWith(".")
    && !/[<>:"/\\|?*\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(name)
    && Array.from(name).length <= 200 && Buffer.byteLength(name) <= 255
    && !/^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/i.test(name);
}

// Task names travel to a host that can use a different filesystem. Keep the
// host's 200-code-point limit and reserve the suffix inside a 255-byte leaf.
export function taskDownloadName(raw: string): string {
  const safe = raw.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069/\\:<>|"?*\ud800-\udfff]/gu, "_")
    .replace(/^[.\s]+|[.\s]+$/gu, "")
    .replace(/^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(?=\.|$)/iu, "_$&");
  const suffix = safe.match(/\.(?:tar\.(?:gz|bz2|xz|zst)|[a-z0-9][a-z0-9_+-]{0,31})$/i)?.[0] ?? "";
  let stem = "", bytes = suffix.length, points = suffix.length;
  for (const char of safe.slice(0, safe.length - suffix.length)) {
    bytes += Buffer.byteLength(char);
    if (bytes > 255 || ++points > 200) break;
    stem += char;
  }
  return (stem.replace(/[.\s]+$/u, "") || "download") + suffix;
}

// A window can be recreated in the same process. Take a single directory
// snapshot per private userData, before any new lease allocates a directory.
const startup = new Map<string, { listed: Promise<string[]>; finished: Promise<void> }>();
export function cleanPreviousTaskFiles(userData: string): Promise<void> {
  if (!isAbsolute(userData)) return Promise.resolve();
  const parent = resolve(userData);
  const prior = startup.get(parent);
  if (prior) return prior.finished;
  const listed = readdir(parent, { withFileTypes: true }).then(entries => entries.flatMap(entry =>
    entry.isDirectory() && /^browser-task-[0-9a-f]{32}$/.test(entry.name) ? [join(parent, entry.name)] : []),
  () => []);
  const finished = listed.then(async paths => {
    for (const path of paths) {
      try {
        if (dirname(path) !== parent || !(await lstat(path)).isDirectory()) continue;
        // Only directories with this component's layout belong to us. Never
        // follow a symlink or junction or erase an unfamiliar top-level item.
        const entries = await readdir(path, { withFileTypes: true });
        if (!entries.every(entry => entry.isDirectory() && /^input-[a-zA-Z0-9_-]{6}$/.test(entry.name)
          || entry.isFile() && /^[0-9a-f]{32}\.part$/.test(entry.name))) continue;
        await rm(path, { recursive: true, force: true, maxRetries: 4 });
      } catch { /* A busy or inaccessible remnant can be retried at next launch. */ }
    }
  });
  startup.set(parent, { listed, finished });
  return finished;
}

/** A large previous download must not hold up new commands while it is removed. */
export async function beforeTaskFileAllocation(userData: string): Promise<void> {
  await startup.get(resolve(userData))?.listed;
}

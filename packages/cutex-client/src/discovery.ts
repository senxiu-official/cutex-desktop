import { lstat, opendir, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, parse, resolve } from "node:path";
import { DEFAULT_MANAGEMENT_URL, type DaemonEndpoint } from "./endpoint";

export interface DiscoverOptions {
  /** Directory containing the default data roots (defaults to the OS home dir). */
  home?: string;
  baseUrl?: string;
  env?: NodeJS.ProcessEnv;
}

const DEFAULT_ROOTS = [".cutex", ".tethys-une"] as const;
// Core config/instance.rs reserves management, bus, tunnel and notification ports.
const RESERVED_DEFAULT_PORTS = new Set([24270, 24260, 24670, 24660, 24250]);
const PROTECTED_USER_DIRS = [".tethys-une-registry", ".codex", ".codez-cli", ".codex-codez", ".claude"];

const SEPARATORS = /[\\/]+/;

/**
 * Path components after resolving the deepest existing ancestor (an alias of a directory compares
 * equal to it), case-folded on Windows. Mirrors cutex `config/instance.rs` `comparable`.
 */
async function comparable(path: string, platform: NodeJS.Platform): Promise<string[]> {
  let existing = path;
  const rest: string[] = [];
  let full = path;
  for (;;) {
    try {
      full = join(await realpath(existing), ...[...rest].reverse());
      break;
    } catch (error) {
      if (!missing(error) || await entry(existing)) throw new Error("Local instance path unavailable");
      const parent = dirname(existing);
      if (parent === existing) break;
      rest.push(basename(existing));
      existing = parent;
    }
  }
  const root = parse(full).root;
  const parts = [root, ...full.slice(root.length).split(SEPARATORS).filter((c) => c && c !== ".")];
  return platform === "win32" ? parts.map((c) => c.replaceAll("/", "\\").toLowerCase()) : parts;
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((c, i) => c === b[i]);
const within = (path: string[], ancestor: string[]) => path.length > ancestor.length && ancestor.every((c, i) => path[i] === c);

export type HomeSelection = { kind: "default" } | { kind: "custom"; path: string };

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}

async function entry(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (missing(error)) return null;
    throw new Error("Local instance path unavailable");
  }
}

async function rootEntry(path: string) {
  const info = await entry(path);
  if (info && process.geteuid && info.uid !== process.geteuid()) throw new Error("Local instance root not owned by current user");
  return info;
}

async function readConfig(path: string): Promise<Record<string, unknown> | undefined> {
  const file = await entry(path);
  if (!file) return undefined;
  if (!file.isFile() || file.size > 16 * 1024 * 1024) throw new Error("Invalid local daemon config");
  let parsed: unknown;
  try { parsed = JSON.parse(await readFile(path, "utf8")); }
  catch { throw new Error("Unreadable local daemon config"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid local daemon config");
  return parsed as Record<string, unknown>;
}

function isIsolated(config: Record<string, unknown> | undefined): boolean {
  const value = config?.instance;
  if (value == null) return false;
  const invalid = () => new Error("Invalid local instance declaration");
  if (typeof value !== "object" || Array.isArray(value)) throw invalid();
  const instance = value as Record<string, unknown>;
  if (Object.keys(instance).some(key => !["name", "isolated", "remote_listeners"].includes(key)) ||
    typeof instance.name !== "string" ||
    (instance.isolated !== undefined && typeof instance.isolated !== "boolean") ||
    (instance.remote_listeners !== undefined && typeof instance.remote_listeners !== "boolean")) throw invalid();
  // Core's InstanceSettings defaults isolated to true when the field is omitted.
  if (instance.isolated === false) return false;
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(instance.name)) throw invalid();
  return true;
}

/** Only a pre-existing independent instance can claim the new default name explicitly. */
export async function selectHome(custom: string | undefined, userHome: string, platform: NodeJS.Platform = process.platform): Promise<HomeSelection> {
  const selected = await resolveHome(custom, userHome, platform);
  return selected.kind === "isolated" ? { kind: "custom", path: selected.path } : selected;
}

// Keep the reason for selecting a custom path until its declaration has been rechecked.
async function resolveHome(custom: string | undefined, userHome: string, platform: NodeJS.Platform): Promise<HomeSelection | { kind: "isolated"; path: string }> {
  if (custom === undefined || custom === "") return { kind: "default" };
  if (!isAbsolute(custom)) throw new Error("Instance home must be an absolute path");
  if (custom.split(SEPARATORS).includes("..")) throw new Error('Instance home must not contain ".."');
  const normalized = resolve(custom);
  if (dirname(normalized) === normalized) throw new Error("Instance home must not be a filesystem root");
  const candidate = await comparable(normalized, platform);
  for (const dir of DEFAULT_ROOTS) {
    const path = join(userHome, dir);
    const fallback = await comparable(path, platform);
    if (same(candidate, fallback)) {
      if (dir === DEFAULT_ROOTS[1] && (await rootEntry(path))?.isDirectory() &&
        isIsolated(await readConfig(join(path, "config.json")))) {
        return { kind: "isolated", path: normalized };
      }
      return { kind: "default" };
    }
    if (within(candidate, fallback)) throw new Error("Instance home must not be inside the default home");
    if (within(fallback, candidate)) throw new Error("Instance home must not contain the default home");
  }
  for (const dir of PROTECTED_USER_DIRS) {
    const protectedPath = await comparable(join(userHome, dir), platform);
    if (same(candidate, protectedPath) || within(candidate, protectedPath)) throw new Error("Instance home must not be inside a protected directory");
  }
  return { kind: "custom", path: normalized };
}

// Read only the existing Core files. In particular, discovery never opens a
// registry, runs an executable, creates an identity or initializes an empty root.
async function inspectRoot(path: string, independent = false) {
  const link = await rootEntry(path);
  if (!link) return null;
  if (independent && link.isSymbolicLink()) throw new Error("Unconfirmed independent instance alias");
  try {
    const info = await stat(path, { bigint: true });
    if (!info.isDirectory() || !info.ino) throw new Error();
    const dir = await opendir(path);
    try {
      return { path, dev: info.dev, ino: info.ino, alias: link.isSymbolicLink(), empty: !(await dir.read()) };
    } finally {
      await dir.close();
    }
  } catch {
    // A dangling junction, a missing mount or an unreadable directory is not absence.
    throw new Error("Local instance root unavailable");
  }
}

type Root = NonNullable<Awaited<ReturnType<typeof inspectRoot>>>;
const sameRoot = (a: Root, b: Root) => a.dev === b.dev && a.ino === b.ino;

async function defaultRoot(home: string) {
  if (!isAbsolute(home) || home.split(SEPARATORS).includes("..") || !await stat(home).then(info => info.isDirectory(), () => false)) {
    throw new Error("Local instance parent unavailable");
  }
  const old = await inspectRoot(join(home, DEFAULT_ROOTS[0]));
  const next = await inspectRoot(join(home, DEFAULT_ROOTS[1]));
  if (old && next && sameRoot(old, next)) {
    if (old.alias && next.alias) throw new Error("Local instance has no physical default root");
    return old.alias ? next : old;
  }
  if (old?.alias || next?.alias) throw new Error("Unconfirmed local instance alias");
  if (old && next && old.empty === next.empty) throw new Error("Conflicting local instance roots");
  return next && !next.empty ? next : old ?? next;
}

async function instanceId(root: Root): Promise<string | undefined> {
  const file = join(root.path, "instance-id");
  const info = await entry(file);
  if (!info) return undefined;
  if (!info.isFile() || info.size > 256) throw new Error("Invalid local instance identity");
  const id = (await readFile(file, "utf8").catch(() => "")).trim();
  if (!/^[a-zA-Z0-9-]{8,64}$/.test(id) || id.startsWith("ci-tmp-")) throw new Error("Invalid local instance identity");
  return id;
}

export interface LocalDaemonEndpoint extends DaemonEndpoint {
  configPath: string;
  /** Main-process only. Compare with /v2/host before starting any feeds. */
  expectedInstanceId?: string;
}

export async function discoverLocalDaemon(options: DiscoverOptions = {}): Promise<LocalDaemonEndpoint> {
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();
  const selection = await resolveHome(env.TETHYS_UNE_HOME ?? env.CUTEX_HOME, home, process.platform);
  const instanceHome = selection.kind === "default" ? undefined : selection.path;
  const inspect = () => instanceHome ? inspectRoot(instanceHome, true) : defaultRoot(home);
  const root = await inspect();
  if (instanceHome && !root) throw new Error("Independent instance home unavailable");
  const configPath = join(root?.path ?? join(home, DEFAULT_ROOTS[0]), "config.json");
  const config = root ? await readConfig(configPath) : undefined;
  const independent = isIsolated(config);
  if (independent && !instanceHome) throw new Error("Isolated instance requires explicit home selection");
  if (!independent && (selection.kind === "isolated" || (instanceHome && config?.instance != null))) {
    throw new Error("Independent instance requires an isolated declaration");
  }
  const expectedInstanceId = root && await instanceId(root);
  // Explicit selection must not exempt a pre-existing isolated home from ID verification.
  const newDefault = root && !root.empty && !instanceHome && basename(root.path) === DEFAULT_ROOTS[1];
  if (!expectedInstanceId && (independent || newDefault)) {
    throw new Error("Missing local instance identity");
  }

  if (!config && (instanceHome || expectedInstanceId)) {
    throw new Error("Missing local daemon config");
  }
  const confirmed = await inspect();
  if ((!root && confirmed) || (root && (!confirmed || !sameRoot(root, confirmed) || await instanceId(confirmed) !== expectedInstanceId))) {
    throw new Error("Local instance changed during discovery");
  }

  const pinned = instanceHome !== undefined || config?.management_port !== undefined;
  const port = config?.management_port;
  if (pinned && (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535 ||
    (instanceHome && (port < 1024 || RESERVED_DEFAULT_PORTS.has(port))))) {
    throw new Error("Independent instance config requires a valid management_port");
  }
  const value = config?.management_api_token;
  const token = typeof value === "string" && value.trim() ? value : null;
  if (independent && !token) throw new Error("Missing independent instance management token");
  const override = (env.TETHYS_UNE_MANAGEMENT_URL ?? env.CUTEX_MANAGEMENT_URL)?.trim() || undefined;
  const baseUrl = (options.baseUrl ?? override ??
    (pinned ? `http://127.0.0.1:${port}` : DEFAULT_MANAGEMENT_URL)).replace(/\/+$/, "");
  if (pinned) {
    const invalid = () => new Error("Independent instance URL must be loopback at its configured management_port, without credentials or a path");
    let url: URL;
    try { url = new URL(baseUrl); } catch { throw invalid(); }
    const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    const effectivePort = Number(url.port || (url.protocol === "https:" ? 443 : 80));
    const protocolAllowed = url.protocol === "http:" || (!instanceHome && url.protocol === "https:");
    if (!protocolAllowed || !loopback || effectivePort !== port ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw invalid();
  }
  return { baseUrl, token, configPath, ...(expectedInstanceId ? { expectedInstanceId } : {}) };
}

// Signed first-party module packs, main process side (docs/desktop-modules.md §23.4–§23.5).
//
// check   : download modules.json + .minisig from the modules-release GitHub release, verify the minisign
//           signature with the embedded release keys (+ the test key in an unpackaged app), parse it
//           strictly, refuse an index older (serial) than one already seen.
// install : download the pack archive, check its sha256, unpack it in memory (strict tar: regular files
//           only, exactly the listed files, each size + sha256), write it to a staging dir with the signed
//           index next to it (.signed/), rename it to <root>/<id>/<version> (atomic on one volume), then
//           point state.json at it. A version below the installed one needs the owner's explicit choice.
// start   : every installed version is verified again (signature of its stored index, exact file set,
//           sha256 of every file) before anything is served; leftovers of an interrupted install go.
// serve   : cutex-module://pack/<id>/<version>/<path> — only files of a verified pack, hashed again on
//           every read.
// The renderer never names a path, URL or key: it asks for state / check / install / remove (by id).
import { createHash, randomBytes } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { parseReleaseInfo } from "../shared/update";
import { download } from "./binaryUpdate";
import { writeFileAtomic } from "./fileWrites";
import { parsePublicKey, releaseKeyring, verifyData, type MinisignPublicKey } from "./minisign";
import { ProxyAuthError, type Transport, type TransportResponse } from "./updateTransport";
import { downloadUrlAllowed, githubRepoOf, GITHUB_WEB } from "../shared/binaryUpdate";
import {
  UPGRADE_PACK_BASELINES, type PackMigration, type UpgradePackId,
  comparePackVersions,
  DEFAULT_MODULES_REPO,
  isPackModuleId,
  isRetiredModuleId,
  LIMITS,
  MODULE_PACK_SCHEME,
  MODULE_PACK_TEST_PUBLIC_KEY,
  MODULES_INDEX_FILE,
  MODULES_RELEASE_TAG,
  PACK_PATH_RE,
  packCompat,
  packFileUrl,
  parseIndexPack,
  parseModuleIndex,
  parsePackVersion,
  readsAppInternals,
  SIGNED_DIR,
  type InstalledPackView,
  type ModuleIndex,
  type ModuleIndexPack,
  type LocalPacksView,
  type ModulePacksView,
  type PackStep,
} from "../shared/modulePacks";

const FETCH_TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 5;
const USER_AGENT = "cutex-desktop-modules";
const STATE_FILE = "state.json";

export interface ModulePackSource {
  indexUrl: string;
  signatureUrl: string;
  /** Origins allowed besides GitHub's download hosts (dev / test runs only: a loopback fixture). */
  extraOrigins: string[];
  keys: MinisignPublicKey[];
  testKey: boolean;
}

/**
 * Where the index comes from and which keys sign it. The repo is the one the install's release page
 * names (as for binary updates), else the public desktop repo. The test key and a loopback index
 * (CUTEX_DESKTOP_MODULES_INDEX=http://127.0.0.1:<port>/…/modules.json) only in an unpackaged app.
 */
export function modulePackSource(opts: { releasePage: string | null; packaged: boolean; env?: NodeJS.ProcessEnv }): ModulePackSource {
  const repo = githubRepoOf(opts.releasePage) ?? DEFAULT_MODULES_REPO;
  const base = `${GITHUB_WEB}/${repo.owner}/${repo.repo}/releases/download/${MODULES_RELEASE_TAG}`;
  const source: ModulePackSource = { indexUrl: `${base}/${MODULES_INDEX_FILE}`, signatureUrl: `${base}/${MODULES_INDEX_FILE}.minisig`, extraOrigins: [], keys: [...releaseKeyring()], testKey: false };
  if (!opts.packaged) {
    source.keys.push(parsePublicKey(MODULE_PACK_TEST_PUBLIC_KEY));
    source.testKey = true;
    const local = opts.env?.CUTEX_DESKTOP_MODULES_INDEX;
    if (local && /^http:\/\/127\.0\.0\.1:\d{1,5}\/(?:[A-Za-z0-9._-]+\/)*modules\.json$/.test(local)) {
      Object.assign(source, { indexUrl: local, signatureUrl: `${local}.minisig`, extraOrigins: [new URL(local).origin] });
    }
  }
  return source;
}

/**
 * Whether a cutex-module:// request may load (main's onBeforeRequest): only a script or stylesheet of the
 * app window's main frame — never a plugin / agent-page subframe, a worker, fetch / XHR or another window.
 */
export function modulePackRequestAllowed(
  request: { webContentsId?: number; frame?: unknown; resourceType: string },
  main: { id: number; mainFrame: unknown } | null,
): boolean {
  return !!main && request.webContentsId === main.id && !!request.frame && request.frame === main.mainFrame && (request.resourceType === "script" || request.resourceType === "stylesheet");
}

export class PackError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

class FetchError extends Error {
  constructor(
    readonly kind: "unreachable" | "noRelease" | "invalid",
    message: string,
  ) {
    super(message);
  }
}

// ---- strict tar (ustar) reader ----

function cstr(b: Buffer, start: number, len: number): string {
  const s = b.subarray(start, start + len);
  const end = s.indexOf(0);
  return s.subarray(0, end < 0 ? len : end).toString("utf8");
}

function octal(b: Buffer, start: number, len: number): number {
  const t = cstr(b, start, len).trim();
  if (!/^[0-7]{1,12}$/.test(t)) throw new Error("bad tar number");
  return parseInt(t, 8);
}

/**
 * The regular files of an (uncompressed) ustar archive. Anything else — links, directories, devices, pax /
 * GNU extension headers, bad checksums, unsafe or duplicate paths, trailing data — is refused.
 */
export function readTar(buf: Buffer, maxFiles: number = LIMITS.filesPerPack): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  const lower = new Set<string>();
  let off = 0;
  for (;;) {
    if (off + 512 > buf.length) throw new Error("truncated tar archive");
    const h = buf.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 0x20 : h[i]!;
    if (octal(h, 148, 8) !== sum) throw new Error("bad tar header checksum");
    const magic = h.subarray(257, 263).toString("latin1");
    if (magic !== "ustar\0" && magic !== "ustar ") throw new Error("not a ustar archive");
    const type = h[156];
    if (type !== 0x30 && type !== 0) throw new Error(`tar entry type ${JSON.stringify(String.fromCharCode(type!))} refused (regular files only)`);
    const prefix = magic === "ustar\0" ? cstr(h, 345, 155) : "";
    const name = cstr(h, 0, 100);
    const path = prefix ? `${prefix}/${name}` : name;
    if (!PACK_PATH_RE.test(path) || path.split("/").some((s) => s === "." || s === "..")) throw new Error(`unsafe tar path ${JSON.stringify(path)}`);
    if (lower.has(path.toLowerCase())) throw new Error(`duplicate tar entry ${path}`);
    lower.add(path.toLowerCase());
    if (out.size >= maxFiles) throw new Error("too many files in the archive");
    const size = octal(h, 124, 12);
    if (size > LIMITS.fileBytes) throw new Error(`${path} is too large`);
    off += 512;
    if (off + size > buf.length) throw new Error("truncated tar archive");
    out.set(path, Buffer.from(buf.subarray(off, off + size)));
    off += Math.ceil(size / 512) * 512;
  }
  for (let i = off; i < buf.length; i++) if (buf[i] !== 0) throw new Error("data after the end of the tar archive");
  return out;
}

const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

function verifiedPackFiles(archive: Buffer, pack: ModuleIndexPack): Map<string, Buffer> {
  if (archive.length !== pack.archive.size || sha256(archive) !== pack.archive.sha256) throw new Error(`${pack.archive.name} does not match the signed sha256`);
  const files = readTar(gunzipSync(archive, { maxOutputLength: LIMITS.packBytes + 512 * (LIMITS.filesPerPack + 4) }));
  const listed = new Map(pack.files.map(f => [f.path, f]));
  for (const path of files.keys()) if (!listed.has(path)) throw new Error(`the archive has an unlisted file ${path}`);
  for (const f of pack.files) {
    const data = files.get(f.path);
    if (!data) throw new Error(`the archive lacks ${f.path}`);
    if (data.length !== f.size || sha256(data) !== f.sha256) throw new Error(`${f.path} does not match the signed sha256`);
  }
  return files;
}

// ---- the service ----

interface PackState {
  v: 1;
  serial: number;
  active: Record<string, string>;
}

interface Verified {
  pack: ModuleIndexPack;
  dir: string;
  local?: true;
}

/** An install from a file (§23.14): the exact archive and file hashes the owner confirmed. */
interface LocalTrust {
  version: string;
  sha256: string;
  installedAt: string;
  pack: ModuleIndexPack;
  /** Why it was turned off after failing to activate; a new install from a file clears it. */
  failed?: string;
}

interface LocalState {
  v: 1;
  /** The owner's choice; unset = the build's default. */
  allowed?: boolean;
  /** Starts with local modules loaded that have not yet been seen healthy. */
  failedStarts: number;
  trust: Record<string, LocalTrust>;
}

/** What main shows the owner before installing a file. */
export interface LocalPackPrompt {
  id: string;
  title?: Record<string, string>;
  version: string;
  /** From the file itself: nothing vouches for it. */
  author: string | null;
  path: string;
  sha256: string;
  replaces: string | null;
  /** It imports beyond the public API, and this dev build will load it anyway: the dialog says it may break. */
  internal?: boolean;
}

/** Native dialogs, main only (main/localModulePrompts.ts). */
export interface LocalPackPrompts {
  pickFile(): Promise<string | null>;
  confirmInstall(pack: LocalPackPrompt): Promise<boolean>;
  confirmAllow(): Promise<boolean>;
}

export interface LocalPacksOptions {
  defaultAllowed: boolean;
  /** A dev build (`localPacksDefault`, not the owner's switch): modules reading beyond the public API load, tagged. */
  internal?: boolean;
  /** Started with LOCAL_SAFE_START_ARG. */
  skip?: boolean;
  reservedIds: readonly string[];
  prompts: LocalPackPrompts;
  /**
   * A local module's data folder (main/moduleData.ts, §30.6) on removal: main asks the owner in its own dialog whether
   * to keep or delete it. Absent: removal never touches the data.
   */
  data?: {
    has(id: string): boolean;
    bytes(id: string): number;
    delete(id: string): Promise<void>;
    confirmRemove(id: string, dataBytes: number | null): Promise<"keep" | "delete" | null>;
  };
}

const LOCAL_FILE = "local.json";
/** Starts in a row that never got healthy before one runs without local modules. */
export const LOCAL_FAILED_STARTS = 3;
const LOCAL_MANIFEST_KEYS = ["id", "version", "moduleApi", "title", "description", "author", "entry", "styles", "host"];

/**
 * Whether local modules start allowed: an unpackaged run or a self-built package. A CI release package
 * records its `releasePage` when it is packaged, and one whose package.json cannot be read counts as public.
 * The channel file is not used: Settings can switch it.
 */
export function localPacksDefault(opts: { packaged: boolean; packageJson: unknown }): boolean {
  if (!opts.packaged) return true;
  const info = parseReleaseInfo(opts.packageJson);
  return !("reason" in info) && !info.releasePage;
}

interface CheckedIndex {
  index: ModuleIndex;
  bytes: Buffer;
  signature: string;
  checkedAt: number;
}

export interface ModulePackServiceOptions {
  /** userData/modules */
  root: string;
  source: ModulePackSource;
  transport: Transport;
  appModuleApi: string;
  upgradePayload?: string;
  /** Absent: this service never installs or loads a local module. */
  local?: LocalPacksOptions;
  onChange?: (view: ModulePacksView) => void;
  log?: (text: string) => void;
  now?: () => number;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class ModulePackService {
  private loaded = false;
  private state: PackState = { v: 1, serial: 0, active: {} };
  private readonly verified = new Map<string, Verified>();
  private broken: { id: string; version: string; error: string }[] = [];
  private checked: CheckedIndex | null = null;
  private readonly migrations: Partial<Record<UpgradePackId, PackMigration>> = {};
  private checkError: ModulePacksView["check"] = null;
  private checking: Promise<ModulePacksView> | null = null;
  private operation: ModulePacksView["operation"] = null;
  private lastError: ModulePacksView["lastError"] = null;
  private localState: LocalState = { v: 1, failedStarts: 0, trust: {} };
  private safeStart: LocalPacksView["safeStart"] = null;
  private held: LocalPacksView["held"] = [];
  private localError: string | null = null;
  private localBusy = false;

  constructor(private readonly opts: ModulePackServiceOptions) {}

  // ---- start-up verification ----

  private load(): void {
    if (this.loaded) return;
    this.loaded = true;
    const root = this.opts.root;
    let names: string[] = [];
    try {
      names = readdirSync(root);
    } catch {
      return;
    }
    for (const name of names) if (/^\.(download|staging|trash)-/.test(name)) rmSync(join(root, name), { recursive: true, force: true });
    this.state = this.readState();
    this.localState = this.readLocal();
    if (this.opts.local?.skip) {
      this.safeStart = { reason: "argument" };
    } else if (this.localAllowed() && Object.keys(this.localState.trust).length) {
      if (this.localState.failedStarts >= LOCAL_FAILED_STARTS) {
        this.safeStart = { reason: "crashes" };
        this.localState.failedStarts = 0;
      } else {
        this.localState.failedStarts += 1;
      }
      this.writeLocal();
    }
    for (const id of names) {
      if (!isPackModuleId(id)) continue;
      const idDir = join(root, id);
      // A module removed from the app (RETIRED_MODULE_IDS): its installed pack and seed marker go, quietly.
      if (isRetiredModuleId(id)) {
        rmSync(idDir, { recursive: true, force: true });
        rmSync(join(root, `.${id}-seeded`), { force: true });
        if (this.state.active[id]) {
          delete this.state.active[id];
          this.writeState();
        }
        this.opts.log?.(`module pack ${id} removed: the module is no longer part of the app`);
        continue;
      }
      if (!isPlainDir(idDir)) continue;
      const good: Verified[] = [];
      const bad: { id: string; version: string; error: string }[] = [];
      for (const version of safeList(idDir)) {
        const dir = join(idDir, version);
        if (!parsePackVersion(version)) {
          rmSync(dir, { recursive: true, force: true });
          continue;
        }
        const hold = this.isLocalDir(dir, id, version) ? this.localHold(id, version) : null;
        if (hold) {
          this.held.push(hold);
          continue;
        }
        try {
          good.push({ pack: this.verifyInstalled(dir, id, version), dir, ...(this.isLocalDir(dir, id, version) ? { local: true as const } : {}) });
        } catch (error) {
          bad.push({ id, version, error: errorText(error) });
          this.opts.log?.(`module pack ${id} ${version} failed verification: ${errorText(error)}`);
        }
      }
      const wanted = this.state.active[id];
      const current = good.find((g) => g.pack.version === wanted) ?? good.sort((a, b) => comparePackVersions(b.pack.version, a.pack.version))[0];
      if (current) {
        this.verified.set(id, current);
        for (const v of safeList(idDir)) if (v !== current.pack.version) rmSync(join(idDir, v), { recursive: true, force: true });
      } else {
        this.broken.push(...bad);
      }
    }
  }

  /** Verifies one installed version dir; returns its index entry or throws with the reason. */
  private verifyInstalled(dir: string, id: string, version: string): ModuleIndexPack {
    if (!isPlainDir(dir)) throw new Error("not a directory");
    const local = this.isLocalDir(dir, id, version);
    const pack = local ? this.localState.trust[id]!.pack : this.signedEntry(dir, id, version);
    const present = listFiles(dir).filter((p) => p !== SIGNED_DIR && !p.startsWith(`${SIGNED_DIR}/`));
    const listed = new Map(pack.files.map((f) => [f.path, f]));
    for (const p of present) if (!listed.has(p)) throw new Error(`unexpected file ${p}`);
    for (const f of pack.files) {
      const data = readCapped(join(dir, ...f.path.split("/")), LIMITS.fileBytes);
      if (data.length !== f.size || sha256(data) !== f.sha256) throw new Error(`${f.path} does not match its ${local ? "recorded" : "signed"} hash`);
    }
    return pack;
  }

  private signedEntry(dir: string, id: string, version: string): ModuleIndexPack {
    const signed = join(dir, SIGNED_DIR);
    const bytes = readCapped(join(signed, MODULES_INDEX_FILE), LIMITS.indexBytes);
    const signature = readCapped(join(signed, `${MODULES_INDEX_FILE}.minisig`), LIMITS.signatureBytes).toString("utf8");
    verifyData(bytes, signature, this.opts.source.keys, MODULES_INDEX_FILE);
    const index = parseModuleIndex(JSON.parse(bytes.toString("utf8")), () => true);
    const pack = index.packs.find((p) => p.id === id && p.version === version);
    if (!pack) throw new Error(`its signed index does not list ${id} ${version}`);
    return pack;
  }

  /** Accepted without a signature only when no signature is there at all and the trust file records this version. */
  private isLocalDir(dir: string, id: string, version: string): boolean {
    return !!this.opts.local && this.localState.trust[id]?.version === version && !exists(join(dir, SIGNED_DIR));
  }

  private localAllowed(): boolean {
    if (!this.opts.local) return false;
    return this.localState.allowed ?? this.opts.local.defaultAllowed;
  }

  /** Why this installed local module does not load in this run, or null when it does. */
  private localHold(id: string, version: string): LocalPacksView["held"][number] | null {
    const failed = this.localState.trust[id]?.failed;
    if (failed) return { id, version, reason: "failed", detail: failed };
    if (!this.localAllowed()) return { id, version, reason: "off" };
    return this.safeStart ? { id, version, reason: "safeStart" } : null;
  }

  private readLocal(): LocalState {
    const out: LocalState = { v: 1, failedStarts: 0, trust: {} };
    if (!this.opts.local) return out;
    try {
      const raw = JSON.parse(readFileSync(join(this.opts.root, LOCAL_FILE), "utf8")) as Partial<LocalState>;
      if (typeof raw.allowed === "boolean") out.allowed = raw.allowed;
      if (typeof raw.failedStarts === "number" && Number.isSafeInteger(raw.failedStarts) && raw.failedStarts > 0) out.failedStarts = raw.failedStarts;
      for (const [id, t] of Object.entries(raw.trust ?? {})) {
        // A bad record is dropped: its directory then has neither a signature nor a record, so it does not load.
        try {
          const pack = parseIndexPack(t.pack, () => true);
          if (pack.id === id && pack.version === t.version && pack.archive.sha256 === t.sha256) out.trust[id] = { version: t.version, sha256: t.sha256, installedAt: String(t.installedAt), pack, ...(typeof t.failed === "string" ? { failed: t.failed } : {}) };
        } catch (error) {
          this.opts.log?.(`local module record ${id} refused: ${errorText(error)}`);
        }
      }
    } catch {
      // no file yet, or unreadable: nothing is trusted
    }
    return out;
  }

  private writeLocal(): void {
    mkdirSync(this.opts.root, { recursive: true });
    const tmp = join(this.opts.root, `.local-${process.pid}-${randomBytes(4).toString("hex")}.tmp`);
    writeFileSync(tmp, JSON.stringify(this.localState, null, 2));
    renameSync(tmp, join(this.opts.root, LOCAL_FILE));
  }

  private readState(): PackState {
    try {
      const raw = JSON.parse(readFileSync(join(this.opts.root, STATE_FILE), "utf8")) as Partial<PackState>;
      const active: Record<string, string> = {};
      if (raw && typeof raw.active === "object" && raw.active) for (const [k, v] of Object.entries(raw.active)) if (isPackModuleId(k) && parsePackVersion(v)) active[k] = v as string;
      return { v: 1, serial: typeof raw.serial === "number" && Number.isSafeInteger(raw.serial) && raw.serial > 0 ? raw.serial : 0, active };
    } catch {
      return { v: 1, serial: 0, active: {} };
    }
  }

  private writeState(): void {
    mkdirSync(this.opts.root, { recursive: true });
    const tmp = join(this.opts.root, `.state-${process.pid}-${randomBytes(4).toString("hex")}.tmp`);
    writeFileSync(tmp, JSON.stringify(this.state, null, 2));
    renameSync(tmp, join(this.opts.root, STATE_FILE));
  }

  // ---- view ----

  view(): ModulePacksView {
    this.load();
    const api = this.opts.appModuleApi;
    const installed: InstalledPackView[] = [...this.verified.values()]
      .map(({ pack, local }) => ({
        id: pack.id,
        version: pack.version,
        moduleApi: pack.moduleApi,
        compat: packCompat(pack.moduleApi, api),
        entry: packFileUrl(pack.id, pack.version, pack.entry),
        styles: pack.styles.map((s) => packFileUrl(pack.id, pack.version, s)),
        host: pack.host,
        ...(pack.title ? { title: pack.title } : {}),
        ...(pack.description ? { description: pack.description } : {}),
        ...(local ? { local } : {}),
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
    const c = this.checked;
    return {
      appModuleApi: api,
      testKey: this.opts.source.testKey,
      ...(Object.keys(this.migrations).length ? { migrations: { ...this.migrations } } : {}),
      installed,
      broken: [...this.broken],
      index: c
        ? {
            serial: c.index.serial,
            generatedAt: c.index.generatedAt,
            checkedAt: c.checkedAt,
            packs: c.index.packs.filter((p) => !isRetiredModuleId(p.id)).map((p) => ({ id: p.id, version: p.version, moduleApi: p.moduleApi, compat: packCompat(p.moduleApi, api), size: p.archive.size, ...(p.title ? { title: p.title } : {}), ...(p.description ? { description: p.description } : {}) })),
          }
        : null,
      checking: !!this.checking,
      check: this.checkError,
      operation: this.operation,
      lastError: this.lastError,
      local: { allowed: this.localAllowed(), internal: !!this.opts.local?.internal, safeStart: this.safeStart, held: [...this.held], error: this.localError },
    };
  }

  private emit(): void {
    this.opts.onChange?.(this.view());
  }

  // ---- check ----

  check(): Promise<ModulePacksView> {
    this.load();
    this.checking ??= this.runCheck().finally(() => {
      this.checking = null;
      this.emit();
    });
    this.emit();
    return this.checking;
  }

  private async runCheck(): Promise<ModulePacksView> {
    const { source } = this.opts;
    try {
      const bytes = await fetchCapped(this.opts.transport, source.indexUrl, LIMITS.indexBytes, source.extraOrigins);
      const signature = (await fetchCapped(this.opts.transport, source.signatureUrl, LIMITS.signatureBytes, source.extraOrigins)).toString("utf8");
      try {
        verifyData(bytes, signature, source.keys, MODULES_INDEX_FILE);
      } catch (error) {
        throw new FetchError("invalid", `the module index signature does not verify: ${errorText(error)}`);
      }
      let index: ModuleIndex;
      try {
        index = parseModuleIndex(JSON.parse(bytes.toString("utf8")), (href) => downloadUrlAllowed(href, source.extraOrigins));
      } catch (error) {
        throw new FetchError("invalid", `the module index is not valid: ${errorText(error)}`);
      }
      if (index.serial < this.state.serial) throw new FetchError("invalid", `the module index is older (serial ${index.serial}) than one already seen (${this.state.serial})`);
      if (index.serial > this.state.serial) {
        this.state.serial = index.serial;
        this.writeState();
      }
      this.checked = { index, bytes, signature, checkedAt: (this.opts.now ?? Date.now)() };
      this.checkError = null;
    } catch (error) {
      this.checkError = error instanceof FetchError ? { kind: error.kind, error: error.message } : { kind: "unreachable", error: errorText(error) };
      this.opts.log?.(`module index check failed: ${this.checkError.error}`);
    }
    return this.view();
  }

  // ---- install / remove ----

  /** First-party upgrade payload; IPC admits only the fixed upgrade module ids. */
  seedBundled(id: UpgradePackId): ModulePacksView {
    this.load();
    const dir = this.opts.upgradePayload;
    const root = this.opts.root;
    const baseline = UPGRADE_PACK_BASELINES[id];
    const marker = join(root, `.${id}-seeded`);
    const answer = (state: PackMigration) => {
      this.migrations[id] = state;
      this.emit();
      return this.view();
    };
    if (this.operation || this.localBusy) return answer("busy");
    if (this.localState.trust[id]) return answer("kept");
    if (exists(marker)) return answer("complete");
    const current = this.verified.get(id);
    if (current && !current.local && packCompat(current.pack.moduleApi, this.opts.appModuleApi) === "ok"
        && comparePackVersions(current.pack.version, baseline) > 0) {
      try {
        writeFileAtomic(marker, "1");
        return answer("kept");
      } catch { return answer("seed_invalid"); }
    }
    if (!dir || !isPlainDir(dir)) return answer("seed_missing");
    const nonce = randomBytes(8).toString("hex");
    const staging = join(root, `.staging-seed-${nonce}`);
    const trash = join(root, `.trash-seed-${nonce}`);
    try {
      const bytes = readCapped(join(dir, MODULES_INDEX_FILE), LIMITS.indexBytes);
      const signature = readCapped(join(dir, MODULES_INDEX_FILE + ".minisig"), LIMITS.signatureBytes).toString("utf8");
      verifyData(bytes, signature, this.opts.source.keys, MODULES_INDEX_FILE);
      const index = parseModuleIndex(JSON.parse(bytes.toString("utf8")), url => downloadUrlAllowed(url, this.opts.source.extraOrigins));
      const pack = index.packs.filter(row => row.id === id && comparePackVersions(row.version, baseline) > 0
        && packCompat(row.moduleApi, this.opts.appModuleApi) === "ok").sort((a, b) => comparePackVersions(b.version, a.version))[0];
      if (!pack) return answer("seed_missing");
      if (pack.archive.name !== `${id}-${pack.version}.tar.gz`) throw Error("invalid seed archive name");
      if (!exists(join(dir, pack.archive.name))) return answer("seed_missing");
      const files = verifiedPackFiles(readCapped(join(dir, pack.archive.name), LIMITS.archiveBytes), pack);
      mkdirSync(root, { recursive: true });
      this.place(id, pack.version, files, staging, trash, { index: { index, bytes, signature, checkedAt: 0 } });
      writeFileAtomic(marker, "1");
      return answer("installed");
    } catch (error) {
      this.opts.log?.(`${id} seed failed: ${errorText(error)}`);
      return answer("seed_invalid");
    } finally {
      rmSync(staging, { recursive: true, force: true });
      rmSync(trash, { recursive: true, force: true });
    }
  }

  async install(req: { id: string; version?: string; allowOlder?: boolean }): Promise<ModulePacksView> {
    this.load();
    if (this.operation) throw new PackError("busy", `busy with ${this.operation.id}`);
    const id = req.id;
    this.operation = { id, action: "install", version: req.version ?? null, step: null };
    this.lastError = null;
    this.emit();
    const root = this.opts.root;
    const tag = `${id}-${req.version ?? "latest"}-${process.pid}-${randomBytes(4).toString("hex")}`;
    const downloadPath = join(root, `.download-${tag}`);
    const staging = join(root, `.staging-${tag}`);
    const trash = join(root, `.trash-${tag}`);
    try {
      if (!this.checked && !this.checking) await this.check();
      else if (this.checking) await this.checking;
      const checked = this.checked;
      if (!checked) throw new PackError("no_index", this.checkError?.error ?? "the module index is not available");
      const candidates = isRetiredModuleId(id) ? [] : checked.index.packs.filter((p) => p.id === id);
      if (!candidates.length) throw new PackError("not_in_index", `${id} is not in the module index`);
      const pack = req.version
        ? candidates.find((p) => p.version === req.version)
        : candidates.filter((p) => packCompat(p.moduleApi, this.opts.appModuleApi) === "ok").sort((a, b) => comparePackVersions(b.version, a.version))[0];
      if (!pack) throw new PackError(req.version ? "not_in_index" : "incompatible", req.version ? `${id} ${req.version} is not in the module index` : `no version of ${id} works with this app`);
      const compat = packCompat(pack.moduleApi, this.opts.appModuleApi);
      if (compat !== "ok") throw new PackError("incompatible", `${id} ${pack.version} ${compat === "needsNewerApp" ? "needs a newer app" : "is too old for this app"}`);
      const current = this.verified.get(id);
      if (current && comparePackVersions(pack.version, current.pack.version) < 0 && !req.allowOlder) {
        throw new PackError("downgrade_refused", `${id} ${pack.version} is older than the installed ${current.pack.version}`);
      }
      this.step({ id, action: "install", version: pack.version, step: "download" });
      mkdirSync(root, { recursive: true });
      try {
        await download(this.opts.transport, pack.archive.url, downloadPath, { max: LIMITS.archiveBytes, size: pack.archive.size, extraOrigins: this.opts.source.extraOrigins });
      } catch (error) {
        throw new PackError("download_failed", errorText(error));
      }

      this.step({ id, action: "install", version: pack.version, step: "verify" });
      let files: Map<string, Buffer>;
      try {
        files = verifiedPackFiles(readFileSync(downloadPath), pack);
      } catch (error) {
        throw new PackError("verify_failed", errorText(error));
      } finally {
        rmSync(downloadPath, { force: true });
      }

      this.step({ id, action: "install", version: pack.version, step: "unpack" });
      this.place(id, pack.version, files, staging, trash, { index: checked });
      this.opts.log?.(`module pack ${id} ${pack.version} installed`);
    } catch (error) {
      this.lastError = {
        id,
        action: "install",
        message: errorText(error),
        code: error instanceof PackError ? error.code : null,
        retry: { ...(req.version ? { version: req.version } : {}), ...(req.allowOlder ? { allowOlder: true as const } : {}) },
      };
      this.opts.log?.(`module pack ${id} install failed: ${errorText(error)}`);
    } finally {
      rmSync(downloadPath, { force: true });
      rmSync(staging, { recursive: true, force: true });
      rmSync(trash, { recursive: true, force: true });
      this.operation = null;
      this.emit();
    }
    return this.view();
  }

  /** Stages the files and swaps them in; whatever was there before comes back if the new copy fails its check. */
  private place(id: string, version: string, files: Map<string, Buffer>, staging: string, trash: string, proof: { index: CheckedIndex } | { trust: LocalTrust }): void {
    const idDir = join(this.opts.root, id);
    const target = join(idDir, version);
    const hadTrust = this.localState.trust[id];
    let movedOld = false;
    let placed = false;
    try {
      mkdirSync(staging);
      for (const [path, data] of files) {
        const parts = path.split("/");
        if (parts.length > 1) mkdirSync(join(staging, ...parts.slice(0, -1)), { recursive: true });
        writeFileSync(join(staging, ...parts), data, { flag: "wx" });
      }
      if ("index" in proof) {
        mkdirSync(join(staging, SIGNED_DIR));
        writeFileSync(join(staging, SIGNED_DIR, MODULES_INDEX_FILE), proof.index.bytes, { flag: "wx" });
        writeFileSync(join(staging, SIGNED_DIR, `${MODULES_INDEX_FILE}.minisig`), proof.index.signature, { flag: "wx" });
        delete this.localState.trust[id];
      } else {
        this.localState.trust[id] = proof.trust;
      }
      mkdirSync(idDir, { recursive: true });
      if (exists(target)) {
        renameSync(target, trash);
        movedOld = true;
      }
      renameSync(staging, target);
      placed = true;
      const verified = this.verifyInstalled(target, id, version);
      if (hadTrust || "trust" in proof) this.writeLocal();
      rmSync(trash, { recursive: true, force: true });
      this.verified.set(id, { pack: verified, dir: target, ...("trust" in proof ? { local: true as const } : {}) });
      this.broken = this.broken.filter((b) => b.id !== id);
      this.held = this.held.filter((h) => h.id !== id);
      this.state.active[id] = version;
      this.writeState();
      for (const v of safeList(idDir)) if (v !== version) rmSync(join(idDir, v), { recursive: true, force: true });
    } catch (error) {
      // Put back whatever was there before (a reinstall of the same version).
      if (placed) rmSync(target, { recursive: true, force: true });
      if (movedOld && !exists(target)) renameSync(trash, target);
      if (hadTrust) this.localState.trust[id] = hadTrust;
      else delete this.localState.trust[id];
      throw new PackError("unpack_failed", errorText(error));
    }
  }

  // ---- local modules (§23.14) ----

  /**
   * Asks for nothing from the caller: main picks the file and asks the owner. Validation is the signed path's:
   * the same tar reader, limits, entry parser and moduleApi check; only the proof differs (the owner's yes).
   */
  async installLocal(): Promise<ModulePacksView> {
    this.load();
    const local = this.opts.local;
    if (!local || !this.localAllowed()) {
      this.localError = "local modules are off";
      this.emit();
      return this.view();
    }
    if (this.localBusy || this.operation) return this.view();
    this.localBusy = true;
    this.localError = null;
    this.emit();
    const tag = `local-${process.pid}-${randomBytes(4).toString("hex")}`;
    const staging = join(this.opts.root, `.staging-${tag}`);
    const trash = join(this.opts.root, `.trash-${tag}`);
    try {
      const path = await local.prompts.pickFile();
      if (!path) return this.view();
      const { pack, files, sha256: digest, author } = this.readLocalArchive(path);
      await this.refuseTakenId(pack.id, local);
      const current = this.verified.get(pack.id) ?? null;
      const held = this.held.find((h) => h.id === pack.id) ?? null;
      const confirmed = await local.prompts.confirmInstall({ id: pack.id, ...(pack.title ? { title: pack.title } : {}), version: pack.version, author, path, sha256: digest, replaces: current?.pack.version ?? held?.version ?? null, ...(local.internal && readsAppInternals(pack.host) ? { internal: true } : {}) });
      if (!confirmed) return this.view();
      if (this.view().operation) throw new PackError("busy", "busy with another module");
      this.operation = { id: pack.id, action: "install", version: pack.version, step: "unpack" };
      this.emit();
      mkdirSync(this.opts.root, { recursive: true });
      this.place(pack.id, pack.version, files, staging, trash, { trust: { version: pack.version, sha256: digest, installedAt: new Date((this.opts.now ?? Date.now)()).toISOString(), pack } });
      this.opts.log?.(`local module ${pack.id} ${pack.version} installed, sha256 ${digest}`);
    } catch (error) {
      this.localError = errorText(error);
      this.opts.log?.(`local module install failed: ${this.localError}`);
    } finally {
      rmSync(staging, { recursive: true, force: true });
      rmSync(trash, { recursive: true, force: true });
      this.operation = null;
      this.localBusy = false;
      this.emit();
    }
    return this.view();
  }

  private readLocalArchive(path: string): { pack: ModuleIndexPack; files: Map<string, Buffer>; sha256: string; author: string | null } {
    const archive = readCapped(path, LIMITS.archiveBytes);
    const files = readTar(gunzipSync(archive, { maxOutputLength: LIMITS.packBytes + 512 * (LIMITS.filesPerPack + 4) }));
    const manifestBytes = files.get("pack.json");
    if (!manifestBytes) throw new Error("the archive has no pack.json");
    const manifest = JSON.parse(manifestBytes.toString("utf8")) as Record<string, unknown>;
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) throw new Error("pack.json must be an object");
    for (const k of Object.keys(manifest)) if (!LOCAL_MANIFEST_KEYS.includes(k)) throw new Error(`pack.json: unknown field ${JSON.stringify(k)}`);
    const digest = sha256(archive);
    const { author, ...entry } = manifest;
    const pack = parseIndexPack(
      {
        ...entry,
        files: [...files].map(([p, data]) => ({ path: p, size: data.length, sha256: sha256(data) })),
        archive: { name: `${String(manifest.id)}-${String(manifest.version)}.tar.gz`, url: "local:", size: archive.length, sha256: digest },
      },
      () => true,
    );
    const compat = packCompat(pack.moduleApi, this.opts.appModuleApi);
    if (compat !== "ok") throw new Error(`${pack.id} ${pack.version} ${compat === "needsNewerApp" ? "needs a newer app" : "is too old for this app"}`);
    return { pack, files, sha256: digest, author: typeof author === "string" && author ? author : null };
  }

  /** A local module never takes over a built-in or a signed module's id. */
  private async refuseTakenId(id: string, local: LocalPacksOptions): Promise<void> {
    if (local.reservedIds.includes(id)) throw new Error(`${id} is the id of a built-in module, so a local module cannot use it`);
    const idDir = join(this.opts.root, id);
    if (safeList(idDir).some((v) => exists(join(idDir, v, SIGNED_DIR)))) throw new Error(`${id} is installed as a signed module, so a local module cannot use its id`);
    if (!this.checked) await (this.checking ?? this.check());
    if (this.checked?.index.packs.some((p) => p.id === id)) throw new Error(`${id} is published as a signed module, so a local module cannot use its id`);
  }

  /** On: only after the owner's yes in main's own dialog. Off: no dialog, nothing is lost. */
  async allowLocal(allow: boolean): Promise<ModulePacksView> {
    this.load();
    const local = this.opts.local;
    if (!local || allow === this.localAllowed() || this.localBusy) return this.view();
    if (allow) {
      this.localBusy = true;
      try {
        if (!(await local.prompts.confirmAllow())) return this.view();
      } finally {
        this.localBusy = false;
      }
    }
    this.localState.allowed = allow;
    this.localState.failedStarts = 0;
    this.writeLocal();
    this.held = [];
    for (const [id, t] of Object.entries(this.localState.trust)) {
      const dir = join(this.opts.root, id, t.version);
      if (!exists(dir)) continue;
      const hold = this.localHold(id, t.version);
      if (hold) {
        this.verified.delete(id);
        this.held.push(hold);
        continue;
      }
      try {
        this.verified.set(id, { pack: this.verifyInstalled(dir, id, t.version), dir, local: true });
      } catch (error) {
        this.broken = this.broken.filter((b) => b.id !== id);
        this.broken.push({ id, version: t.version, error: errorText(error) });
      }
    }
    this.emit();
    return this.view();
  }

  /** A local module failed to activate: off until its file is installed again, and the reason stays on show. */
  localFailed(req: { id: string; version: string; reason: string }): ModulePacksView {
    this.load();
    const trust = this.localState.trust[req.id];
    if (!trust || trust.version !== req.version || trust.failed) return this.view();
    trust.failed = req.reason;
    this.writeLocal();
    this.verified.delete(req.id);
    this.held.push({ id: req.id, version: req.version, reason: "failed", detail: req.reason });
    this.emit();
    return this.view();
  }

  /** The app ran long enough with local modules loaded: the count of failed starts begins again. */
  localStartHealthy(): void {
    this.load();
    if (!this.localState.failedStarts) return;
    this.localState.failedStarts = 0;
    this.writeLocal();
  }

  private step(op: NonNullable<ModulePacksView["operation"]> & { step: PackStep }): void {
    this.operation = op;
    this.emit();
  }

  async remove(req: { id: string }): Promise<ModulePacksView> {
    this.load();
    if (this.operation) throw new PackError("busy", `busy with ${this.operation.id}`);
    const id = req.id;
    // A local module: main's own dialog, which also asks about its data folder. A signed pack falls back to the bundled
    // copy of the same module, so its data stays without asking.
    const data = this.opts.local?.data;
    let deleteData = false;
    if (this.localState.trust[id] && data) {
      if (this.localBusy) return this.view();
      this.localBusy = true;
      try {
        const choice = await data.confirmRemove(id, data.has(id) ? data.bytes(id) : null);
        if (!choice) return this.view();
        deleteData = choice === "delete";
      } finally {
        this.localBusy = false;
      }
      // An install may have started while the dialog was open.
      const started = this.operation as ModulePacksView["operation"];
      if (started) throw new PackError("busy", `busy with ${started.id}`);
    }
    try {
      if (deleteData) await data!.delete(id);
      rmSync(join(this.opts.root, id), { recursive: true, force: true });
      this.verified.delete(id);
      this.broken = this.broken.filter((b) => b.id !== id);
      this.held = this.held.filter((h) => h.id !== id);
      delete this.state.active[id];
      this.writeState();
      if (this.localState.trust[id]) {
        delete this.localState.trust[id];
        this.writeLocal();
      }
      if (this.lastError?.id === id) this.lastError = null;
    } catch (error) {
      this.lastError = { id, action: "remove", message: errorText(error), code: null };
    }
    this.emit();
    return this.view();
  }

  /** Ids of installed packs that load now, signed or local (module data, §30.6). */
  installedIds(): string[] {
    this.load();
    return [...this.verified.keys()];
  }

  // ---- data files: read by main only, never served to a page ----

  /** A verified pack's file paths under `prefix` (the desk pet's art, §29). */
  dataPaths(id: string, prefix: string): string[] {
    this.load();
    return this.verified.get(id)?.pack.files.map((f) => f.path).filter((p) => p.startsWith(prefix)) ?? [];
  }

  /** A verified pack's file, hashed again on this read; a mismatch marks the pack broken. */
  dataFile(id: string, path: string): Buffer | null {
    this.load();
    const entry = this.verified.get(id);
    const file = entry?.pack.files.find((f) => f.path === path);
    return entry && file ? this.readVerified(entry, file) : null;
  }

  private readVerified(entry: Verified, file: Verified["pack"]["files"][number]): Buffer | null {
    let data: Buffer;
    try {
      data = readCapped(join(entry.dir, ...file.path.split("/")), LIMITS.fileBytes);
    } catch {
      return null;
    }
    if (data.length === file.size && sha256(data) === file.sha256) return data;
    this.verified.delete(entry.pack.id);
    this.broken.push({ id: entry.pack.id, version: entry.pack.version, error: `${file.path} changed after it was verified` });
    this.opts.log?.(`module pack ${entry.pack.id} ${entry.pack.version}: ${file.path} changed after it was verified`);
    this.emit();
    return null;
  }

  // ---- protocol ----

  /** The cutex-module:// handler: a verified pack's file, hashed again; 404 for anything else. */
  respond(request: Request): Response {
    this.load();
    const notFound = () => new Response("not found", { status: 404, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
    if (request.method !== "GET") return notFound();
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return notFound();
    }
    if (url.protocol !== `${MODULE_PACK_SCHEME}:` || url.hostname !== "pack" || url.search || url.username || url.port) return notFound();
    const parts = url.pathname.split("/").filter(Boolean).map((p) => {
      try {
        return decodeURIComponent(p);
      } catch {
        return "";
      }
    });
    const [id, version, ...rest] = parts;
    const path = rest.join("/");
    const entry = id ? this.verified.get(id) : undefined;
    if (!entry || entry.pack.version !== version) return notFound();
    const file = entry.pack.files.find((f) => f.path === path);
    if (!file || !(path.endsWith(".js") || path.endsWith(".css"))) return notFound();
    const data = this.readVerified(entry, file);
    if (!data) return notFound();
    return new Response(new Uint8Array(data), {
      status: 200,
      headers: {
        "Content-Type": path.endsWith(".css") ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }
}

// ---- small fs / network helpers ----

function exists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

function isPlainDir(path: string): boolean {
  try {
    const s = lstatSync(path);
    return s.isDirectory() && !s.isSymbolicLink();
  } catch {
    return false;
  }
}

function safeList(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/** Every regular file under `dir` as a `/` path; symlinks and other entries are refused. */
function listFiles(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) throw new Error(`${rel} is a symbolic link`);
    if (entry.isDirectory()) out.push(...listFiles(join(dir, entry.name), rel));
    else if (entry.isFile()) out.push(rel);
    else throw new Error(`${rel} is not a regular file`);
  }
  return out;
}

function readCapped(path: string, max: number): Buffer {
  const s = lstatSync(path);
  if (!s.isFile() || s.isSymbolicLink()) throw new Error(`${path} is not a regular file`);
  if (s.size > max) throw new Error(`${path} is larger than ${max} bytes`);
  return readFileSync(path);
}

/** GET a small file into memory, following redirects to allowed hosts only; classified errors. */
export async function fetchCapped(transport: Transport, url: string, max: number, extraOrigins: readonly string[]): Promise<Buffer> {
  let href = url;
  for (let hop = 0; ; hop++) {
    if (!downloadUrlAllowed(href, extraOrigins)) throw new FetchError("invalid", `refusing to download from ${new URL(href).origin}`);
    let res: TransportResponse;
    try {
      res = await transport(href, { headers: { "User-Agent": USER_AGENT, Accept: "application/octet-stream" }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    } catch (error) {
      throw new FetchError("unreachable", error instanceof ProxyAuthError ? error.message : `cannot reach ${new URL(href).host}: ${errorText(error)}`);
    }
    if (res.status >= 300 && res.status < 400) {
      res.cancel();
      const location = res.header("location");
      if (!location || hop >= MAX_REDIRECTS) throw new FetchError("unreachable", "bad redirect");
      href = new URL(location, href).href;
      continue;
    }
    if (res.status === 404) {
      res.cancel();
      throw new FetchError("noRelease", "no module index is published yet");
    }
    if (res.status < 200 || res.status >= 300) {
      res.cancel();
      throw new FetchError("unreachable", `${new URL(href).host} answered ${res.status}`);
    }
    const chunks: Uint8Array[] = [];
    let n = 0;
    try {
      for await (const chunk of res.body) {
        n += chunk.length;
        if (n > max) {
          res.cancel();
          throw new FetchError("invalid", `${url.split("/").pop()} is larger than ${max} bytes`);
        }
        chunks.push(chunk);
      }
    } catch (error) {
      if (error instanceof FetchError) throw error;
      throw new FetchError("unreachable", `reading ${url.split("/").pop()} failed: ${errorText(error)}`);
    }
    return Buffer.concat(chunks);
  }
}

import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Session } from "electron";
import {
  BROWSER_IDENTITY_NAME_MAX, browserAgentPartition, browserIdentityPartition, DEFAULT_BROWSER_IDENTITY_ACCESS, DEFAULT_BROWSER_IDENTITY_ID as DEFAULT_ID,
  DEFAULT_BROWSER_IDENTITY_PREFS, browserIdentitySyncColor, isBrowserIdentityColor, isBrowserIdentityIcon, isBrowserIdentityId, LEGACY_AGENT_IDENTITY_ID as LEGACY_ID,
  parseBrowserIdentityAccess, parseBrowserIdentityRequest, type BrowserIdentityAccess, type BrowserIdentityChange, type BrowserIdentityIcon,
  type BrowserIdentityLook, type BrowserIdentityLookChange, type BrowserIdentityPickedImage,
  type BrowserClearDataRequest, type BrowserIdentityColor, type BrowserIdentityPrefs, type BrowserIdentityState,
  type BrowserIdentityStorage, type BrowserIdentityView, type BrowserIdentityCleanup,
} from "../../../shared/browserIdentity";
import { writeFileAtomic } from "../../fileWrites";
import type { BrowserIdentityService, EmitBrowserIdentityEvent } from "./contract";
import type { BrowserIdentityImages } from "./images";
import { browserIdentityHostId, diskEntry, parseIdentityPartition, partitionBytes, partitionDirectory, partitionInventory, retirePartition } from "./disk";

/** A mark other than the initial, as the identity file keeps it (a picture by the hash of its stored version, ./images.ts). */
type StoredLook = { kind: "icon"; icon: BrowserIdentityIcon } | { kind: "image"; hash: string };
type Identity = Omit<BrowserIdentityView, "isDefault" | "hosts" | "openTabs" | "legacy" | "look"> & { look?: StoredLook };
/** 跨主机同步's mark (cutex `browser-identity-look-v1`): an icon travels; a picture stays on this desktop, so the directory
 *  sees the initial for it. A host without that feature never gets it (./sync.ts). */
export type BrowserIdentitySyncLook = { kind: "initial" } | { kind: "icon"; icon: string };
const syncLook = (look: StoredLook | undefined): BrowserIdentitySyncLook => (look?.kind === "icon" ? { kind: "icon", icon: look.icon } : { kind: "initial" });
const sameSyncLook = (a: BrowserIdentitySyncLook, b: BrowserIdentitySyncLook) => a.kind === b.kind && (a.kind === "initial" || a.icon === (b as { icon: string }).icon);
/** The first directory's push carries an icon; the initial is the unset value there anyway. */
const pushedLook = (look: StoredLook | undefined): { look?: BrowserIdentitySyncLook } => (look?.kind === "icon" ? { look: syncLook(look) } : {});
/**
 * A directory row's mark merged into this desktop's. Omitted: never set there, this desktop's stays. `initial`: cleared
 * there, so an icon goes; a picture stays (it is this desktop's own, and the directory sees the initial for it). An icon
 * this desktop draws is taken (over a picture too); one from a newer desktop that this one does not know leaves its own.
 */
function mergedLook(remote: BrowserIdentitySyncLook | undefined, local: StoredLook | undefined): StoredLook | undefined {
  if (!remote) return local;
  if (remote.kind === "initial") return local?.kind === "image" ? local : undefined;
  if (!isBrowserIdentityIcon(remote.icon)) return local;
  return local?.kind === "icon" && local.icon === remote.icon ? local : { kind: "icon", icon: remote.icon };
}
/** 「智能体共用（旧）」 (r308): the old shared agent pool, listed with the owner identities. `removed`: the owner removed it. */
type Legacy = Omit<Identity, "id"> & { removed?: true };
type Cell = { identityId: string; hostId: string };

/** 跨主机同步 (./sync.ts): one change waiting for the primary host's directory. `sent`: tried at least once, so a
 *  retry repeats the same body (the daemon answers a repeat with its snapshot); `expectedRevision` is fixed then. */
export interface DirectoryOutboxEntry {
  mutationId: string;
  kind: "create" | "update" | "delete";
  id: string;
  name?: string;
  color?: BrowserIdentityColor;
  look?: BrowserIdentitySyncLook;
  expectedRevision?: number;
  sent?: true;
  tries?: number;
}
/** A remote deletion whose local partitions (logins, site data) wait for the owner's 清除. */
interface DirectoryCleanup { identityId: string; name: string; color: BrowserIdentityColor | null; deletionRevision: number; partitions: string[] }
interface DirectoryFile { attached: boolean; outbox: DirectoryOutboxEntry[]; cleanups: DirectoryCleanup[] }
/** cutex r297 `GET /v2/browser-identities` (the fields this desktop reads). */
export interface BrowserIdentityDirectory {
  desktopRegistered: boolean;
  syncEnabled: boolean;
  revision: number;
  identities: { id: string; name: string; color: BrowserIdentityColor | null; look?: BrowserIdentitySyncLook; revision: number }[];
  deleted: { id: string; revision: number; requiresLocalCleanupConfirmation: boolean }[];
  peers: { instanceId: string; label: string; state: string; confirmedRevision: number | null; confirmedAt: string | null }[];
}
const MUTATION_ID = /^[a-f0-9]{32}$/;
const OUTBOX_MAX = 512;
const blankDirectory = (): DirectoryFile => ({ attached: false, outbox: [], cleanups: [] });
interface IdentityFile {
  version: 1;
  current: string;
  identities: Identity[];
  prefs: BrowserIdentityPrefs;
  tombstones: { id: string; updatedAt: number; revision: number }[];
  pendingPartitions: string[];
  knownHosts: string[];
  pendingHosts: string[];
  /** 跨主机同步; absent before the first directory was seen. */
  directory?: DirectoryFile;
  /** Absent: the defaults (nobody but the owner may use it). */
  legacy?: Legacy;
}

/** Identities this desktop creates itself; synced rows from other hosts may go beyond it (up to MAX_STORED). */
const MAX_IDENTITIES = 64;
const MAX_STORED = 2048;
const MAX_FILE_BYTES = 1024 * 1024;
const FILE = "browser-identities.json";
const defaultAccess = (): BrowserIdentityAccess => ({ ...DEFAULT_BROWSER_IDENTITY_ACCESS, chosen: [] });
const DEFAULT: Identity = { id: DEFAULT_ID, name: "个人", color: null, initial: "个", createdAt: 0, updatedAt: 0, revision: 0, access: defaultAccess() };
const LEGACY: Legacy = { name: "智能体共用（旧）", color: "slate", initial: "旧", createdAt: 0, updatedAt: 0, revision: 0, access: defaultAccess() };
/** Stored access: absent (before r308) = the defaults; anything malformed refuses the file. */
function storedAccess(v: unknown): BrowserIdentityAccess {
  if (v === undefined) return defaultAccess();
  const access = parseBrowserIdentityAccess(v);
  if (!access) throw Error("invalid_browser_identity_storage");
  return access;
}
function parseLegacy(v: unknown): Legacy | undefined {
  if (v === undefined) return undefined;
  const o = v as Partial<Legacy>;
  if (!o || typeof o !== "object" || typeof o.name !== "string" || !o.name.trim() || [...o.name].length > BROWSER_IDENTITY_NAME_MAX || /[\x00-\x1f\x7f]/.test(o.name)
    || !isBrowserIdentityColor(o.color) || !validInitial(o.initial) || !validTime(o.createdAt) || !validTime(o.updatedAt) || !validTime(o.revision)
    || o.revision >= Number.MAX_SAFE_INTEGER || o.removed !== undefined && o.removed !== true) throw Error("invalid_browser_identity_storage");
  return { name: o.name, color: o.color, initial: o.initial, createdAt: o.createdAt, updatedAt: o.updatedAt, revision: o.revision, access: storedAccess(o.access), ...storedLook(o.look), ...(o.removed ? { removed: true as const } : {}) };
}
const blank = (): IdentityFile => ({
  version: 1, current: DEFAULT_ID, identities: [DEFAULT], prefs: { ...DEFAULT_BROWSER_IDENTITY_PREFS },
  tombstones: [], pendingPartitions: [], knownHosts: [], pendingHosts: [],
});
const validTime = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const validInitial = (v: unknown): v is string => typeof v === "string" && [...v].length === 1 && !/[\s\x00-\x1f\x7f]/.test(v);
/** A stored look: absent = the initial; anything malformed refuses the file. */
function storedLook(v: unknown): { look?: StoredLook } {
  if (v === undefined) return {};
  const o = v as Record<string, unknown> | null;
  if (o && typeof o === "object" && o.kind === "icon" && Object.keys(o).length === 2 && isBrowserIdentityIcon(o.icon)) return { look: { kind: "icon", icon: o.icon } };
  if (o && typeof o === "object" && o.kind === "image" && Object.keys(o).length === 2 && typeof o.hash === "string" && /^[a-f0-9]{16}$/.test(o.hash)) return { look: { kind: "image", hash: o.hash } };
  throw Error("invalid_browser_identity_storage");
}

class IdentityStorage {
  private readonly file: string;
  readonly available: boolean;
  data: IdentityFile;
  accessRevision = 0;
  constructor(private readonly userData: string) {
    this.file = join(userData, FILE);
    this.data = blank();
    try {
      const info = diskEntry(this.file);
      if (info) {
        if (!info.isFile() || info.size > MAX_FILE_BYTES) throw Error("invalid_browser_identity_storage");
        const input = JSON.parse(readFileSync(this.file, "utf8")) as IdentityFile;
        if (input?.version !== 1 || !Array.isArray(input.identities) || input.identities.length > MAX_STORED
          || !Array.isArray(input.tombstones) || !Array.isArray(input.pendingPartitions) || !Array.isArray(input.knownHosts)
          || input.pendingHosts !== undefined && !Array.isArray(input.pendingHosts))
          throw Error("invalid_browser_identity_storage");
        const prefs = parseBrowserIdentityRequest({ op: "prefs", patch: input.prefs });
        const ids = new Set<string>();
        const identities = input.identities.map(item => {
          if (!item || !isBrowserIdentityId(item.id) || ids.has(item.id) || typeof item.name !== "string"
            || !item.name.trim() || [...item.name].length > BROWSER_IDENTITY_NAME_MAX || /[\x00-\x1f\x7f]/.test(item.name)
            || !validInitial(item.initial) || !validTime(item.createdAt) || !validTime(item.updatedAt)
            || !validTime(item.revision) || item.revision >= Number.MAX_SAFE_INTEGER
            || !(isBrowserIdentityColor(item.color) || item.id === DEFAULT_ID && item.color === null))
            throw Error("invalid_browser_identity_storage");
          ids.add(item.id);
          const { id, name, color, initial, createdAt, updatedAt, revision } = item;
          return { id, name, color, initial, createdAt, updatedAt, revision, access: storedAccess(item.access), ...storedLook(item.look) };
        });
        if (!ids.has(DEFAULT_ID) || !input.pendingPartitions.every(value => typeof value === "string" && parseIdentityPartition(value))
          || !input.knownHosts.every(browserIdentityHostId) || !(input.pendingHosts ?? []).every(browserIdentityHostId)
          || !input.tombstones.every(item =>
            item && isBrowserIdentityId(item.id) && !ids.has(item.id) && validTime(item.updatedAt) && validTime(item.revision)))
          throw Error("invalid_browser_identity_storage");
        this.data = {
          ...blank(), identities, current: ids.has(input.current) ? input.current : DEFAULT_ID,
          prefs: { ...DEFAULT_BROWSER_IDENTITY_PREFS, ...(prefs.op === "prefs" ? prefs.patch : {}) },
          knownHosts: [...new Set(input.knownHosts)], pendingPartitions: [...new Set(input.pendingPartitions)],
          pendingHosts: [...new Set(input.pendingHosts ?? [])],
          tombstones: input.tombstones.map(({ id, updatedAt, revision }) => ({ id, updatedAt, revision })),
          ...(input.directory !== undefined ? { directory: parseDirectoryFile(input.directory, ids) } : {}),
          ...(input.legacy !== undefined ? { legacy: parseLegacy(input.legacy) } : {}),
        };
      }
      this.available = true;
    } catch {
      // Corrupt settings cannot create a named login context or overwrite evidence.
      this.available = false;
    }
  }
  save(data: IdentityFile): void {
    if (!this.available) throw Error("browser_identity_storage_unavailable");
    const text = JSON.stringify(data);
    if (Buffer.byteLength(text) > MAX_FILE_BYTES) throw Error("browser_identity_storage_unavailable");
    const directory = diskEntry(this.userData);
    if (!directory) mkdirSync(this.userData, { recursive: true });
    else if (!directory.isDirectory()) throw Error("browser_identity_storage_unavailable");
    diskEntry(this.file); // A file swapped for a junction/symlink never becomes authoritative.
    writeFileAtomic(this.file, text);
    if (data.identities !== this.data.identities || data.legacy !== this.data.legacy) this.accessRevision++;
    this.data = data;
  }
}

/** An outbox mark as this desktop writes it: the initial, or an icon it draws. */
function validSyncLook(v: unknown): v is { kind: "initial" } | { kind: "icon"; icon: BrowserIdentityIcon } {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== "object") return false;
  return o.kind === "initial" ? Object.keys(o).length === 1 : o.kind === "icon" && Object.keys(o).length === 2 && isBrowserIdentityIcon(o.icon);
}

function parseDirectoryFile(raw: unknown, live: ReadonlySet<string>): DirectoryFile {
  const bad = () => Error("invalid_browser_identity_storage");
  if (!raw || typeof raw !== "object") throw bad();
  const o = raw as Partial<DirectoryFile>;
  if (typeof o.attached !== "boolean" || !Array.isArray(o.outbox) || o.outbox.length > OUTBOX_MAX || !Array.isArray(o.cleanups) || o.cleanups.length > MAX_STORED) throw bad();
  const outbox = o.outbox.map(e => {
    if (!e || !MUTATION_ID.test(e.mutationId) || !["create", "update", "delete"].includes(e.kind) || !isBrowserIdentityId(e.id)
      || e.name !== undefined && (typeof e.name !== "string" || !e.name.trim() || [...e.name].length > BROWSER_IDENTITY_NAME_MAX || /[\x00-\x1f\x7f]/.test(e.name))
      || e.color !== undefined && !isBrowserIdentityColor(e.color) || e.expectedRevision !== undefined && !validTime(e.expectedRevision)
      || e.look !== undefined && !validSyncLook(e.look)
      || e.sent !== undefined && e.sent !== true || e.tries !== undefined && !validTime(e.tries)) throw bad();
    const { mutationId, kind, id, name, color, look, expectedRevision, sent, tries } = e;
    return { mutationId, kind, id, ...(name !== undefined ? { name } : {}), ...(color !== undefined ? { color } : {}), ...(look ? { look: look.kind === "icon" ? { kind: "icon" as const, icon: look.icon } : { kind: "initial" as const } } : {}),
      ...(expectedRevision !== undefined ? { expectedRevision } : {}), ...(sent ? { sent } : {}), ...(tries !== undefined ? { tries } : {}) };
  });
  const cleanups = o.cleanups.map(c => {
    if (!c || !isBrowserIdentityId(c.identityId) || c.identityId === DEFAULT_ID || live.has(c.identityId) || typeof c.name !== "string" || [...c.name].length > BROWSER_IDENTITY_NAME_MAX
      || !(c.color === null || isBrowserIdentityColor(c.color)) || !validTime(c.deletionRevision) || !Array.isArray(c.partitions)
      || !c.partitions.every(p => typeof p === "string" && parseIdentityPartition(p)?.identityId === c.identityId)) throw bad();
    return { identityId: c.identityId, name: c.name, color: c.color, deletionRevision: c.deletionRevision, partitions: [...new Set(c.partitions)] };
  });
  return { attached: o.attached, outbox, cleanups };
}

const mutationId = () => randomBytes(16).toString("hex");
const firstChar = (name: string) => [...name][0] ?? "?";
const validRemoteName = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && [...v].length <= BROWSER_IDENTITY_NAME_MAX && !/[\x00-\x1f\x7f]/.test(v);

/** The old shared agent pool's partition directories (「智能体共用（旧）」), configured or not. */
function legacyInventory(sessionData: string): Cell[] {
  const root = join(sessionData, "Partitions");
  if (!diskEntry(sessionData)?.isDirectory() || !diskEntry(root)?.isDirectory()) return [];
  return readdirSync(root, { withFileTypes: true }).flatMap(entry => {
    const m = entry.isDirectory() ? /^browser-agent-(.+)$/.exec(entry.name) : null;
    return m && browserIdentityHostId(m[1]) ? [{ identityId: LEGACY_ID, hostId: m[1]! }] : [];
  });
}

/** Called before any Electron session can open a partition. Failure leaves the pending entry blocked. */
export function cleanDeletedBrowserPartitions(userData: string, sessionData: string): void {
  const storage = new IdentityStorage(userData);
  const pending = storage.data.pendingPartitions;
  if (!pending.length) return;
  const remaining = pending.filter(partition => {
    const cell = parseIdentityPartition(partition)!;
    try {
      retirePartition(sessionData, partitionDirectory(sessionData, cell.identityId, cell.hostId));
      return false;
    } catch { return true; }
  });
  if (remaining.length !== pending.length) storage.save({ ...storage.data, pendingPartitions: remaining });
}

interface IdentityOptions {
  userData: string;
  sessionData: string;
  hostIds(): readonly string[];
  tabs(): readonly { hostId: string; identityId?: string }[];
  session(partition: string): Session;
  close(identityId: string, hostId?: string): void;
  revoke(partition: string): void;
  /** With a host: only what is kept per identity and host (本机回环, certificate exceptions); site permissions are per
   *  identity (every host) and stay. Without: everything of the identity. */
  forgetAdmissions(identityId: string, hostId?: string): void;
  forgetHostAdmissions(hostId: string): void;
  reload(identityId: string, hostId: string): void;
  dropIdentity(identityId: string): Promise<void>;
  /** History of a host: every identity's, or one identity's. */
  dropHost(hostId: string, identityId?: string): Promise<void>;
  retentionChanged(): void;
  emit: EmitBrowserIdentityEvent;
  /** 跨主机同步: a change waits in the outbox / a cleanup item changed (./sync.ts drains and republishes). */
  directoryChanged?(): void;
  /** Identity pictures (./images.ts) and main's native file picker for them (null: cancelled); absent = no pictures. */
  images?: BrowserIdentityImages;
  pickImageFile?(): Promise<string | null>;
  now?: () => number;
}

export class BrowserIdentities implements BrowserIdentityService {
  private readonly storageFile: IdentityStorage;
  private readonly busy = new Set<string>();
  private readonly activeCells = new Map<string, Cell>();
  private readonly pendingHostWork = new Set<string>();
  private readonly now: () => number;
  private publishing = false;

  constructor(private readonly options: IdentityOptions) {
    this.storageFile = new IdentityStorage(options.userData);
    this.now = options.now ?? Date.now;
  }

  storageAvailable(): boolean { return this.storageFile.available; }
  has(id: string): boolean { return this.storageFile.data.identities.some(identity => identity.id === id); }
  current(): string { return this.storageFile.data.current; }
  preferences(): BrowserIdentityPrefs { return { ...this.storageFile.data.prefs }; }

  private require(id: string): Identity {
    const identity = this.storageFile.data.identities.find(row => row.id === id);
    if (!identity) throw Error("browser_identity_unavailable");
    return identity;
  }

  private cells(requireInventory = false): Cell[] {
    let inventory: Cell[] = [];
    try { inventory = partitionInventory(this.options.sessionData); }
    catch (error) { if (requireInventory) throw error; }
    const union = new Map(this.activeCells);
    for (const cell of inventory) union.set(browserIdentityPartition(cell.identityId, cell.hostId), cell);
    const owner = [...union.values()].filter(cell =>
      this.has(cell.identityId) && !this.storageFile.data.pendingPartitions.includes(browserIdentityPartition(cell.identityId, cell.hostId)));
    if (this.legacyRecord().removed) return owner;
    let legacy: Cell[] = [];
    try { legacy = legacyInventory(this.options.sessionData); } catch (error) { if (requireInventory) throw error; }
    return [...owner, ...legacy];
  }

  private view(row: Identity, tabs = this.options.tabs(), cells = this.cells()): BrowserIdentityView {
    const { look: stored, ...rest } = row;
    const look = this.lookView(row.id, stored);
    return {
      ...rest, ...(look ? { look } : {}), access: { ...row.access, chosen: row.access.chosen.map(c => ({ ...c })) }, isDefault: row.id === DEFAULT_ID,
      hosts: cells.filter(cell => cell.identityId === row.id).map(cell => cell.hostId).sort(),
      openTabs: tabs.filter(tab => tab.identityId === row.id).length,
      ...(row.id === LEGACY_ID ? { legacy: true as const } : {}),
    };
  }

  /** The view's mark; a picture whose file is gone draws as the initial. */
  private lookView(id: string, look: StoredLook | undefined): BrowserIdentityLook | undefined {
    if (look?.kind === "icon") return { kind: "icon", icon: look.icon };
    if (look?.kind !== "image") return undefined;
    const src = this.options.images?.src(id, look.hash);
    return src ? { kind: "image", src } : undefined;
  }

  /** Main's native picker → the squared picture, held for the next create / update; null when the owner cancelled. */
  async pickImage(): Promise<BrowserIdentityPickedImage | null> {
    const { images, pickImageFile } = this.options;
    if (!images || !pickImageFile) throw Error("unsupported_operation");
    const path = await pickImageFile();
    return path ? images.read(path) : null;
  }

  /** A look change as stored; a picture is written for `id` now (its token is used once). */
  private storeLook(id: string, change: BrowserIdentityLookChange): { look?: StoredLook } {
    if (change.kind === "initial") return {};
    if (change.kind === "icon") return { look: { kind: "icon", icon: change.icon } };
    const images = this.options.images;
    if (!images) throw Error("unsupported_operation");
    return { look: { kind: "image", hash: images.save(id, images.take(change.token)) } };
  }

  /** After a save: the picture file of an identity whose look is no longer a picture (or that is gone). */
  private dropImage(id: string, before: StoredLook | undefined, after: StoredLook | undefined): void {
    if (before?.kind === "image" && after?.kind !== "image") this.options.images?.drop(id);
  }

  private legacyRecord(): Legacy { return this.storageFile.data.legacy ?? LEGACY; }
  private legacyRow(): Identity { const { removed: _removed, ...rest } = this.legacyRecord(); return { id: LEGACY_ID, ...rest }; }
  /** Usable by the owner (and, as its access allows, agents): not removed and the settings file is readable. */
  legacyAvailable(): boolean { return !this.legacyRecord().removed && this.storageFile.available; }
  /** Listed when it holds data or tabs, or the owner already opened it to agents. */
  private legacyListed(tabs: readonly { hostId: string; identityId?: string }[], cells: Cell[]): boolean {
    if (!this.legacyAvailable()) return false;
    const access = this.legacyRecord().access;
    return access.assistants !== "none" || access.directors || cells.some(c => c.identityId === LEGACY_ID) || tabs.some(t => t.identityId === LEGACY_ID);
  }

  state(): BrowserIdentityState {
    const tabs = this.options.tabs(), cells = this.cells();
    const identities = this.storageFile.data.identities.map(row => this.view(row, tabs, cells));
    if (this.legacyListed(tabs, cells)) identities.push(this.view(this.legacyRow(), tabs, cells));
    return { identities, current: this.current() };
  }

  /** Changes synchronously when a saved directory can affect relay identity visibility. */
  get accessRevision(): number { return this.storageFile.accessRevision; }

  /** An owner identity's (or 「智能体共用（旧）」's) name and access, for main's admission of agents. */
  accessOf(id: string): { id: string; name: string; access: BrowserIdentityAccess; legacy: boolean } | undefined {
    if (id === LEGACY_ID) return this.legacyAvailable() ? { id, name: this.legacyRecord().name, access: this.legacyRecord().access, legacy: true } : undefined;
    const row = this.storageFile.data.identities.find(r => r.id === id);
    return row ? { id, name: row.name, access: row.access, legacy: false } : undefined;
  }

  /** Every identity an agent could be allowed into (the caller filters by access). */
  accessList(): { id: string; name: string; access: BrowserIdentityAccess; legacy: boolean }[] {
    const rows = this.storageFile.data.identities.map(r => ({ id: r.id, name: r.name, access: r.access, legacy: false }));
    return this.legacyAvailable() ? [...rows, { id: LEGACY_ID, name: this.legacyRecord().name, access: this.legacyRecord().access, legacy: true }] : rows;
  }

  async setAccess(id: string, expectedRevision: number, access: BrowserIdentityAccess): Promise<BrowserIdentityView> {
    const before = id === LEGACY_ID ? (this.legacyAvailable() ? this.legacyRow() : undefined) : this.storageFile.data.identities.find(r => r.id === id);
    if (!before) throw Error("browser_identity_unavailable");
    if (before.revision !== expectedRevision) throw Error("revision_conflict");
    const row: Identity = { ...before, access: { ...access, chosen: access.chosen.map(c => ({ ...c })) }, updatedAt: Math.max(this.now(), before.updatedAt + 1), revision: before.revision + 1 };
    const data = this.storageFile.data;
    // Desktop-local: never enqueued for 跨主机同步.
    if (id === LEGACY_ID) { const { id: _id, ...rest } = row; this.storageFile.save({ ...data, legacy: rest }); }
    else this.storageFile.save({ ...data, identities: data.identities.map(identity => identity.id === id ? row : identity) });
    this.changed();
    return this.view(row);
  }

  changed(): void {
    if (this.publishing || !this.storageAvailable()) return;
    this.publishing = true;
    queueMicrotask(() => {
      this.publishing = false;
      this.options.emit({ kind: "identities", state: this.state() });
    });
  }

  partition(identityId: string, hostId: string): string {
    if (identityId !== DEFAULT_ID && !this.storageAvailable()) throw Error("browser_identity_storage_unavailable");
    if (identityId === LEGACY_ID) {
      if (!this.legacyAvailable()) throw Error("browser_identity_unavailable");
      if (!this.options.hostIds().includes(hostId)) throw Error("stale_connection");
      if (this.busy.has(LEGACY_ID)) throw Error("browser_identity_unavailable");
      return browserAgentPartition(LEGACY_ID, hostId);
    }
    this.require(identityId);
    if (!this.options.hostIds().includes(hostId)) throw Error("stale_connection");
    const partition = browserIdentityPartition(identityId, hostId);
    if (this.busy.has(identityId) || this.storageFile.data.pendingPartitions.includes(partition)
      || this.storageFile.data.pendingHosts.includes(hostId)) throw Error("browser_identity_unavailable");
    return partition;
  }

  identityOfPartition(partition: string): Cell | undefined {
    const parsed = parseIdentityPartition(partition);
    if (!parsed) return;
    try { if (this.partition(parsed.identityId, parsed.hostId) === partition) return parsed; }
    catch { /* Retired or unavailable. */ }
  }

  /** 「智能体共用（旧）」's partition while it is usable (attach / network admission of the agent-class pool). */
  legacyOfPartition(partition: string): { key: string; hostId: string } | undefined {
    const m = /^persist:browser-agent-(.+)$/.exec(partition);
    if (!m || !this.legacyAvailable() || this.busy.has(LEGACY_ID) || !this.options.hostIds().includes(m[1]!)) return;
    return browserAgentPartition(LEGACY_ID, m[1]!) === partition ? { key: LEGACY_ID, hostId: m[1]! } : undefined;
  }

  used(partition: string): void {
    const cell = this.identityOfPartition(partition);
    if (!cell || this.activeCells.has(partition)) return;
    this.activeCells.set(partition, cell);
    this.changed();
  }

  async create(name: string, color: BrowserIdentityColor, initial?: string, look?: BrowserIdentityLookChange): Promise<BrowserIdentityView> {
    const data = this.storageFile.data;
    if (data.identities.length >= MAX_IDENTITIES) throw Error("browser_identity_limit");
    const now = this.now(), id = randomBytes(16).toString("hex");
    const row: Identity = { id, name, color, initial: initial ?? [...name][0]!, createdAt: now, updatedAt: now, revision: 1, access: defaultAccess(), ...(look ? this.storeLook(id, look) : {}) };
    this.storageFile.save({ ...data, identities: [...data.identities, row], ...this.enqueue(data, { kind: "create", id: row.id, name, color, ...pushedLook(row.look) }) });
    this.changed();
    this.options.directoryChanged?.();
    return this.view(row);
  }

  async update(id: string, expectedRevision: number, change: BrowserIdentityChange): Promise<BrowserIdentityView> {
    if (id === LEGACY_ID) {
      if (!this.legacyAvailable()) throw Error("browser_identity_unavailable");
      const before = this.legacyRow();
      if (before.revision !== expectedRevision) throw Error("revision_conflict");
      const { id: _id, look: _look, ...kept } = before;
      const look = change.look ? this.storeLook(LEGACY_ID, change.look) : before.look ? { look: before.look } : {};
      const rest = { ...kept, ...look, name: change.name ?? before.name, color: change.color ?? before.color, initial: change.initial ?? before.initial,
        updatedAt: Math.max(this.now(), before.updatedAt + 1), revision: before.revision + 1 };
      this.storageFile.save({ ...this.storageFile.data, legacy: rest });
      this.dropImage(LEGACY_ID, before.look, rest.look);
      this.changed();
      return this.view({ id: LEGACY_ID, ...rest });
    }
    const before = this.require(id);
    if (before.revision !== expectedRevision) throw Error("revision_conflict");
    const { look: _look, ...kept } = before;
    const row: Identity = {
      ...kept, ...(change.look ? this.storeLook(id, change.look) : before.look ? { look: before.look } : {}),
      name: change.name ?? before.name, color: change.color ?? before.color,
      initial: change.initial ?? before.initial, updatedAt: Math.max(this.now(), before.updatedAt + 1), revision: before.revision + 1,
    };
    const data = this.storageFile.data;
    const look = syncLook(row.look);
    const synced = { ...(row.name !== before.name ? { name: row.name } : {}), ...(row.color && row.color !== before.color ? { color: row.color } : {}),
      ...(change.look && !sameSyncLook(syncLook(before.look), look) ? { look } : {}) };
    this.storageFile.save({ ...data, identities: data.identities.map(identity => identity.id === id ? row : identity),
      ...(Object.keys(synced).length ? this.enqueue(data, { kind: "update", id, ...synced }) : {}) });
    this.dropImage(id, before.look, row.look);
    this.changed();
    if (Object.keys(synced).length) this.options.directoryChanged?.();
    return this.view(row);
  }

  async setCurrent(id: string): Promise<BrowserIdentityState> {
    if (id === LEGACY_ID) throw Error("legacy_identity");
    this.require(id);
    const data = this.storageFile.data;
    if (data.current !== id) {
      this.storageFile.save({ ...data, current: id });
      this.changed();
    }
    return this.state();
  }

  async prefs(patch?: Partial<BrowserIdentityPrefs>): Promise<BrowserIdentityPrefs> {
    const data = this.storageFile.data;
    if (patch && Object.keys(patch).length) {
      this.storageFile.save({ ...data, prefs: { ...data.prefs, ...patch } });
      if (patch.historyRetention !== undefined && patch.historyRetention !== data.prefs.historyRetention) this.options.retentionChanged();
    }
    return this.preferences();
  }

  async storage(id: string): Promise<BrowserIdentityStorage[]> {
    this.requireListed(id);
    const output: BrowserIdentityStorage[] = [];
    const configured = this.options.hostIds();
    for (const { hostId } of this.cells().filter(cell => cell.identityId === id)) {
      let siteDataBytes: number | null = null, cacheBytes: number | null = null;
      if (!configured.includes(hostId)) {
        // A leftover of a removed host: measured on disk (opening its session would recreate it).
        try { siteDataBytes = await partitionBytes(this.directoryOf(id, hostId)); } catch { /* not measurable */ }
        output.push({ hostId, siteDataBytes, cacheBytes: null, removedHost: true });
        continue;
      }
      try {
        const partition = this.partition(id, hostId);
        cacheBytes = await this.options.session(partition).getCacheSize();
        const total = await partitionBytes(this.directoryOf(id, hostId));
        siteDataBytes = Math.max(0, total - cacheBytes);
      } catch { /* A missing/removed host or inaccessible disk is not measurable. */ }
      output.push({ hostId, siteDataBytes, cacheBytes });
    }
    return output;
  }

  async signedInSites(id: string, hostId: string): Promise<string[]> {
    const partition = this.partition(id, hostId);
    const cookies = await this.options.session(partition).cookies.get({});
    if (this.partition(id, hostId) !== partition) return [];
    const domains = new Set<string>();
    for (const { domain } of cookies) {
      const normalized = domain?.toLowerCase().replace(/^\./, "");
      if (normalized && /^(?:[a-z0-9.-]{1,253}|\[[0-9a-f:]+\])$/.test(normalized)) domains.add(normalized);
    }
    return [...domains].sort();
  }

  async clearData(request: BrowserClearDataRequest): Promise<void> {
    const { identityId: id, hostId, types } = request;
    this.require(id);
    const origins = request.origins?.map(value => {
      const url = new URL(value);
      if (url.origin !== value || url.username || url.password || !["http:", "https:"].includes(url.protocol)) throw Error("invalid_browser_origin");
      return url.origin;
    });
    const dataTypes: NonNullable<Electron.ClearDataOptions["dataTypes"]> = [];
    if (types.includes("siteData")) dataTypes.push("cookies", "backgroundFetch", "fileSystems", "indexedDB", "localStorage", "serviceWorkers", "webSQL");
    if (types.includes("cache")) dataTypes.push("cache");
    if (!dataTypes.length) return;
    // 所有主机 = the configured hosts holding data; a removed host's leftover is cleared by clearLeftover.
    const configured = this.options.hostIds();
    const hosts = hostId === "all" ? this.cells().filter(cell => cell.identityId === id && configured.includes(cell.hostId)).map(cell => cell.hostId) : [hostId];
    for (const host of hosts) {
      const partition = this.partition(id, host);
      await this.options.session(partition).clearData({ dataTypes, ...(origins ? { origins, originMatchingMode: "origin-in-all-contexts" } : {}) });
      if (types.includes("siteData")) {
        const target = this.options.session(partition);
        if (origins) for (const origin of origins) await target.clearStorageData({ origin, storages: ["cachestorage"] });
        else await target.clearStorageData({ storages: ["cachestorage"] });
      }
      if (this.identityOfPartition(partition)) this.options.reload(id, host);
    }
    this.changed();
  }

  private requireListed(id: string): void { if (id === LEGACY_ID ? !this.legacyAvailable() : !this.has(id)) throw Error("browser_identity_unavailable"); }
  private partitionOf(id: string, hostId: string): string { return id === LEGACY_ID ? browserAgentPartition(LEGACY_ID, hostId) : browserIdentityPartition(id, hostId); }
  private directoryOf(id: string, hostId: string): string {
    return id === LEGACY_ID ? join(this.options.sessionData, "Partitions", `browser-agent-${hostId}`) : partitionDirectory(this.options.sessionData, id, hostId);
  }

  private async wipe(id: string): Promise<string[]> {
    const cells = this.cells(true).filter(cell => cell.identityId === id && (id !== LEGACY_ID || this.options.hostIds().includes(cell.hostId)));
    this.options.close(id);
    const partitions = cells.map(({ hostId }) => this.partitionOf(id, hostId));
    for (const partition of partitions) this.options.revoke(partition);
    for (const partition of partitions) {
      const target = this.options.session(partition);
      await target.clearData();
      await target.clearStorageData();
      await target.clearCache();
      await target.clearAuthCache();
    }
    this.options.forgetAdmissions(id);
    return partitions;
  }

  async signOut(id: string): Promise<void> {
    this.requireListed(id);
    if (this.busy.has(id)) throw Error("browser_identity_busy");
    this.busy.add(id);
    try { await this.wipe(id); }
    finally { this.busy.delete(id); this.changed(); }
  }

  async signOutHost(id: string, hostId: string): Promise<void> {
    const partition = this.partition(id, hostId);
    this.busy.add(id);
    try {
      this.options.close(id, hostId);
      this.options.revoke(partition);
      const target = this.options.session(partition);
      await target.clearData();
      await target.clearStorageData();
      await target.clearCache();
      await target.clearAuthCache();
      this.options.forgetAdmissions(id, hostId);
    } finally { this.busy.delete(id); this.changed(); }
  }

  async clearLeftover(id: string, hostId: string): Promise<void> {
    if (id === LEGACY_ID) throw Error("browser_identity_unavailable");
    this.require(id);
    if (this.busy.has(id)) throw Error("browser_identity_busy");
    if (this.options.hostIds().includes(hostId)) throw Error("host_configured");
    const partition = browserIdentityPartition(id, hostId);
    if (!this.cells(true).some(cell => cell.identityId === id && cell.hostId === hostId)) throw Error("browser_identity_unavailable");
    // Queued first (cleanDeletedBrowserPartitions removes it before any session opens at the next start, should
    // removing it now fail); this run never opened the session of a host that is not configured.
    const data = this.storageFile.data;
    this.storageFile.save({ ...data, pendingPartitions: [...new Set([...data.pendingPartitions, partition])] });
    this.activeCells.delete(partition);
    try {
      // Same checks as the startup cleanup: a symlink (diskEntry throws) or a non-directory stays queued.
      const directory = partitionDirectory(this.options.sessionData, id, hostId), info = diskEntry(directory);
      if (info && !info.isDirectory()) throw Error("browser_identity_storage_unavailable");
      if (info) rmSync(directory, { recursive: true });
      const now = this.storageFile.data;
      this.storageFile.save({ ...now, pendingPartitions: now.pendingPartitions.filter(p => p !== partition) });
    } catch { /* Left queued for the next start. */ }
    // The rest it left on that host: certificate exceptions / 本机回环 and its browsing history there.
    this.options.forgetAdmissions(id, hostId);
    await this.options.dropHost(hostId, id).catch(() => {});
    this.changed();
  }

  async remove(id: string): Promise<void> {
    if (id === LEGACY_ID) {
      // Its logins go; the entry stays gone (agents can never name it again). Not synced, so no tombstone.
      if (!this.legacyAvailable()) throw Error("browser_identity_unavailable");
      if (this.busy.has(id)) throw Error("browser_identity_busy");
      this.busy.add(id);
      try {
        await this.wipe(id);
        const { look, ...record } = this.legacyRecord();
        this.storageFile.save({ ...this.storageFile.data, legacy: { ...record, access: defaultAccess(), removed: true } });
        this.dropImage(LEGACY_ID, look, undefined);
      } finally { this.busy.delete(id); this.changed(); }
      return;
    }
    this.require(id);
    if (id === DEFAULT_ID) throw Error("default_identity");
    if (this.busy.has(id)) throw Error("browser_identity_busy");
    this.busy.add(id);
    try {
      const partitions = await this.wipe(id);
      await this.options.dropIdentity(id);
      const data = this.storageFile.data, row = this.require(id);
      this.storageFile.save({
        ...data, current: data.current === id ? DEFAULT_ID : data.current,
        identities: data.identities.filter(identity => identity.id !== id),
        tombstones: [...data.tombstones, { id, updatedAt: Math.max(this.now(), row.updatedAt + 1), revision: row.revision + 1 }],
        pendingPartitions: [...new Set([...data.pendingPartitions, ...partitions])],
        ...this.enqueue(data, { kind: "delete", id }),
      });
      for (const partition of partitions) this.activeCells.delete(partition);
      this.dropImage(id, row.look, undefined);
      this.options.directoryChanged?.();
    } finally { this.busy.delete(id); this.changed(); }
  }

  // ---------- 跨主机同步 (./sync.ts) ----------

  /** The outbox after one more local change (nothing before the first directory: that one imports everything). */
  private enqueue(data: IdentityFile, change: Omit<DirectoryOutboxEntry, "mutationId">): Pick<IdentityFile, "directory"> | Record<string, never> {
    const dir = data.directory;
    if (!dir?.attached) return {};
    let outbox = dir.outbox;
    if (change.kind === "update") {
      // Not yet sent: one update per identity carries the latest name / colour.
      const waiting = outbox.find(e => e.id === change.id && !e.sent && (e.kind === "update" || e.kind === "create"));
      if (waiting) return { directory: { ...dir, outbox: outbox.map(e => e === waiting ? { ...e, ...(change.name ? { name: change.name } : {}), ...(change.color ? { color: change.color } : {}), ...(change.look ? { look: change.look } : {}) } : e) } };
    }
    if (change.kind === "delete") {
      const unsentCreate = outbox.some(e => e.id === change.id && e.kind === "create" && !e.sent);
      outbox = outbox.filter(e => !(e.id === change.id && !e.sent));
      // Never reached the directory: nothing to delete there (and the id is never created again).
      if (unsentCreate) return { directory: { ...dir, outbox } };
    }
    if (outbox.length >= OUTBOX_MAX) outbox = outbox.slice(outbox.length - OUTBOX_MAX + 1);
    return { directory: { ...dir, outbox: [...outbox, { mutationId: mutationId(), ...change }] } };
  }

  directoryAttached(): boolean { return !!this.storageFile.data.directory?.attached; }
  directoryOutbox(): readonly DirectoryOutboxEntry[] { return this.storageFile.data.directory?.outbox ?? []; }

  /** One outbox entry after a send: replaced (`sent`, a new revision / id) or done (null). */
  directoryOutboxUpdate(id: string, next: DirectoryOutboxEntry | null): void {
    const data = this.storageFile.data, dir = data.directory;
    if (!dir || !dir.outbox.some(e => e.mutationId === id)) return;
    const outbox = next ? dir.outbox.map(e => e.mutationId === id ? next : e) : dir.outbox.filter(e => e.mutationId !== id);
    this.storageFile.save({ ...data, directory: { ...dir, outbox } });
  }

  cleanups(): BrowserIdentityCleanup[] {
    return (this.storageFile.data.directory?.cleanups ?? []).map(({ identityId, name, color, deletionRevision, partitions }) => ({
      identityId, name, color, deletionRevision, hosts: [...new Set(partitions.map(p => parseIdentityPartition(p)!.hostId))].sort(),
    }));
  }

  /**
   * Merges the primary host's directory. Names and colours follow it (not while this desktop's own change waits); new
   * identities appear; a deletion closes the identity's tabs, refuses its partitions at once and keeps their data for
   * the owner's 清除 when the daemon asks for that. The first directory imports this desktop's identities and deletions.
   */
  applyDirectory(snapshot: BrowserIdentityDirectory): { limit: boolean } {
    const data = this.storageFile.data;
    const dir = data.directory ?? blankDirectory();
    const waiting = new Set(dir.outbox.map(e => e.id));
    const deleted = new Map(snapshot.deleted.filter(d => isBrowserIdentityId(d.id) && d.id !== DEFAULT_ID).map(d => [d.id, d]));
    const remote = new Map(snapshot.identities.filter(r => isBrowserIdentityId(r.id) && !deleted.has(r.id)).map(r => [r.id, r]));
    const tombstoned = new Set([...data.tombstones.map(t => t.id), ...dir.cleanups.map(c => c.identityId)]);
    const now = this.now();
    let limit = false, changed = false;
    const outbox = [...dir.outbox];
    const identities: Identity[] = [];
    const removals: Identity[] = [];
    const lookChanges: { id: string; before: StoredLook | undefined; after: StoredLook | undefined }[] = [];
    for (const row of data.identities) {
      if (deleted.has(row.id) && !this.busy.has(row.id)) { removals.push(row); continue; }
      const r = remote.get(row.id);
      if (r && !waiting.has(row.id) && validRemoteName(r.name)) {
        // A null colour is the default's untouched one (no change ever clears a colour): this desktop's pick stays. An older
        // host keeps only the nearest of its six colours: that one also leaves this desktop's own colour as it is.
        const color = isBrowserIdentityColor(r.color) && !(row.color && r.color === browserIdentitySyncColor(row.color)) ? r.color : row.color;
        const look = mergedLook(r.look, row.look);
        if (r.name !== row.name || color !== row.color || look !== row.look) {
          changed = true;
          const { look: _look, ...kept } = row;
          if (look !== row.look) lookChanges.push({ id: row.id, before: row.look, after: look });
          identities.push({ ...kept, ...(look ? { look } : {}), name: r.name, color, initial: row.initial === firstChar(row.name) ? firstChar(r.name) : row.initial,
            updatedAt: Math.max(now, row.updatedAt + 1), revision: row.revision + 1 });
          continue;
        }
      }
      identities.push(row);
    }
    for (const r of remote.values()) {
      if (identities.some(row => row.id === r.id) || tombstoned.has(r.id) || r.id === DEFAULT_ID) continue;
      if (!validRemoteName(r.name) || !isBrowserIdentityColor(r.color)) continue;
      if (identities.length >= MAX_STORED) { limit = true; continue; }
      changed = true;
      identities.push({ id: r.id, name: r.name, color: r.color, initial: firstChar(r.name), createdAt: now, updatedAt: now, revision: 1, access: defaultAccess(),
        ...(r.look?.kind === "icon" && isBrowserIdentityIcon(r.look.icon) ? { look: { kind: "icon" as const, icon: r.look.icon } } : {}) });
    }
    if (!dir.attached) {
      // The first directory: this desktop's identities (existing ids) and deletions join it.
      for (const row of identities) {
        if (remote.has(row.id) || deleted.has(row.id) || waiting.has(row.id)) continue;
        if (row.id === DEFAULT_ID) outbox.push({ mutationId: mutationId(), kind: "update", id: DEFAULT_ID, name: row.name, ...(row.color ? { color: row.color } : {}), ...pushedLook(row.look), expectedRevision: 0 });
        else outbox.push({ mutationId: mutationId(), kind: "create", id: row.id, name: row.name, color: row.color!, ...pushedLook(row.look) });
      }
      for (const t of data.tombstones) {
        if (deleted.has(t.id) || waiting.has(t.id)) continue;
        outbox.push({ mutationId: mutationId(), kind: "delete", id: t.id });
      }
    }
    const cleanups = [...dir.cleanups];
    const tombstones = [...data.tombstones];
    let pendingPartitions = data.pendingPartitions, current = data.current;
    const dropped: string[] = [];
    for (const row of removals) {
      const d = deleted.get(row.id)!;
      const partitions = this.cells().filter(cell => cell.identityId === row.id).map(cell => browserIdentityPartition(row.id, cell.hostId));
      this.options.close(row.id);
      for (const partition of partitions) { this.options.revoke(partition); this.activeCells.delete(partition); }
      tombstones.push({ id: row.id, updatedAt: Math.max(now, row.updatedAt + 1), revision: d.revision });
      this.dropImage(row.id, row.look, undefined);
      if (current === row.id) current = DEFAULT_ID;
      if (!partitions.length) continue;
      if (d.requiresLocalCleanupConfirmation) cleanups.push({ identityId: row.id, name: row.name, color: row.color, deletionRevision: d.revision, partitions });
      else { pendingPartitions = [...new Set([...pendingPartitions, ...partitions])]; dropped.push(row.id); }
    }
    if (changed || removals.length || !dir.attached || outbox.length !== dir.outbox.length) {
      this.storageFile.save({ ...data, identities, tombstones, current, pendingPartitions,
        directory: { attached: true, outbox: outbox.slice(-OUTBOX_MAX), cleanups } });
      for (const c of lookChanges) this.dropImage(c.id, c.before, c.after);
      this.changed();
      if (removals.length) this.options.directoryChanged?.();
    }
    // The daemon recorded this desktop's own confirmed delete: its data goes without asking again.
    for (const id of dropped) void this.options.dropIdentity(id).catch(() => {});
    return { limit };
  }

  /** 清除 (the owner confirmed in place; ./sync.ts checked the gesture): the retained partitions, history and saved passwords. */
  async confirmCleanup(identityId: string, deletionRevision: number): Promise<void> {
    const item = this.storageFile.data.directory?.cleanups.find(c => c.identityId === identityId && c.deletionRevision === deletionRevision);
    if (!item) throw Error("browser_identity_cleanup_missing");
    if (this.busy.has(identityId)) throw Error("browser_identity_busy");
    this.busy.add(identityId);
    try {
      this.options.close(identityId);
      for (const partition of item.partitions) {
        this.options.revoke(partition);
        const target = this.options.session(partition);
        await target.clearData();
        await target.clearStorageData();
        await target.clearCache();
        await target.clearAuthCache();
      }
      await this.options.dropIdentity(identityId);
      this.options.forgetAdmissions(identityId);
      const data = this.storageFile.data, dir = data.directory!;
      this.storageFile.save({ ...data, pendingPartitions: [...new Set([...data.pendingPartitions, ...item.partitions])],
        directory: { ...dir, cleanups: dir.cleanups.filter(c => c !== item && !(c.identityId === identityId && c.deletionRevision === deletionRevision)) } });
    } finally { this.busy.delete(identityId); this.changed(); this.options.directoryChanged?.(); }
  }

  reconcileHosts(hostIds: readonly string[]): void {
    const data = this.storageFile.data;
    // A delayed publication can omit a host whose login partition already exists.
    // Only a fresh configuration read may authorize queuing that data for deletion.
    let configured = new Set(hostIds.filter(browserIdentityHostId));
    if (data.knownHosts.some(id => id !== "local" && !configured.has(id))) {
      configured = new Set(this.options.hostIds().filter(browserIdentityHostId));
    }
    // The built-in local host has no remove action. A temporarily absent local
    // connection still retires its guests, but must not erase its login data.
    if (data.knownHosts.includes("local")) configured.add("local");
    const next = [...configured].sort();
    const removed = data.knownHosts.filter(id => !next.includes(id));
    if (next.join() !== data.knownHosts.join()) try {
      const partitions = removed.flatMap(hostId => data.identities.map(row => browserIdentityPartition(row.id, hostId)));
      this.storageFile.save({ ...data, knownHosts: next, pendingPartitions: [...new Set([...data.pendingPartitions, ...partitions])],
        pendingHosts: [...new Set([...data.pendingHosts, ...removed])] });
    } catch { return; /* Retry persistence at the next host update. */ }
    for (const hostId of this.storageFile.data.pendingHosts) {
      if (!this.pendingHostWork.has(hostId)) void this.clearRemovedHost(hostId);
    }
  }

  private async clearRemovedHost(hostId: string): Promise<void> {
    this.pendingHostWork.add(hostId);
    try {
      for (const row of this.storageFile.data.identities) {
        const partition = browserIdentityPartition(row.id, hostId);
        this.options.close(row.id, hostId);
        this.options.revoke(partition);
        this.activeCells.delete(partition);
      }
      this.options.forgetHostAdmissions(hostId);
      await this.options.dropHost(hostId);
      const data = this.storageFile.data;
      this.storageFile.save({ ...data, pendingHosts: data.pendingHosts.filter(id => id !== hostId) });
      this.changed();
    } catch { /* Keep the pending host for retry. */ }
    finally { this.pendingHostWork.delete(hostId); }
  }
}

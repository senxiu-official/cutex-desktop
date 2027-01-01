// Agents' own browser identities (r308, browser-identities-v1). Each agent (one cutex session on one host) has one
// persistent identity, `persist:browser-ag-<h32>-<hostId>` with h32 = the first 32 hex of SHA-256(hostId NUL sessionId),
// and may open one-time identities, in-memory `browser-once-<random32>-<hostId>`, cleared when their last tab closes.
// The side file lists the persistent ones so the owner can open them (替它登录) and clear them; it holds no cookies.
// One-time identities never reach the disk.
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Session } from "electron";
import {
  AGENT_IDENTITY_KEY, browserAgentPartition, LEGACY_AGENT_IDENTITY_ID, ONCE_IDENTITY_KEY, parseBrowserAgentPartition,
  type BrowserAgentIdentityView,
} from "../../../shared/browserIdentity";
import { writeFileAtomic } from "../../fileWrites";
import { browserIdentityHostId, diskEntry, retirePartition } from "./disk";

const FILE = "browser-agent-identities.json";
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_ENTRIES = 2048;
/** Live one-time identities per agent and host. */
export const MAX_ONCE_PER_AGENT = 4;
const SESSION_ID = /^[A-Za-z0-9._:-]{1,200}$/;
const NAME_MAX = 200;

interface Entry { key: string; hostId: string; sessionId: string; agentName: string; createdAt: number; lastUsedAt: number }
interface AgentFile { version: 1; entries: Entry[]; pendingPartitions: string[] }
interface Once { key: string; hostId: string; sessionId: string | null }

/** The own identity key of an agent on a host. */
export function agentIdentityKey(hostId: string, sessionId: string): string {
  return `ag-${createHash("sha256").update(`${hostId}\0${sessionId}`).digest("hex").slice(0, 32)}`;
}

export function agentPartitionDirectory(sessionData: string, key: string, hostId: string): string {
  const partition = browserAgentPartition(key, hostId);
  if (!partition.startsWith("persist:")) throw Error("browser_identity_unavailable");
  return join(sessionData, "Partitions", partition.slice("persist:".length));
}

const validTime = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const validName = (v: unknown): v is string => typeof v === "string" && [...v].length <= NAME_MAX && !/[\x00-\x1f\x7f]/.test(v);

function readFile(userData: string): AgentFile {
  const file = join(userData, FILE), info = diskEntry(file);
  if (!info) return { version: 1, entries: [], pendingPartitions: [] };
  if (!info.isFile() || info.size > MAX_FILE_BYTES) throw Error("invalid_browser_identity_storage");
  const input = JSON.parse(readFileSync(file, "utf8")) as AgentFile;
  if (input?.version !== 1 || !Array.isArray(input.entries) || input.entries.length > MAX_ENTRIES || !Array.isArray(input.pendingPartitions)) throw Error("invalid_browser_identity_storage");
  const keys = new Set<string>();
  const entries = input.entries.map(e => {
    if (!e || !AGENT_IDENTITY_KEY.test(e.key) || keys.has(e.key) || !browserIdentityHostId(e.hostId) || typeof e.sessionId !== "string" || !SESSION_ID.test(e.sessionId)
      || agentIdentityKey(e.hostId, e.sessionId) !== e.key || !validName(e.agentName) || !validTime(e.createdAt) || !validTime(e.lastUsedAt)) throw Error("invalid_browser_identity_storage");
    keys.add(e.key);
    return { key: e.key, hostId: e.hostId, sessionId: e.sessionId, agentName: e.agentName, createdAt: e.createdAt, lastUsedAt: e.lastUsedAt };
  });
  const pendingPartitions = input.pendingPartitions.filter(p => typeof p === "string" && AGENT_IDENTITY_KEY.test(parseBrowserAgentPartition(p)?.key ?? ""));
  return { version: 1, entries, pendingPartitions: [...new Set(pendingPartitions)] };
}

/** Before any session opens: removes the partition directories of agent identities the owner cleared. */
export function cleanClearedAgentPartitions(userData: string, sessionData: string): void {
  let data: AgentFile;
  try { data = readFile(userData); } catch { return; }
  if (!data.pendingPartitions.length) return;
  const remaining = data.pendingPartitions.filter(partition => {
    const cell = parseBrowserAgentPartition(partition)!;
    if (data.entries.some(e => e.key === cell.key)) return false; // In use again: keep its data.
    try {
      retirePartition(sessionData, agentPartitionDirectory(sessionData, cell.key, cell.hostId));
      return false;
    } catch { return true; }
  });
  if (remaining.length !== data.pendingPartitions.length) {
    try { writeFileAtomic(join(userData, FILE), JSON.stringify({ ...data, pendingPartitions: remaining })); } catch { /* Retried at the next start. */ }
  }
}

export interface AgentIdentityOptions {
  userData: string;
  sessionData: string;
  hostIds(): readonly string[];
  session(partition: string): Session;
  /** Open tabs (any pool) with their agent-class key. */
  tabs(): readonly { hostId: string; agentIdentity?: string }[];
  /** Closes the tabs of an agent-class identity (all hosts, or one). */
  close(key: string, hostId?: string): void;
  /** A one-time identity's tab is being operated or opening now: createOnce's rollover leaves it alone. */
  onceInUse?(key: string): boolean;
  revoke(partition: string): void;
  /** Site permissions remembered for it. */
  forgetAdmissions(key: string): void;
  changed?(): void;
  now?: () => number;
}

export class BrowserAgentIdentities {
  private data: AgentFile;
  private readonly available: boolean;
  private readonly pendingAtStartup: Set<string>;
  private readonly once = new Map<string, Once>();
  private readonly busy = new Set<string>();
  private readonly now: () => number;

  constructor(private readonly options: AgentIdentityOptions) {
    this.now = options.now ?? Date.now;
    let data: AgentFile = { version: 1, entries: [], pendingPartitions: [] }, available = true;
    // Corrupt settings never create a login context nor overwrite the evidence: own identities fail closed.
    try { data = readFile(options.userData); } catch { available = false; }
    this.data = data;
    this.available = available;
    // Only a leftover from a failed startup cleanup blocks reuse. An identity cleared by
    // this instance already went through Chromium's live session cleanup.
    this.pendingAtStartup = new Set(data.pendingPartitions);
  }

  private save(data: AgentFile): void {
    if (!this.available) throw Error("browser_identity_unavailable");
    const text = JSON.stringify(data);
    if (Buffer.byteLength(text) > MAX_FILE_BYTES) throw Error("browser_identity_unavailable");
    const directory = diskEntry(this.options.userData);
    if (!directory) mkdirSync(this.options.userData, { recursive: true });
    else if (!directory.isDirectory()) throw Error("browser_identity_unavailable");
    const file = join(this.options.userData, FILE);
    diskEntry(file);
    writeFileAtomic(file, text);
    this.data = data;
  }

  /** The agent's own identity on its host, created (or renamed / touched) on use. */
  ensure(hostId: string, sessionId: string, agentName: string): { key: string; partition: string } {
    if (!this.options.hostIds().includes(hostId)) throw Error("stale_connection");
    if (!SESSION_ID.test(sessionId)) throw Error("browser_identity_unavailable");
    const key = agentIdentityKey(hostId, sessionId), now = this.now();
    if (this.busy.has(key)) throw Error("browser_identity_unavailable");
    const name = validName(agentName) ? agentName : "";
    const old = this.data.entries.find(e => e.key === key);
    if (!old && this.pendingAtStartup.has(browserAgentPartition(key, hostId))) throw Error("browser_identity_unavailable");
    if (!old && this.data.entries.length >= MAX_ENTRIES) throw Error("browser_identity_unavailable");
    // Touch at most once a minute; a rename is saved at once.
    if (!old || old.agentName !== name && name || now - old.lastUsedAt > 60_000) {
      const entry: Entry = old ? { ...old, agentName: name || old.agentName, lastUsedAt: now } : { key, hostId, sessionId, agentName: name, createdAt: now, lastUsedAt: now };
      const partition = browserAgentPartition(key, hostId);
      this.save({ ...this.data, entries: old ? this.data.entries.map(e => e.key === key ? entry : e) : [...this.data.entries, entry],
        pendingPartitions: this.data.pendingPartitions.filter(p => p !== partition) });
      if (!old) this.options.changed?.();
    }
    return { key, partition: browserAgentPartition(key, hostId) };
  }

  /**
   * A new one-time identity for this agent. At MAX_ONCE_PER_AGENT live it rolls over (owner 2026-12-10: no refusal for a
   * count): the agent's oldest one not in use is retired first — its tabs closed (their leases end with target_closed),
   * its data cleared. Only when every one is in use (operated or opening right now) does it refuse once_identity_limit.
   */
  createOnce(hostId: string, sessionId: string): { key: string; partition: string } {
    if (!this.options.hostIds().includes(hostId)) throw Error("stale_connection");
    const mine = [...this.once.values()].filter(o => o.hostId === hostId && o.sessionId === sessionId);
    if (mine.length >= MAX_ONCE_PER_AGENT) {
      const oldest = mine.find(o => !this.options.onceInUse?.(o.key));
      if (!oldest) throw Error("once_identity_limit");
      this.retireOnce(oldest);
    }
    const key = `once-${randomBytes(16).toString("hex")}`;
    this.once.set(key, { key, hostId, sessionId });
    return { key, partition: browserAgentPartition(key, hostId) };
  }

  /** A restored tab of a one-time identity this run did not create: an empty in-memory partition again, no agent. */
  adoptOnce(key: string, hostId: string): void {
    if (ONCE_IDENTITY_KEY.test(key) && !this.once.has(key) && this.options.hostIds().includes(hostId)) this.once.set(key, { key, hostId, sessionId: null });
  }

  /** The agent session a one-time identity belongs to (null: adopted after a restart). */
  onceOwner(key: string): { hostId: string; sessionId: string | null } | undefined {
    const o = this.once.get(key);
    return o ? { hostId: o.hostId, sessionId: o.sessionId } : undefined;
  }

  /** The last tab of a one-time identity closed: its data is cleared and the key is forgotten. */
  async releaseOnce(key: string): Promise<void> {
    const o = this.once.get(key);
    if (!o) return;
    if (this.options.tabs().some(t => t.agentIdentity === key)) return;
    await this.clearOnce(o);
  }

  /** Rollover: closes a one-time identity's tabs and forgets it now (its count frees at once); the data clears after. */
  private retireOnce(o: Once): void {
    this.options.close(o.key, o.hostId);
    void this.clearOnce(o).catch(() => {});
  }

  private async clearOnce(o: Once): Promise<void> {
    const key = o.key;
    if (this.once.get(key) !== o) return;
    this.once.delete(key);
    const partition = browserAgentPartition(key, o.hostId);
    this.options.revoke(partition);
    this.options.forgetAdmissions(key);
    try {
      const target = this.options.session(partition);
      await target.clearData();
      await target.clearStorageData();
      await target.clearCache();
      await target.clearAuthCache();
    } catch { /* In memory only: gone with the process anyway. */ }
  }

  has(key: string): boolean { return this.data.entries.some(e => e.key === key); }
  entry(key: string): Readonly<Entry> | undefined { return this.data.entries.find(e => e.key === key); }

  /** Live agent-class identity of a partition (own and one-time; 「智能体共用（旧）」 is the identity list's). */
  agentOfPartition(partition: string): { key: string; hostId: string } | undefined {
    const parsed = parseBrowserAgentPartition(partition);
    if (!parsed || parsed.key === LEGACY_AGENT_IDENTITY_ID || !this.options.hostIds().includes(parsed.hostId) || this.busy.has(parsed.key)) return;
    if (ONCE_IDENTITY_KEY.test(parsed.key)) return this.once.get(parsed.key)?.hostId === parsed.hostId ? parsed : undefined;
    const entry = this.entry(parsed.key);
    return entry?.hostId === parsed.hostId ? parsed : undefined;
  }

  /** The partition of an own identity the owner opens (替它登录): its own host only. */
  partition(key: string, hostId: string): string {
    const entry = this.entry(key);
    if (!entry || this.busy.has(key)) throw Error("browser_identity_unavailable");
    if (entry.hostId !== hostId || !this.options.hostIds().includes(hostId)) throw Error("stale_connection");
    return browserAgentPartition(key, hostId);
  }

  list(): BrowserAgentIdentityView[] {
    const tabs = this.options.tabs();
    return this.data.entries.map(e => ({ ...e, openTabs: tabs.filter(t => t.agentIdentity === e.key).length }))
      .sort((a, b) => b.lastUsedAt - a.lastUsedAt);
  }

  async signedInSites(key: string, hostId: string): Promise<string[]> {
    const partition = this.partition(key, hostId);
    const cookies = await this.options.session(partition).cookies.get({});
    const domains = new Set<string>();
    for (const { domain } of cookies) {
      const normalized = domain?.toLowerCase().replace(/^\./, "");
      if (normalized && /^(?:[a-z0-9.-]{1,253}|\[[0-9a-f:]+\])$/.test(normalized)) domains.add(normalized);
    }
    return [...domains].sort().slice(0, 50);
  }

  /** Closes its tabs, clears its partition and forgets it (the directory goes at the next start). */
  async clear(key: string): Promise<void> {
    const entry = this.entry(key);
    if (!entry) throw Error("browser_identity_unavailable");
    if (this.busy.has(key)) throw Error("browser_identity_busy");
    this.busy.add(key);
    try {
      const partition = browserAgentPartition(key, entry.hostId);
      this.options.close(key);
      this.options.revoke(partition);
      if (this.options.hostIds().includes(entry.hostId)) {
        const target = this.options.session(partition);
        await target.clearData();
        await target.clearStorageData();
        await target.clearCache();
        await target.clearAuthCache();
      }
      this.options.forgetAdmissions(key);
      this.save({ ...this.data, entries: this.data.entries.filter(e => e.key !== key), pendingPartitions: [...new Set([...this.data.pendingPartitions, partition])] });
    } finally { this.busy.delete(key); this.options.changed?.(); }
  }
}

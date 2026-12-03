import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { AGENT_IDENTITY_KEY, DEFAULT_BROWSER_IDENTITY_ID as DEFAULT_ID, isBrowserIdentityId, LEGACY_AGENT_IDENTITY_ID as LEGACY, ONCE_IDENTITY_KEY } from "../../shared/browserIdentity";
import { BrowserRelayError } from "./relayTypes";
export interface BrowserTabIdentityStorage { read(): string | undefined; write(content: string): void; reset?(content: string): void }
/** Nonsecret provenance only. A restored agent tab can never silently enter the owner's partition. Version 4 (r308): an
 *  agent row names its agent-class identity (legacy-agent | ag- | once- key); older rows are the old shared pool. */
const isAgentKey = (v: unknown): v is string => v === LEGACY || typeof v === "string" && (AGENT_IDENTITY_KEY.test(v) || ONCE_IDENTITY_KEY.test(v));
/** Agent rows dropped at once when the list is full (owner 2026-10-23). */
const AGENT_EVICT_BATCH = 512;
/** `open`: the tabs open now (main's registry); their rows are never dropped. */
export function createBrowserTabIdentity(storage: BrowserTabIdentityStorage, options: { open?: () => readonly { hostId: string; tabKey: string }[] } = {}) {
  const entries = new Map<string, string>(); let owners = new Map<string, string>(); let loaded = false, degraded = false, strict = false;
  const key = (hostId: string, tabKey: string) => { if (!/^[A-Za-z0-9._:-]{1,128}$/.test(hostId) || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tabKey)) throw Error("invalid_browser_identity"); return JSON.stringify([hostId, tabKey]); };
  function load(): void {
    if (loaded) return;
    try {
      const raw = storage.read();
      if (raw !== undefined) {
        if (Buffer.byteLength(raw) > 1024 * 1024) throw Error("invalid_browser_identity");
        const value: unknown = JSON.parse(raw);
        const readRows = (rows: unknown, target: Map<string, string>, keyed = false) => {
          if (!Array.isArray(rows) || rows.length > 4096) throw Error("invalid_browser_identity");
          for (const item of rows) {
            if (!Array.isArray(item) || item.length !== (keyed ? 3 : 2) || typeof item[0] !== "string" || typeof item[1] !== "string" || keyed && !isAgentKey(item[2])) throw Error("invalid_browser_identity");
            const id = key(item[0], item[1]);
            if (target.has(id)) throw Error("invalid_browser_identity");
            target.set(id, keyed ? item[2] as string : LEGACY);
          }
        };
        if (Array.isArray(value)) readRows(value, entries); // Healthy legacy store: absent rows were owner tabs.
        else {
          const v = value as Record<string, unknown> | null;
          if (!v || (v.version !== 2 && v.version !== 3 && v.version !== 4) || typeof v.strict !== "boolean" || v.version === 2 && !v.strict
            || Object.keys(v).some(k => !["version", "strict", "agent", "owner"].includes(k))) throw Error("invalid_browser_identity");
          strict = v.strict; readRows(v.agent, entries, v.version === 4);
          if (!Array.isArray(v.owner) || v.owner.length > 4096) throw Error("invalid_browser_identity");
          for (const item of v.owner) {
            if (!Array.isArray(item) || item.length !== (v.version === 2 ? 2 : 3)
              || typeof item[0] !== "string" || typeof item[1] !== "string") throw Error("invalid_browser_identity");
            const identityId: unknown = v.version === 2 ? DEFAULT_ID : item[2], id = key(item[0], item[1]);
            if (!isBrowserIdentityId(identityId) || entries.has(id) || owners.has(id)) throw Error("invalid_browser_identity");
            owners.set(id, identityId);
          }
        }
      }
    } catch { entries.clear(); owners.clear(); degraded = true; }
    // Preserve corrupt evidence. Unknown identities must use the isolated pool,
    // never be reclassified as owner-cookie tabs after a failed provenance read.
    loaded = true;
  }
  const rows = (set: Iterable<string>) => [...set].map(value => JSON.parse(value) as [string, string]);
  const keyedRows = (map: Map<string, string>) => [...map].map(([id, value]) => [...JSON.parse(id) as [string, string], value]);
  // The oldest format that holds the rows: an older desktop still reads a store without new identities.
  const encode = (agent: Map<string, string>, owner = owners) => {
    if ([...agent.values()].some(k => k !== LEGACY)) return JSON.stringify({ version: 4, strict, agent: keyedRows(agent), owner: keyedRows(owner) });
    if ([...owner.values()].some(identityId => identityId !== DEFAULT_ID)) {
      return JSON.stringify({ version: 3, strict, agent: rows(agent.keys()), owner: keyedRows(owner) });
    }
    return JSON.stringify(strict ? { version: 2, strict: true, agent: rows(agent.keys()), owner: rows(owner.keys()) } : rows(agent.keys()));
  };
  function write(next: Map<string, string>, owner = owners): void {
    if (degraded) return;
    try { const content = encode(next, owner); if (Buffer.byteLength(content) > 1024 * 1024) throw Error("size"); storage.write(content); }
    catch { throw new BrowserRelayError("browser_identity_unavailable"); }
  }
  return {
    degraded(): boolean { load(); return degraded; },
    requiresProof(): boolean { load(); return degraded || strict; },
    unproven(hostId: string, tabKey: string): boolean { load(); const id = key(hostId, tabKey); return !owners.has(id) && !entries.has(id) && (degraded || strict); },
    owner(hostId: string, tabKey: string): boolean { load(); return owners.has(key(hostId, tabKey)); },
    identity(hostId: string, tabKey: string): string | undefined { load(); return owners.get(key(hostId, tabKey)); },
    agent(hostId: string, tabKey: string): boolean { load(); const id = key(hostId, tabKey); return entries.has(id) || (!owners.has(id) && (degraded || strict)); },
    /** The agent-class identity of a proven agent row (undefined: no row, e.g. an unproven key in a strict store). */
    agentKey(hostId: string, tabKey: string): string | undefined { load(); return entries.get(key(hostId, tabKey)); },
    registerOwner(hostId: string, tabKey: string, identityId = DEFAULT_ID): void {
      load(); const id = key(hostId, tabKey);
      const previous = owners.get(id);
      if (entries.has(id) || previous !== undefined && previous !== identityId || !isBrowserIdentityId(identityId)) throw new BrowserRelayError("permission_denied");
      if (identityId !== DEFAULT_ID && degraded) throw new BrowserRelayError("browser_identity_unavailable");
      if (previous !== undefined && [...owners.keys()].at(-1) === id) return;
      const next = new Map(owners); next.delete(id); next.set(id, identityId);
      if (next.size > 4096) {
        // Lost default provenance can only restore in the same default pool or degrade to the
        // agent pool. A named identity's provenance must never fall back to the default pool.
        const oldestDefault = [...next].find(([key, value]) => key !== id && value === DEFAULT_ID);
        if (!oldestDefault) throw new BrowserRelayError("browser_identity_unavailable");
        next.delete(oldestDefault[0]);
      }
      if (strict || [...next.values()].some(value => value !== DEFAULT_ID)) write(entries, next);
      owners = next;
    },
    reset(known: { hostId: string; tabKey: string; pool: "owner" | "agent"; identityId?: string; agentIdentity?: string }[]): void {
      load();
      if (!degraded) return; // No destructive rewrite of a healthy store.
      const agent = new Map(entries), owner = new Map(owners);
      for (const record of known) {
        // Legacy non-UUID live tabs stay trusted in memory, never weaken the persisted key grammar.
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(record.tabKey)) continue;
        const id = key(record.hostId, record.tabKey);
        if (record.pool === "agent") { agent.set(id, isAgentKey(record.agentIdentity) ? record.agentIdentity : LEGACY); owner.delete(id); } else if (!agent.has(id)) owner.set(id, record.identityId ?? DEFAULT_ID);
      }
      while (owner.size > 4096) owner.delete(owner.keys().next().value!);
      if (agent.size > 4096 || !storage.reset) throw new BrowserRelayError("browser_identity_unavailable");
      strict = true;
      try { const content = encode(agent, owner);
        if (Buffer.byteLength(content) > 1024 * 1024) throw Error("size"); storage.reset(content); }
      catch { throw new BrowserRelayError("browser_identity_unavailable"); }
      entries.clear(); owners = owner; for (const [id, k] of agent) entries.set(id, k);
      strict = true; degraded = false;
    },
    register(hostId: string, tabKey: string, agentKey: string = LEGACY): boolean {
      load(); const id = key(hostId, tabKey); if (owners.has(id) || !isAgentKey(agentKey)) throw new BrowserRelayError("permission_denied");
      if (entries.has(id)) { if (entries.get(id) !== agentKey) throw new BrowserRelayError("permission_denied"); return false; }
      if (entries.size >= 4096) {
        // Owner 2026-10-23: the list no longer fills up for good. The oldest rows of agent tabs not open now go, and the
        // store becomes strict: there an unknown tab key falls into the isolated agent pool and needs proof, never the
        // owner's cookies, so a dropped row fails closed exactly like the tombstone it replaces.
        const open = new Set((options.open?.() ?? []).flatMap(r => { try { return [key(r.hostId, r.tabKey)]; } catch { return []; } }));
        const drop = [...entries.keys()].filter(row => !open.has(row)).slice(0, AGENT_EVICT_BATCH);
        if (!drop.length) throw new BrowserRelayError("lease_limit");
        const next = new Map(entries); for (const row of drop) next.delete(row); next.set(id, agentKey);
        const wasStrict = strict; strict = true;
        try { write(next); } catch (error) { strict = wasStrict; throw error; }
        entries.clear(); for (const [row, k] of next) entries.set(row, k); return true;
      }
      const next = new Map(entries).set(id, agentKey); write(next); entries.set(id, agentKey); return true;
    },
    rollback(hostId: string, tabKey: string): void { load(); const id = key(hostId, tabKey); if (!entries.has(id)) return; const next = new Map(entries); next.delete(id); write(next); entries.delete(id); },
    // Provenance tombstones survive close. Reviving stale renderer state must not cross into owner cookies: agent
    // rows are dropped only when the list is full, only for tabs not open, and only in strict mode (register).
  };
}
export function browserTabIdentityStorage(userData: string): BrowserTabIdentityStorage {
  const directory = resolve(userData), file = join(directory, "browser-tab-origins.json");
  function check(): void {
    // Walk from the store file to the root and reject any symlinked component. On macOS the walk
    // legitimately crosses the system symlinks /var, /tmp and /etc (-> /private/*); everything else
    // — including any component between the store file and such a system link — must be a real
    // directory entry, so a swapped store or directory still fails closed.
    const systemLinks = process.platform === "darwin" ? ["/var", "/tmp", "/etc"] : [];
    for (let current = file; ; current = dirname(current)) {
      if (existsSync(current) && lstatSync(current).isSymbolicLink() && !systemLinks.includes(current)) throw Error("invalid_browser_identity");
      if (dirname(current) === current) break;
    }
  }
  return {
    read() { check(); if (!existsSync(file)) {
      if (existsSync(directory) && readdirSync(directory).some(name => /^browser-tab-origins\.corrupt-.*\.json$/.test(name))) throw Error("invalid_browser_identity");
      return;
    } const stat = lstatSync(file); if (!stat.isFile() || stat.size > 1024 * 1024) throw Error("invalid_browser_identity"); return readFileSync(file, "utf8"); },
    write(content) { check(); mkdirSync(directory, { recursive: true }); const temporary = join(directory, `browser-tab-origins-${randomUUID()}.tmp`); writeFileSync(temporary, content, { encoding: "utf8", flag: "wx", mode: 0o600 }); check(); renameSync(temporary, file); },
    reset(content) {
      check(); mkdirSync(directory, { recursive: true });
      // Prepare the restrictive replacement before moving the original. Archive uses a same-dir
      // rename, preserving original bytes/ACL. A failed replacement leaves the archive intact.
      const temporary = join(directory, `browser-tab-origins-${randomUUID()}.tmp`);
      writeFileSync(temporary, content, { encoding: "utf8", flag: "wx", mode: 0o600 });
      try { check();
      if (existsSync(file)) {
        if (!lstatSync(file).isFile()) throw Error("invalid_browser_identity");
        const archive = join(directory, `browser-tab-origins.corrupt-${randomUUID()}.json`);
        renameSync(file, archive);
        try { renameSync(temporary, file); }
        catch (error) { try { if (!existsSync(file)) renameSync(archive, file); } catch { /* Preserve archived bytes; caller stays degraded. */ } throw error; }
      } else renameSync(temporary, file);
      } finally { if (existsSync(temporary)) { try { unlinkSync(temporary); } catch { /* Only this operation's exact temp path. */ } } }
    },
  };
}

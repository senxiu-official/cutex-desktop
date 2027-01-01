import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { AuthInfo, Session } from "electron";
import {
  BROWSER_EGRESS_EXIT_NAME_MAX, browserEgressExitFields, hasBrowserEgressCredentialText,
  isBrowserEgressExitId, type BrowserEgressExitView, type BrowserEgressReason, type BrowserIdentityEgressBridge,
  type BrowserIdentityEgressSelection, type BrowserIdentityEgressState,
} from "../../shared/browserEgress";
import { DEFAULT_BROWSER_IDENTITY_ID, isBrowserIdentityId } from "../../shared/browserIdentity";
import { isProxyParseError, parseProxyUrl, type ParsedProxyUrl } from "../../shared/proxy";
import { writeFileAtomic } from "../fileWrites";
import { createBrowserEgress } from "./egress";
import type { BrowserUpstreamProxy } from "./egressUpstream";
import { isIP } from "node:net";
import { isPublicEgressAddress } from "./egressAddress";

type Exit = Omit<BrowserEgressExitView, "hasCredentials"> & { encrypted?: string };
type Settings = { version: 2; exits: Exit[] };
type Binding = string | null | false; // false: the identity has a binding file that cannot be read.
type Controller = ReturnType<typeof createBrowserEgress>;
type Entry = { id: string; controller?: Controller; pending?: Promise<void>; ready: boolean; dns?: "desktop" | "proxy" };
type Options = Parameters<typeof createBrowserEgress>[0] & {
  file: string;
  identityIds(): string[];
  changed(state: BrowserIdentityEgressState): void;
  seal(secret: string): string;
  unseal(sealed: string): string;
  confirmImport(): Promise<boolean>;
  confirmReset?(): Promise<boolean>;
  clipboardText(): string | Promise<string>;
  clearClipboardIfUnchanged?(text: string): Promise<void>;
  isLocalExitAddress?(address: string): boolean;
};

function namedIdentity(id: unknown): id is string {
  return isBrowserIdentityId(id) && id !== DEFAULT_BROWSER_IDENTITY_ID;
}

function endpoint(text: string, withCredentials = false): ParsedProxyUrl & { scheme: "http" | "socks5" } {
  const error = () => new Error(withCredentials ? "invalid_credentials" : "invalid_endpoint");
  if (text.length > (withCredentials ? 2048 : 512) || !/^(?:http|socks5):\/\//i.test(text.trim())
    || /[\u0000-\u0020\u007f\\?#]/u.test(text.trim())) throw error();
  const parsed = parseProxyUrl(text);
  if (isProxyParseError(parsed) || (parsed.scheme !== "http" && parsed.scheme !== "socks5")
    || parsed.port < 1 || parsed.port > 65535) throw error();
  if (withCredentials) {
    if (parsed.scheme !== "http" || !parsed.username || !parsed.password
      || /[:\u0000-\u001f\u007f]/u.test(parsed.username) || /[\u0000-\u001f\u007f]/u.test(parsed.password)) throw error();
  } else if (text.includes("@")) throw error();
  return { ...parsed, scheme: parsed.scheme };
}

function missing(error: unknown) { return (error as NodeJS.ErrnoException)?.code === "ENOENT"; }

function load(file: string, migrate: (id: string, binding: Binding) => void): Settings {
  let text: string;
  try { text = readFileSync(file, "utf8"); }
  catch (error) {
    if (missing(error)) return { version: 2, exits: [] };
    throw error;
  }
  const data = JSON.parse(text) as { version?: unknown; exits?: Exit[]; bindings?: unknown };
  if (!data || (data.version !== 1 && data.version !== 2)) throw new Error("egress_storage_failed");
  if (data.version === 1 && data.bindings && typeof data.bindings === "object" && !Array.isArray(data.bindings)) {
    for (const [id, value] of Object.entries(data.bindings)) {
      if (namedIdentity(id)) migrate(id, isBrowserEgressExitId(value) ? value : false);
    }
  }
  if (!Array.isArray(data.exits)) throw new Error("egress_storage_failed");
  let scrubbed = false;
  const exits = data.exits.map(row => {
    if (!row || !isBrowserEgressExitId(row.id) || typeof row.name !== "string" || typeof row.endpoint !== "string"
      || (row.encrypted !== undefined && (typeof row.encrypted !== "string" || !row.encrypted))) throw new Error("egress_storage_failed");
    const display = endpoint(row.endpoint).display;
    const sensitive = hasBrowserEgressCredentialText(row.name);
    scrubbed ||= sensitive;
    return { id: row.id, name: sensitive ? display.slice(0, BROWSER_EGRESS_EXIT_NAME_MAX) : row.name, endpoint: display, encrypted: row.encrypted };
  });
  if (new Set(exits.map(row => row.id)).size !== exits.length) throw new Error("egress_storage_failed");
  const next: Settings = { version: 2, exits };
  if (data.version === 1 || scrubbed) writeFileAtomic(file, JSON.stringify(next));
  return next;
}

/** Named identities get a listener per active partition even in inherit mode, so a switch
 * can retire all of its live sockets without affecting a different identity. */
export function createIdentityBrowserEgress(options: Options) {
  const baseline = createBrowserEgress({ ...options, connectionBudget: { active: 0 } });
  const entries = new Map<Session, Entry>();
  const budgets = new Map<string, { active: number }>();
  const failures = new Map<string, BrowserEgressReason>();
  const bindingsDirectory = `${options.file}.bindings`;
  const bindings = new Map<string, Binding>();
  let sequence = 0, loaded: Settings | undefined, damaged = false;
  const bindingFile = (id: string) => join(bindingsDirectory, `${id}.json`);
  function readBinding(id: string): Binding {
    try {
      const value: unknown = JSON.parse(readFileSync(bindingFile(id), "utf8"));
      return isBrowserEgressExitId(value) ? value : false;
    } catch (error) { return missing(error) ? null : false; }
  }
  function writeBinding(id: string, value: Binding) {
    try {
      if (value === null) {
        try { unlinkSync(bindingFile(id)); } catch (error) { if (!missing(error)) throw error; }
      } else {
        mkdirSync(bindingsDirectory, { recursive: true });
        writeFileAtomic(bindingFile(id), JSON.stringify(value));
      }
    } catch { throw new Error("egress_storage_failed"); }
    bindings.set(id, value);
  }
  const settings = () => {
    if (!loaded) {
      try {
        loaded = load(options.file, (id, value) => {
          if (readBinding(id) === null) writeBinding(id, value);
        });
      } catch { damaged = true; loaded = { version: 2, exits: [] }; }
    }
    return loaded;
  };
  const exit = (id: string) => settings().exits.find(row => row.id === id);
  const selection = (id: string): Binding => {
    settings();
    if (!bindings.has(id)) bindings.set(id, readBinding(id));
    return bindings.get(id) ?? null;
  };
  const entryList = (id: string) => [...entries].filter(([, entry]) => entry.id === id);
  const reason = (id: string): BrowserEgressReason | undefined => {
    const exitId = selection(id);
    if (exitId === null) return;
    if (damaged || exitId === false) return "storage_damaged";
    if (!options.isEnabled()) return "external_disabled";
    if (!exit(exitId)) return "exit_missing";
    return failures.get(id);
  };
  const status = (id: string): BrowserIdentityEgressSelection => {
    const binding = selection(id);
    const exitId = binding || null;
    const paused = reason(id);
    const publicDns = exitId ? dnsMode(id, exit(exitId)) : undefined;
    if (paused) return { exitId, status: "paused", reason: paused, ...(publicDns ? { publicDns } : {}) };
    if (exitId === null) return { exitId, status: "inherit" };
    const active = entryList(id).map(([, entry]) => entry);
    return { exitId, status: active.some(entry => !!entry.pending) ? "switching"
      : active.some(entry => entry.ready) ? "ready" : "idle", publicDns };
  };
  function dnsMode(id: string, node: Exit | undefined) {
    const observed = entryList(id).map(([, entry]) => entry.dns);
    if (observed.includes("desktop")) return "desktop";
    if (observed.includes("proxy")) return "proxy";
    const hostname = node && endpoint(node.endpoint).host.replace(/^\[|\]$/g, "");
    if (hostname && isIP(hostname)) return isPublicEgressAddress(hostname) && !options.isLocalExitAddress?.(hostname) ? "proxy" : "desktop";
    return "unknown";
  }
  const state = (): BrowserIdentityEgressState => ({
    sequence,
    exits: settings().exits.map(row => ({ id: row.id, name: row.name, endpoint: row.endpoint, hasCredentials: !!row.encrypted })),
    ...(damaged ? { storageDamaged: true } : {}),
    identities: Object.fromEntries(options.identityIds().filter(namedIdentity).map(id => [id, status(id)])),
  });
  const changed = () => { sequence++; options.changed(state()); };
  function save(next: Settings, reset = false) {
    if (damaged && !reset) throw new Error("egress_storage_failed");
    try { writeFileAtomic(options.file, JSON.stringify(next)); }
    catch { throw new Error("egress_storage_failed"); }
    loaded = next;
    damaged = false;
  }
  const getExit = (id: string) => {
    const row = exit(id);
    if (!row) throw new Error("exit_not_found");
    return row;
  };
  function assertIdentity(id: string) {
    if (!namedIdentity(id) || !options.identityIds().includes(id)) throw new Error("identity_not_found");
  }
  function pause(id: string, problem: BrowserEgressReason) {
    if (failures.has(id)) return;
    failures.set(id, problem);
    void replace([id], false);
  }

  function start(session: Session, entry: Entry): Promise<void> {
    if (entry.pending) return entry.pending;
    if (entry.controller?.sessionState(session, "https://example.com/") === "ready") return Promise.resolve();
    const exitId = selection(entry.id);
    const fixed = exitId ? exit(exitId) : undefined;
    let upstream: BrowserUpstreamProxy | undefined;
    if (fixed && !entry.controller) {
      const parsed = endpoint(fixed.endpoint);
      try {
        const authorization = fixed.encrypted ? options.unseal(fixed.encrypted) : undefined;
        if (authorization !== undefined && !/^Basic [A-Za-z0-9+/]+={0,2}$/.test(authorization)) throw new Error("bad secret");
        upstream = { scheme: parsed.scheme, host: parsed.host.replace(/^\[|\]$/g, ""), port: parsed.port, authorization };
      } catch {
        if (!failures.has(entry.id)) {
          failures.set(entry.id, "credentials_unavailable");
          queueMicrotask(() => {
            if (failures.get(entry.id) === "credentials_unavailable") void replace([entry.id], false);
          });
        }
      }
    }
    let budget = budgets.get(entry.id);
    if (!budget) { budget = { active: 0 }; budgets.set(entry.id, budget); }
    const controller = entry.controller ??= createBrowserEgress({
      ...options,
      connectionBudget: budget,
      isEnabled: () => options.isEnabled() && !reason(entry.id),
      upstreamProxy: exitId !== null ? async () => upstream : options.upstreamProxy,
      fixedExitDns: exitId ? {
        isLocalAddress: address => options.isLocalExitAddress?.(address) === true,
        observe: mode => {
          if (entry.controller !== controller || entry.dns === mode) return;
          entry.dns = mode;
          changed();
        },
      } : undefined,
      onUpstreamUnavailable: exitId ? problem => {
        if (entry.controller === controller) pause(entry.id, problem);
      } : undefined,
    });
    const pending = controller.enableSession(session).then(() => {
      if (entry.controller === controller) entry.ready = controller.sessionState(session, "https://example.com/") === "ready";
    }).catch(error => {
      if (entry.controller === controller && exitId && !reason(entry.id)) pause(entry.id, "upstream_unavailable");
      throw error;
    }).finally(() => {
      if (entry.pending === pending) {
        entry.pending = undefined;
        if (exitId) changed();
      }
    });
    entry.pending = pending;
    if (exitId) changed();
    return pending;
  }
  function retire(entry: Entry) {
    entry.controller?.stop();
    entry.controller = undefined;
    entry.pending = undefined;
    entry.ready = false;
    entry.dns = undefined;
  }
  async function replace(ids: string[], retry = true): Promise<BrowserIdentityEgressState> {
    // Withdraw every generation synchronously before attempting any replacement.
    const affected = ids.flatMap(id => {
      if (retry) failures.delete(id);
      return entryList(id);
    });
    for (const [, entry] of affected) retire(entry);
    const replacements = affected.map(([session, entry]) => start(session, entry));
    changed();
    await Promise.allSettled(replacements);
    return state();
  }
  function updateExit(row: Exit) {
    const current = settings();
    const exists = current.exits.some(item => item.id === row.id);
    save({ ...current, exits: exists ? current.exits.map(item => item.id === row.id ? row : item) : [...current.exits, row] });
  }
  const linked = (id: string) => options.identityIds().filter(identityId => selection(identityId) === id);
  const bridge: BrowserIdentityEgressBridge = {
    state: async () => state(),
    async saveExit(input) {
      const fields = browserEgressExitFields(input.name, input.endpoint);
      const parsed = endpoint(fields.endpoint);
      const previous = input.id === undefined ? undefined : getExit(input.id);
      const row = { id: previous?.id ?? `exit-${randomUUID().replaceAll("-", "")}`, name: fields.name, endpoint: parsed.display,
        encrypted: previous?.endpoint === parsed.display ? previous.encrypted : undefined };
      updateExit(row);
      if (previous && previous.endpoint !== row.endpoint) return replace(linked(row.id));
      changed();
      return state();
    },
    async removeExit(id) {
      getExit(id);
      save({ ...settings(), exits: settings().exits.filter(row => row.id !== id) });
      return replace(linked(id));
    },
    async setExit(identityId, exitId) {
      assertIdentity(identityId);
      if (exitId) getExit(exitId);
      settings();
      writeBinding(identityId, exitId);
      return replace([identityId]);
    },
    async retry(identityId) { assertIdentity(identityId); return replace([identityId]); },
    async importCredentials(id) {
      const row = getExit(id);
      if (!await options.confirmImport()) return state();
      const text = await options.clipboardText();
      const parsed = endpoint(text, true);
      if (getExit(id) !== row) throw new Error("invalid_credentials");
      if (row.endpoint !== parsed.display) throw new Error("invalid_credentials");
      let encrypted: string;
      try { encrypted = options.seal(`Basic ${Buffer.from(`${parsed.username}:${parsed.password}`, "utf8").toString("base64")}`); }
      catch { throw new Error("credentials_unavailable"); }
      updateExit({ ...row, encrypted });
      const result = replace(linked(id));
      await options.clearClipboardIfUnchanged?.(text).catch(() => {});
      return result;
    },
    async clearCredentials(id) {
      updateExit({ ...getExit(id), encrypted: undefined });
      return replace(linked(id));
    },
    async resetStorage() {
      settings();
      if (!damaged || !await options.confirmReset?.() || !damaged) return state();
      save({ version: 2, exits: [] }, true);
      return replace(options.identityIds().filter(id => selection(id) !== null));
    },
  };
  return {
    bridge,
    changed,
    hasFixedExit: (id: string | undefined) => namedIdentity(id) && selection(id) !== null,
    identitiesChanged(ids: string[]) {
      settings(); // Migrate old bindings before pruning against the committed identity directory.
      const active = new Set(ids);
      let files: string[];
      try { files = readdirSync(bindingsDirectory); } catch { return changed(); }
      for (const file of files) {
        const id = file.slice(0, -5);
        if (!file.endsWith(".json") || !namedIdentity(id) || active.has(id)) continue;
        try { writeBinding(id, null); } catch { continue; } // Retry on the next directory change.
        bindings.delete(id);
        failures.delete(id);
        budgets.delete(id);
      }
      changed();
    },
    isEnabled: options.isEnabled,
    enableSession(session: Session, identityId?: string) {
      if (!namedIdentity(identityId)) return baseline.enableSession(session);
      const entry = entries.get(session) ?? { id: identityId, ready: false };
      entries.set(session, entry);
      return start(session, entry);
    },
    sessionState(session: Session, url: string) {
      if (!options.isEnabled()) return "off";
      const entry = entries.get(session);
      return entry ? entry.controller?.sessionState(session, url) === "ready" ? "ready" : "unavailable" : baseline.sessionState(session, url);
    },
    lanState(session: Session) {
      const entry = entries.get(session);
      return entry ? entry.controller?.lanState(session) ?? "unavailable" : baseline.lanState(session);
    },
    credentialsFor(session: Session, info: AuthInfo) {
      const entry = entries.get(session);
      return entry ? entry.controller?.credentialsFor(session, info) : baseline.credentialsFor(session, info);
    },
    ownsChallenge: (info: AuthInfo) => baseline.ownsChallenge(info)
      || [...entries.values()].some(entry => entry.controller?.ownsChallenge(info)),
    usesPort: (port: number) => baseline.port() === port || [...entries.values()].some(entry => entry.controller?.port() === port),
    revokeSession(session: Session) {
      const entry = entries.get(session);
      if (!entry) { baseline.revokeSession(session); return; }
      retire(entry);
      entries.delete(session);
      if (selection(entry.id)) changed();
    },
    stop() {
      baseline.stop();
      for (const entry of entries.values()) retire(entry);
      entries.clear();
      changed();
    },
  };
}

// 外部 MCP (registered external MCP; cutex `registered-mcp`, upstream/cutex docs/management/registered-mcp.md, r311
// candidate): the owner registers an MCP service on a host, grants a personal assistant or a Director the right to
// turn it on / off for one exact agent, and an agent's MCP dialog shows the services attached to it. Everything here is
// the wire as cutex returns it, parsed defensively; the catalog never carries a command, URL or secret back.
//
// Routes (owner Management v2, all owner-only):
//   GET|PUT /v2/codex/registered-mcp          catalog {contractVersion, revision, items}; PUT {id, definition, expectedRevision}
//   GET|PUT /v2/codex/registered-mcp/grants   {revision, items}; PUT {grants, expectedRevision} replaces the whole list
//   PUT /v2/sessions/{id}/mcp/registered      {serviceId, definitionSha256, enabled, expectedRevision} (agent scope revision)
//   GET /v2/sessions/{id}/mcp/effective       + registered[] and registeredRefusals[]
//   DELETE /v2/codex/registered-mcp/{id}      {expectedRevision} → {revision}; 409 registered_mcp_service_attached while
//                                             any agent still has it attached (details.targetSessionIds)
//   GET /v2/codex/registered-mcp/audit        ?limit&cursor → {items, nextCursor} newest first (r311, no capability of its
//                                             own: a host that answers it also deletes and reports enabledBy / enabledAt)

export const REGISTERED_MCP_FEATURE = "registered-mcp";

/** A service as the catalog lists it (no command, URL or secret). */
export interface RegisteredMcpService {
  id: string;
  name: string;
  description: string;
  dataScope: string;
  /** stdio = a command on the host; streamableHttp = a URL. */
  transport: "stdio" | "streamableHttp";
  version: string;
  /** SHA-256 of the owner-confirmed definition (not of any executable). Grants and attachments name it. */
  definitionSha256: string;
  revision: number;
}

/** The owner's grant: `actor` (a personal assistant or a Director) may turn `service` on and / or off for exactly `target`. */
export interface RegisteredMcpGrant {
  actorSessionId: string;
  targetSessionId: string;
  serviceId: string;
  definitionSha256: string;
  enable: boolean;
  disable: boolean;
}

export interface RegisteredMcpState {
  contractVersion: number;
  /** The catalog revision; registration and grant writes both send it as expectedRevision. */
  revision: number;
  services: RegisteredMcpService[];
  grants: RegisteredMcpGrant[];
}

/** What the owner submits; `config` is one MCP server table (command/args/env or url/headers…). */
export interface RegisteredMcpDefinition {
  name: string;
  description: string;
  dataScope: string;
  version: string;
  config: Record<string, unknown>;
}

/** A registered service attached to one agent (effective view). */
export interface RegisteredMcpAttachment {
  serviceId: string;
  /** The definition the agent launches with (kept until removed, even after the owner edits the service). */
  definitionSha256: string;
  /** The server name it launches as (`registered_<id>`). */
  serverName: string | null;
  /** The catalog's definition differs now (edited or removed). */
  definitionChanged: boolean;
  /** Who turned it on for this agent and when (r311; null for older attachments or an older host). */
  enabledBy: RegisteredMcpActor | null;
  enabledAt: string | null;
}

/** The owner, or an agent (a personal assistant or Director using the registered_mcp tool). */
export interface RegisteredMcpActor {
  kind: "owner" | "agent" | (string & {});
  sessionId: string | null;
}

export type RegisteredMcpAuditAction = "register" | "update" | "delete" | "grant" | "revoke" | "enable" | "disable";
export const REGISTERED_MCP_AUDIT_ACTIONS: readonly RegisteredMcpAuditAction[] = ["register", "update", "delete", "grant", "revoke", "enable", "disable"];

export interface RegisteredMcpAuditEntry {
  at: string;
  actor: RegisteredMcpActor;
  action: string;
  serviceId: string;
  targetSessionId: string | null;
  definitionSha256: string;
  revision: number;
}

export interface RegisteredMcpAuditPage {
  items: RegisteredMcpAuditEntry[];
  /** Pass back for older entries; null at the end. */
  nextCursor: string | null;
}

export interface RegisteredMcpRefusal {
  serviceId: string;
  /** e.g. `registered_mcp_name_collision`: another server with that name wins and this one is not launched. */
  refusalCode: string;
}

/** `code`: cutex's refusalCode for `registered_mcp_refused` (invalid_service_id, service_definition_changed, …),
 *  else the error code (revision_conflict, scoped_mcp_store_unavailable), `unsupported`, `unreachable` or `canceled`. */
export type RegisteredMcpResult<T> = { ok: true; value: T } | { ok: false; code: string; message: string; /** registered_mcp_service_attached: the agents it is still attached to. */ targetSessionIds?: string[] };

/** cutex `name_for`: lowercase ASCII letters, digits and underscores, at most 40. */
export const SERVICE_ID_PATTERN = /^[a-z0-9_]{1,40}$/;

/** cutex `register` limits (bytes of UTF-8), per field. */
export const DEFINITION_LIMITS = { name: 100, description: 1000, dataScope: 2000, version: 100 } as const;

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const utf8Length = (s: string) => new TextEncoder().encode(s).length;

export function parseService(raw: unknown): RegisteredMcpService | null {
  const r = rec(raw);
  if (!r) return null;
  const id = str(r.id), name = str(r.name), sha = str(r.definitionSha256);
  if (!id || !name || !sha || typeof r.revision !== "number") return null;
  return {
    id, name, definitionSha256: sha, revision: r.revision,
    description: str(r.description) ?? "",
    dataScope: str(r.dataScope) ?? "",
    transport: r.transport === "streamableHttp" ? "streamableHttp" : "stdio",
    version: str(r.version) ?? "",
  };
}

export function parseGrant(raw: unknown): RegisteredMcpGrant | null {
  const r = rec(raw);
  if (!r) return null;
  const actor = str(r.actorSessionId), target = str(r.targetSessionId), service = str(r.serviceId), sha = str(r.definitionSha256);
  if (!actor || !target || !service || !sha) return null;
  return { actorSessionId: actor, targetSessionId: target, serviceId: service, definitionSha256: sha, enable: r.enable === true, disable: r.disable === true };
}

/** The page's state from cutex's two answers; null when they aren't these shapes. */
export function parseRegisteredState(catalog: unknown, grants: unknown): RegisteredMcpState | null {
  const c = rec(catalog), g = rec(grants);
  if (!c || !g || typeof c.revision !== "number" || !Array.isArray(c.items) || !Array.isArray(g.items)) return null;
  return {
    contractVersion: typeof c.contractVersion === "number" ? c.contractVersion : 1,
    // Both answers carry the one catalog revision; the later read wins if a write landed between them.
    revision: typeof g.revision === "number" ? Math.max(g.revision, c.revision) : c.revision,
    services: c.items.flatMap((s) => parseService(s) ?? []),
    grants: g.items.flatMap((x) => parseGrant(x) ?? []),
  };
}

/** The effective view's registered attachments and launch refusals (absent on an older cutex: both empty). */
export function parseAttachments(effective: unknown): { registered: RegisteredMcpAttachment[]; registeredRefusals: RegisteredMcpRefusal[] } {
  const e = rec(effective);
  const registered = (Array.isArray(e?.registered) ? e.registered : []).flatMap((raw): RegisteredMcpAttachment[] => {
    const r = rec(raw);
    const serviceId = str(r?.serviceId), sha = str(r?.definitionSha256);
    return r && serviceId && sha ? [{ serviceId, definitionSha256: sha, serverName: str(r.serverName), definitionChanged: r.definitionChanged === true, enabledBy: parseActor(r.enabledBy), enabledAt: str(r.enabledAt) }] : [];
  });
  const registeredRefusals = (Array.isArray(e?.registeredRefusals) ? e.registeredRefusals : []).flatMap((raw): RegisteredMcpRefusal[] => {
    const r = rec(raw);
    const serviceId = str(r?.serviceId), code = str(r?.refusalCode);
    return serviceId && code ? [{ serviceId, refusalCode: code }] : [];
  });
  return { registered, registeredRefusals };
}

export type DefinitionProblem = "id" | "name" | "description" | "dataScope" | "version" | "config";

/** What cutex would refuse, checked before the owner's review (main checks again before sending). */
export function definitionProblems(id: string, d: RegisteredMcpDefinition): DefinitionProblem[] {
  const problems: DefinitionProblem[] = [];
  if (!SERVICE_ID_PATTERN.test(id)) problems.push("id");
  for (const field of ["name", "description", "dataScope", "version"] as const) {
    const v = d[field];
    if (typeof v !== "string" || !v.trim() || utf8Length(v) > DEFINITION_LIMITS[field]) problems.push(field);
  }
  const c = rec(d.config);
  const command = str(c?.command)?.trim(), url = str(c?.url)?.trim();
  if (!c || (!command && !url) || (command && url) || ("enabled" in c && c.enabled !== true)) problems.push("config");
  return problems;
}

/** What the owner's review shows: where it runs, and only the NAMES of env values and headers (never their values). */
export interface DefinitionReview {
  transport: "stdio" | "streamableHttp";
  /** The command line (command + args) or the URL. */
  target: string;
  cwd: string | null;
  envNames: string[];
  headerNames: string[];
  /** Env variables whose value the host reads at launch (bearer_token_env_var, env_http_headers). */
  envRefs: string[];
}

export function definitionReview(d: RegisteredMcpDefinition): DefinitionReview {
  const c = rec(d.config) ?? {};
  const keys = (v: unknown) => Object.keys(rec(v) ?? {});
  const args = Array.isArray(c.args) ? c.args.filter((a): a is string => typeof a === "string") : [];
  const quote = (a: string) => (/[\s"]/.test(a) || a === "" ? JSON.stringify(a) : a);
  const command = str(c.command);
  const envRefs = [str(c.bearer_token_env_var), ...Object.values(rec(c.env_http_headers) ?? {}).map(str)].filter((v): v is string => !!v);
  return command
    ? { transport: "stdio", target: [command, ...args].map(quote).join(" "), cwd: str(c.cwd), envNames: keys(c.env), headerNames: [], envRefs: [] }
    : { transport: "streamableHttp", target: str(c.url) ?? "", cwd: null, envNames: [], headerNames: [...keys(c.http_headers), ...keys(c.env_http_headers)], envRefs };
}

/** The first 12 hex digits: enough to tell two definitions apart on screen. */
export const shortDigest = (sha: string) => sha.slice(0, 12);

export function parseActor(raw: unknown): RegisteredMcpActor | null {
  const r = rec(raw);
  const kind = str(r?.kind);
  return kind ? { kind, sessionId: str(r?.sessionId) } : null;
}

/** One audit page; null when it isn't that shape. */
export function parseAuditPage(raw: unknown): RegisteredMcpAuditPage | null {
  const r = rec(raw);
  if (!r || !Array.isArray(r.items)) return null;
  const items = r.items.flatMap((x): RegisteredMcpAuditEntry[] => {
    const e = rec(x);
    const at = str(e?.at), action = str(e?.action), serviceId = str(e?.serviceId), actor = parseActor(e?.actor);
    if (!e || !at || !action || !serviceId || !actor) return [];
    return [{ at, actor, action, serviceId, targetSessionId: str(e.targetSessionId), definitionSha256: str(e.definitionSha256) ?? "", revision: typeof e.revision === "number" ? e.revision : 0 }];
  });
  const next = r.nextCursor;
  return { items, nextCursor: typeof next === "string" && next ? next : typeof next === "number" ? String(next) : null };
}

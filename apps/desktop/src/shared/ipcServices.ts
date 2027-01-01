/** cutex services registry entry (agent-started web services; Bridgeboard replacement). */
export type ServiceIdlePreset = "1h" | "24h" | "7d" | "forever";
export interface ServiceView {
  slug: string;
  displayName: string;
  host: string;
  /** null for a worker and for static files (cutex sends null; no port). */
  port: number | null;
  path: string | null;
  /** The registering session (with `ownerScope` project: the registrant; null once cleared / deleted). */
  ownerCutexSessionId: string | null;
  projectId: string | null;
  /**
   * cutex `services-project-scope`: who manages it. Absent (older hosts) or any other value = `session`
   * (its registrant only); `project` (always with a projectId) = also the project's current Director.
   */
  ownerScope?: "session" | "project";
  /** Agent `service_list` views only (the owner's Management list omits it: the owner manages every service). */
  youMayManage?: boolean;
  /** `worker` (cutex services-workers-v1): a supervised background program with no port or web page. */
  runtime: "external" | "managed" | "static" | "worker" | "integration";
  portAllocated?: boolean;
  createdAt: string;
  updatedAt?: string;
  lastSeenAt: string | null;
  lastProbeAt?: string | null;
  /** A worker: reachable = its process is alive (no probe), unreachable = waiting to restart. crashLooped = finite restarts used up. */
  health: "reachable" | "unreachable" | "starting" | "stopped" | "stoppedIdle" | "crashLooped";
  /** service-idle-presets-v1; old registrations report forever. */
  idleStopPreset?: ServiceIdlePreset;
  stoppedIdle?: boolean;
  stoppedIdleAt?: string | null;
  idleWakeFailedAt?: string | null;
  idleStopAt?: string | null;
  /** A temporary service: when it is reclaimed for being idle (null: kept by a lease, a connection, a pin or its agent). */
  idleReclaimAt?: string | null;
  /** A temporary service: when its retention (ephemeralTtlHours from registration / keep) ends and it is reclaimed. */
  expiresAt?: string | null;
  /** null for a worker and for static files. */
  url: string | null;
  localUrl: string | null;
  command?: string | string[] | null;
  cwd?: string | null;
  envKeys?: string[];
  lifetime?: "persistent" | "ephemeral";
  /** Persistent-service purpose; unknown future values render as uncategorised. */
  purpose?: string | null;
  /** Per-service idle TTL override; absent/null follows the host default. */
  idleTtlMinutes?: number | null;
  /** Effective idle TTL; null means kept until owner archive or persistent. */
  effectiveIdleTtlMinutes?: number | null;
  /** Host maximum an agent may request. */
  maxIdleTtlMinutes?: number;
  /** Owner pin: suppress automatic TTL reclaim until the owner is archived. */
  pinned?: boolean;
  /** cutex services-remote-access-v1: open to the owner's iPad gateway (absent on older hosts = false). */
  remoteAccess?: boolean;
  /** Owner-only organisation (`services-organize`). */
  groupName?: string | null;
  starred?: boolean;
  sortOrder?: number;
  note?: string | null;
  hidden?: boolean;
  archived?: boolean;
  archivedAt?: string | null;
  activeConnections?: number;
  lastTrafficAt?: string | null;
  proxyHostHeader?: "preserve" | "upstream";
  /** Owner views on a cutex with `services-login-link`. */
  loginLinkCommand?: string | string[] | null;
  stopped?: boolean;
  /** cutex service-management-use-renewal: why timed sleep / reclaim is deferred (first code usage_ledger_unreadable;
   *  idleStopAt / idleReclaimAt are null meanwhile). Absent or null: nothing blocks it. Unknown codes are shown raw. */
  idleBlockedReason?: string | null;
  /** rssBytes / cpuPercent / sampledAt: memory and CPU sampled by the host (readnow-backend round, 2026-12-06); optional,
   *  read when present (modules/services/overview processUsage). */
  process?: { pid: number | null; startedAt: string | null; restarts: number; lastExitCode: number | null; lastExitAt: string | null; nextRestartAt: string | null; rssBytes?: number | null; cpuPercent?: number | null; sampledAt?: string | null } | null;
}

export interface ServicePatch {
  idleStopPreset?: ServiceIdlePreset;
  displayName?: string;
  port?: number;
  path?: string | null;
  ownerCutexSessionId?: string | null;
  /** cutex `services-project-scope` (owner): `project` needs a projectId, settable in the same request. */
  ownerScope?: "session" | "project";
  projectId?: string | null;
  lifetime?: "persistent" | "ephemeral";
  purpose?: "foreground" | "background" | null;
  idleTtlMinutes?: number | null;
  pinned?: boolean;
  groupName?: string | null;
  starred?: boolean;
  sortOrder?: number;
  note?: string | null;
  hidden?: boolean;
  /** cutex services-remote-access-v1 (owner only). */
  remoteAccess?: boolean;
  /** The registration it was decided on (409 service_registration_changed when it has changed since). */
  ifRegistration?: { createdAt: string; ownerCutexSessionId: string | null };
}

/** `POST /v2/services` body (owner). */
export type ServiceRegisterRequest = {
  idleStopPreset?: ServiceIdlePreset;
  slug: string;
  displayName?: string;
  port?: number;
  path?: string;
  runtime?: ServiceView["runtime"];
  /** A shell line (`sh -c` / `cmd /C`) or an argv; `{port}` is substituted. */
  command?: string | string[];
  cwd?: string;
  env?: Record<string, string>;
  lifetime?: "persistent" | "ephemeral";
  purpose?: "foreground" | "background";
  /** `upstream`: the service sees Host `127.0.0.1:<port>` (and, with `services-login-link`, its own Origin). */
  proxyHostHeader?: "preserve" | "upstream";
  /** cutex `services-login-link`, managed only: prints a one-time loopback login URL of the running service. */
  loginLinkCommand?: string | string[];
};

export interface ServicesList {
  hostId: string;
  services: ServiceView[];
  settings: ServicesSettings;
  /** Recently reclaimed services (cutex `services.json` `tombstone`). */
  tombstones?: ServiceTombstone[];
}

/** Why cutex reclaimed a service; open, so a reason a newer cutex adds still parses (r267: `project_archived`). */
export type ServiceReclaimReason = "idle" | "ttl" | "owner_archived" | "project_archived" | (string & {});

export interface ServiceTombstone {
  slug: string;
  displayName: string;
  ownerCutexSessionId: string | null;
  lifetime: "ephemeral" | "persistent";
  reason: ServiceReclaimReason;
  reclaimedAt: string;
}

/** cutex `services-persistent-approval`: does an agent's persistent-lifetime request need the owner's approval. */
export type AgentPersistentApproval = "ask" | "off";

/** Registry settings (`GET /v2/services` `settings`); fields the desktop reads, the rest passes through. */
export interface ServicesSettings {
  portRangeStart: number;
  portRangeEnd: number;
  /** Absent on a cutex without `services-persistent-approval`. */
  agentPersistentApproval?: AgentPersistentApproval;
  /** cutex `services-ephemeral-ttl`; 0 means until owner archive. */
  ephemeralIdleMinutes?: number;
  /** Maximum TTL an agent may request. */
  ephemeralTtlHours?: number;
}

/** Service settings patch; TTL goes through `/v2/settings.services`. */
export interface ServicesSettingsPatch {
  agentPersistentApproval?: AgentPersistentApproval;
  ephemeralIdleMinutes?: number;
}

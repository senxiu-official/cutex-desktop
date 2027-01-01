// Claude accounts (cutex capability `claude-accounts`, r219): the wire shapes of
// `/v2/claude/accounts` (cutex `src/management/v2/claude_accounts_api.rs`, schema export
// `claude-accounts.json`) and the request bodies the main process sends.
//
// Credentials (owner 2026-10-27, docs/design/042): there is still no login over HTTP (the owner runs the
// account's `loginCommand` in a terminal on the host, then the desktop asks cutex for the status). An API
// account's key may now be typed in the desktop: write-only, renderer → preload → main → cutex, in the
// create body or `PATCH {apiKey}` only, never read back (items say `api.apiKeyPresent`), never logged,
// stored or echoed in an error. The terminal path (`cutex human claude account set <id> --api-key-stdin`)
// stays as the alternative. The sanitizers below rebuild every body from known fields, so a key cannot
// leave through any other field (secret-named env entries are refused).
import type { CutexRefusal, QuotaGauge } from "./ipc";

/** cutex capability of `/v2/claude/accounts`. */
export const CLAUDE_ACCOUNTS_FEATURE = "claude-accounts";
/** The implicit shared account (the deployment's `claude_home`): not stored, not removable, no settings. */
export const DEFAULT_CLAUDE_ACCOUNT = "default";
/** cutex `accountId`: `default` or `ca-` + lowercase base32. */
export const CLAUDE_ACCOUNT_ID = /^(default|ca-[a-z0-9]{1,32})$/;
/** cutex `MAX_LABEL_CHARS`. */
export const MAX_CLAUDE_ACCOUNT_LABEL = 64;
/** cutex `MAX_API_KEY_BYTES`. */
export const MAX_CLAUDE_API_KEY_BYTES = 4096;
/** How an API account's key reaches Claude Code: `x-api-key` or `Authorization: Bearer`. */
export const CLAUDE_KEY_ENVS = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"] as const;
export type ClaudeKeyEnv = (typeof CLAUDE_KEY_ENVS)[number];
export type ClaudeAccountKind = "subscription" | "api";

// ---------- wire ----------

/** Non-secret fields of `claude auth status` (subscription) or of the stored key (api). */
export interface ClaudeAccountStatus {
  loggedIn: boolean;
  /** `claude.ai` | `api_key` | `none` | … */
  authMethod?: string | null;
  /** `firstParty` | `anthropicCompatible` | … */
  apiProvider?: string | null;
  apiKeySource?: string | null;
  email?: string | null;
  orgId?: string | null;
  orgName?: string | null;
  /** `pro` | `max` | `team` | `enterprise` | … */
  subscriptionType?: string | null;
  /** RFC 3339. */
  checkedAt?: string | null;
  /** The check itself failed (status unknown). */
  error?: string | null;
}

/** Terminal commands that log a subscription account in (shown; the desktop never runs them). */
export interface ClaudeLoginCommand {
  cutex: string;
  powershell: string;
  posix: string;
  claudeConfigDir: string;
}

export interface ClaudeApiSettings {
  /** `ANTHROPIC_BASE_URL`; null = Anthropic. */
  baseUrl: string | null;
  keyEnv: ClaudeKeyEnv;
  /** Extra non-secret Claude Code settings (model aliases, …). */
  env: Record<string, string>;
  apiKeyPresent: boolean;
}

/** One account of `GET /v2/claude/accounts` (no secret). */
export interface ClaudeAccount {
  id: string;
  /** null for `default`. */
  label: string | null;
  kind: ClaudeAccountKind;
  isDefault: boolean;
  /** The account's `CLAUDE_CONFIG_DIR` on the host. */
  home: string | null;
  createdAt: string | null;
  api: ClaudeApiSettings | null;
  /** subscription: the last status check (null = never checked); api: computed (key present). */
  status: ClaudeAccountStatus | null;
  /** Subscription accounts only. */
  loginCommand: ClaudeLoginCommand | null;
  /** Claude profiles bound to the account (`default`: Claude profiles without an account). */
  profiles: { id: string; name: string }[];
  sessions: { active: number; online: number; retired: number };
  /** No bound profile and no active session (default: never). */
  removable: boolean;
}

export interface ClaudeAccountList {
  contractVersion: number;
  /** `default` first. */
  accounts: ClaudeAccount[];
}

/** `DELETE /v2/claude/accounts/{id}` (the home is always kept: the desktop never sends `deleteHome`). */
export interface ClaudeAccountRemoved {
  id: string;
  removed: true;
  homeDeleted: boolean;
  /** The home kept for archived sessions (login, native history). */
  keptHome: string | null;
}

/** `POST /v2/claude/accounts` as the desktop sends it. */
export interface ClaudeAccountCreate {
  label: string;
  kind: ClaudeAccountKind;
  /** api only. */
  baseUrl?: string;
  keyEnv?: ClaudeKeyEnv;
  env?: Record<string, string>;
  /** api only; write-only (cutex never returns it). */
  apiKey?: string;
}

export type ClaudeAccountResult = { ok: true; account: ClaudeAccount } | { ok: false; error: CutexRefusal };
export type ClaudeAccountRemoveResult = { ok: true; removed: ClaudeAccountRemoved } | { ok: false; error: CutexRefusal };

/** `GET /v2/profiles/{p}/quota` with cutex's `source` and `nativeQuota` (profileQuota keeps only the gauges). */
export interface ProfileQuotaDetail {
  /** `native` | `claude` | `claudeApi` | `quotaConfig` | `antigravity` (r308 Gemini) | null. */
  source: string | null;
  gauges: QuotaGauge[];
  nativeQuota: Record<string, unknown> | null;
  /** `cacheOnly` read refused with 422 `quota_cache_unsupported` (not a Claude subscription, or its own quota reader). */
  cacheUnsupported?: boolean;
}

/** cutex `profile-quota-cache-only`: `GET /v2/profiles/{p}/quota?cacheOnly=true` answers from the daemon's snapshot only. */
export const PROFILE_QUOTA_CACHE_ONLY_FEATURE = "profile-quota-cache-only";

/** `nativeQuota.lastErrorCode`: this host has no Claude OAuth access token for the account (not logged in, or the login was lost). */
export const CLAUDE_QUOTA_LOGIN_REQUIRED = "claude_quota_login_required";

/** `nativeQuota.lastErrorCode` when cutex sent one. */
export function quotaLastErrorCode(meta: Record<string, unknown> | null | undefined): string | null {
  const code = meta?.lastErrorCode;
  return typeof code === "string" && code ? code : null;
}

/**
 * Why this host cannot read a Claude account's quota because of its access token (owner 2026-12-17: a logged-in account
 * read 「Claude OAuth access token missing」 and looked broken). The token expires and Claude Code refreshes it only when a
 * session on the account runs, so a fresh or long-unused login reads nothing for a while.
 * `missing`: no access token (`nativeQuota.lastErrorCode` `claude_quota_login_required`, cutex r337+); `expired`: the
 * stored token expired (`loginDiagnostic` `loginExpired`, or `credentialsExpired` on hosts before r295). null otherwise.
 */
export type ClaudeTokenProblem = "missing" | "expired";

/**
 * cutex r336 and older send only the text (src/profiles/claude_usage.rs: "read failed for Claude account <id>: Claude OAuth
 * access token missing"). TEMPORARY text match for those hosts; r337 derives `lastErrorCode` itself, also for snapshots it
 * stored before. Drop this once no host older than r337 is in use.
 */
const LEGACY_TOKEN_MISSING = /Claude OAuth access token missing/;

export function claudeTokenProblem(meta: Record<string, unknown> | null | undefined): ClaudeTokenProblem | null {
  if (!meta) return null;
  if (quotaLastErrorCode(meta) === CLAUDE_QUOTA_LOGIN_REQUIRED) return "missing";
  if (!quotaLastErrorCode(meta) && typeof meta.lastError === "string" && LEGACY_TOKEN_MISSING.test(meta.lastError)) return "missing";
  const login = loginDiagnosticOf(meta);
  if (login === undefined ? meta.credentialsExpired === true : login === "loginExpired") return "expired";
  return null;
}

/** What cutex said, as it said it (code · text), for the hint's tooltip; "" when it said nothing. */
export function claudeTokenRaw(meta: Record<string, unknown> | null | undefined): string {
  if (!meta) return "";
  const text = typeof meta.lastError === "string" ? meta.lastError : "";
  const expired = loginDiagnosticOf(meta) === "loginExpired" ? "loginExpired" : meta.credentialsExpired === true ? "credentialsExpired" : "";
  return [quotaLastErrorCode(meta), text, text ? "" : expired].filter(Boolean).join(" · ");
}

// ---------- request bodies (main validates what the renderer sends) ----------

function cleanText(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const v = value.trim();
  if (!v || [...v].length > max || /[\u0000-\u001f\u007f]/.test(v)) return undefined;
  return v;
}

/** A well-formed account id, or an Error. */
export function claudeAccountId(id: unknown): string {
  if (typeof id !== "string" || !CLAUDE_ACCOUNT_ID.test(id)) throw new Error("bad Claude account id");
  return id;
}

/** A label cutex can store: trimmed, 1–64 visible characters, not `default`. Null when not. */
export function claudeAccountLabel(value: unknown): string | null {
  const label = cleanText(value, MAX_CLAUDE_ACCOUNT_LABEL);
  if (!label || label.toLowerCase() === DEFAULT_CLAUDE_ACCOUNT) return null;
  return label;
}

const ENV_KEY = /^[A-Z][A-Z0-9_]{0,63}$/;
/** Names that carry a credential (cutex's allow-list refuses them too; MAX_THINKING_TOKENS etc. stay allowed). */
const SECRET_ENV = /(^|_)(API_KEY|AUTH_TOKEN|OAUTH_TOKEN|ACCESS_TOKEN|SECRET|PASSWORD)(_|$)/;

/** cutex's limit for a stored API key (src/profiles/settings_api.rs MAX_API_KEY_BYTES). */
const MAX_API_KEY_BYTES = 4096;

/** A write-only API key as cutex accepts it (1–4096 bytes, no whitespace or control characters), or an Error. */
export function writeOnlyApiKey(value: unknown): string {
  if (typeof value !== "string" || !value || new TextEncoder().encode(value).length > MAX_API_KEY_BYTES || /[\s\u0000-\u001f\u007f]/.test(value)) throw new Error("bad API key");
  return value;
}

/**
 * A key cutex accepts (its `validate_api_key`: trimmed, 1–4096 bytes, no whitespace / control
 * characters), or an Error. The error never contains the value.
 */
export function claudeApiKey(value: unknown): string {
  if (typeof value !== "string") throw new Error("bad Claude API key");
  const key = value.trim();
  if (!key || new TextEncoder().encode(key).length > MAX_CLAUDE_API_KEY_BYTES || /[\s\u0000-\u001f\u007f-\u009f]/u.test(key)) throw new Error("bad Claude API key");
  return key;
}

/**
 * `POST /v2/claude/accounts` from renderer input, or an Error. Only the fields the desktop may send; a
 * write-only `apiKey` only on an API account, and no secret-looking env entry. cutex validates everything
 * again (base URL form, the env allow-list) and answers 400 with the reason.
 */
export function claudeAccountCreateBody(input: unknown): ClaudeAccountCreate {
  const r = (input ?? {}) as Record<string, unknown>;
  const label = claudeAccountLabel(r.label);
  if (!label) throw new Error("bad Claude account label");
  const kind = r.kind ?? "subscription";
  if (kind !== "subscription" && kind !== "api") throw new Error("bad Claude account kind");
  if (kind === "subscription") {
    if (r.baseUrl !== undefined || r.keyEnv !== undefined || r.env !== undefined || "apiKey" in r) throw new Error("API settings on a subscription account");
    return { label, kind };
  }
  const body: ClaudeAccountCreate = { label, kind };
  if (r.baseUrl !== undefined && r.baseUrl !== "") {
    const url = cleanText(r.baseUrl, 2048);
    if (!url) throw new Error("bad base URL");
    body.baseUrl = url;
  }
  if (r.keyEnv !== undefined) {
    if (!CLAUDE_KEY_ENVS.includes(r.keyEnv as ClaudeKeyEnv)) throw new Error("bad key env");
    body.keyEnv = r.keyEnv as ClaudeKeyEnv;
  }
  if (r.env !== undefined) {
    if (!r.env || typeof r.env !== "object" || Array.isArray(r.env)) throw new Error("bad env");
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(r.env as Record<string, unknown>)) {
      if (!ENV_KEY.test(key) || SECRET_ENV.test(key)) throw new Error(`env ${key} is not allowed`);
      const v = cleanText(value, 256);
      if (!v) throw new Error(`env ${key}: bad value`);
      env[key] = v;
    }
    if (Object.keys(env).length) body.env = env;
  }
  if ("apiKey" in r) body.apiKey = writeOnlyApiKey(r.apiKey);
  return body;
}

/** `PATCH /v2/claude/accounts/{id}` for 设置 / 替换 key: `{apiKey}` only (cutex cannot clear a key). */
export function claudeAccountKeyBody(apiKey: unknown): { apiKey: string } {
  return { apiKey: claudeApiKey(apiKey) };
}

/** `PATCH /v2/claude/accounts/{id}` for 重命名: `{label}` only. */
export function claudeAccountRenameBody(label: unknown): { label: string } {
  const clean = claudeAccountLabel(label);
  if (!clean) throw new Error("bad Claude account label");
  return { label: clean };
}

// ---------- per-account quota (via a profile bound to the account) ----------

/** One usage-ledger window of an API account (`nativeQuota.apiUsage.*`). */
export interface ClaudeApiUsageWindow {
  turns: number;
  total: number;
  /** In `currency`; null when nothing was priced. */
  estimatedCost: number | null;
}

export type ClaudeLoginDiagnostic = "loginExpired" | "loginExpiring";

/** `nativeQuota.loginDiagnostic`: undefined = not sent (older host), null = nothing to say. */
export function loginDiagnosticOf(meta: Record<string, unknown>): ClaudeLoginDiagnostic | null | undefined {
  if (!Object.hasOwn(meta, "loginDiagnostic")) return undefined;
  return meta.loginDiagnostic === "loginExpired" || meta.loginDiagnostic === "loginExpiring" ? meta.loginDiagnostic : null;
}

export interface ClaudeAccountQuota {
  /** `windows`: subscription 5h / 7d gauges; `apiUsage`: ledger totals of an API account. */
  kind: "windows" | "apiUsage";
  gauges: QuotaGauge[];
  /** The access-token problem behind a failed read (claudeTokenProblem) and cutex's own words for it. */
  tokenProblem?: ClaudeTokenProblem | null;
  tokenRaw?: string;
  /** Subscription reads: last error, staleness and whether cutex is reading right now. */
  lastError: string | null;
  stale: boolean;
  refreshing: boolean;
  /** The stored login token expired, so cutex skipped the read (`nativeQuota.credentialsExpired`, cutex
   *  `claude-quota-stale-credentials`): not an error, Claude Code refreshes it when a session on the account runs. */
  credentialsExpired: boolean;
  /** cutex r295 (`nativeQuota.loginDiagnostic`): the newest observation of the stored credential: expired, about to
   *  expire, or fine (null). Absent on older hosts (then `credentialsExpired` alone speaks). */
  loginDiagnostic?: ClaudeLoginDiagnostic | null;
  /** When the stored credential expires / expired (Unix seconds), with `loginDiagnostic`. */
  credentialsExpiredAt?: number | null;
  apiUsage: { today: ClaudeApiUsageWindow; last7Days: ClaudeApiUsageWindow; last30Days: ClaudeApiUsageWindow; currency: string | null } | null;
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function usageWindow(value: unknown): ClaudeApiUsageWindow {
  const w = (value ?? {}) as Record<string, unknown>;
  return { turns: num(w.turns), total: num(w.total), estimatedCost: typeof w.estimatedCost === "number" && Number.isFinite(w.estimatedCost) ? w.estimatedCost : null };
}

/** The account's quota from a bound profile's quota reply; null when it is not a Claude account reading. */
export function claudeAccountQuota(detail: ProfileQuotaDetail | null): ClaudeAccountQuota | null {
  if (!detail) return null;
  const meta = detail.nativeQuota ?? {};
  if (detail.source === "claudeApi") {
    const usage = (meta.apiUsage ?? null) as Record<string, unknown> | null;
    return {
      kind: "apiUsage",
      gauges: [],
      lastError: null,
      stale: false,
      refreshing: false,
      credentialsExpired: false,
      apiUsage: usage ? { today: usageWindow(usage.today), last7Days: usageWindow(usage.last7Days), last30Days: usageWindow(usage.last30Days), currency: typeof usage.currency === "string" ? usage.currency : null } : null,
    };
  }
  if (detail.source !== "claude") return null;
  return {
    kind: "windows",
    gauges: detail.gauges ?? [],
    tokenProblem: claudeTokenProblem(meta),
    tokenRaw: claudeTokenRaw(meta),
    lastError: typeof meta.lastError === "string" && meta.lastError ? meta.lastError : null,
    stale: meta.stale === true,
    refreshing: meta.refreshing === true,
    credentialsExpired: meta.credentialsExpired === true,
    ...(loginDiagnosticOf(meta) !== undefined ? { loginDiagnostic: loginDiagnosticOf(meta), credentialsExpiredAt: typeof meta.credentialsExpiredAt === "number" && Number.isFinite(meta.credentialsExpiredAt) ? meta.credentialsExpiredAt : null } : {}),
    apiUsage: null,
  };
}

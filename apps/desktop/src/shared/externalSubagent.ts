// Fixed local owner bridge v1. Credentials,
// CLI arguments, raw driver output and arbitrary route names are not fields.
export const STATES = ["pending", "queued", "running", "cancelling", "completed", "failed", "blocked", "cancelled", "unknown", "rejected", "expired"] as const;
export type ExternalState = typeof STATES[number];
export const DRIVERS = ["codex-chatgpt", "codex-api", "claude-compatible"] as const;
export type ExternalDriver = typeof DRIVERS[number];
const operations = ["verify", "quota"] as const;
type Operation = typeof operations[number];

export interface ExternalQuery {
  page?: number;
  size?: number;
  model?: string;
  from?: string;
  to?: string;
  pending?: boolean;
  unread?: boolean;
  revision?: number;
}
export interface NewAccount {
  display_name: string;
  kind: ExternalDriver;
  model: string;
  notes: string;
  reasoning: string | null;
  base_url: string | null;
  key_env: string | null;
}
export type ExternalChange =
  | { op: "enable"; enabled: boolean }
  | { op: "addGroup"; name: string }
  | { op: "addAccount"; alias: string; group: string; model: string | null; create: NewAccount | null }
  | { op: "editAccount"; account: string; group: string; notes: string }
  | { op: "answer"; attemptId: string; questionId: string; text: string }
  | { op: "retire" | "cancelOperation"; account: string }
  | { op: "accountOperation"; account: string; operation: Operation }
  | { op: "grant"; account: string; project: string; session: string }
  | { op: "revoke"; grant: string }
  | { op: "decide"; attemptId: string; approve: boolean }
  | { op: "acknowledge" | "cancel" | "delete"; attemptId: string }
  | { op: "continue"; attemptId: string; account: string; brief: string };
export interface ExternalCommand { actionId: string; expectedRevision: number; change: ExternalChange }
export interface ExternalReceipt { revision: number; account?: string; attempt?: { runId: string; attemptId: string; state: ExternalState } }

type Guard<T> = (v: unknown) => v is T;
type Shape = Record<string, Guard<unknown>>;
type Known<G> = G extends Guard<infer T> ? T : never;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (max: number, empty = false): Guard<string> => (v): v is string =>
  typeof v === "string" && (empty || !!v.trim()) && v.length <= max && !v.includes("\0");
const name = text(80);
const note = text(2048, true);
const ref: Guard<string> = (v): v is string => text(200)(v) && !/[\s\\?#]/.test(v);
const model: Guard<string> = (v): v is string => typeof v === "string" && /^[\w.:/-]{1,160}$/.test(v);
export const isAttemptId: Guard<string> = (v): v is string => typeof v === "string" && /^[a-f0-9]{32}$/.test(v);
const natural: Guard<number> = (v): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const amount: Guard<number> = (v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const bool: Guard<boolean> = (v): v is boolean => typeof v === "boolean";
const date: Guard<string> = (v): v is string => typeof v === "string" && (v === "" || /^\d{4}-\d\d-\d\d$/.test(v));
const choice = <const T extends readonly (string | number | boolean)[]>(...values: T): Guard<T[number]> =>
  (v): v is T[number] => values.some(value => value === v);
const maybe = <T>(f: Guard<T>): Guard<T | null> => (v): v is T | null => v === null || f(v);
const list = <T>(f: Guard<T>): Guard<T[]> => (v): v is T[] => Array.isArray(v) && v.every(f);
const shape = <S extends Shape>(schema: S) => (v: unknown): v is { [K in keyof S]: Known<S[K]> } =>
  record(v) && Object.keys(v).length === Object.keys(schema).length &&
  Object.entries(schema).every(([k, f]) => Object.hasOwn(v, k) && f(v[k]));
const subset = (v: unknown, schema: Shape) =>
  record(v) && Object.entries(v).every(([k, value]) => Object.hasOwn(schema, k) && schema[k]!(value));
const driver = choice(...DRIVERS);
const operation = choice(...operations);
const state = choice(...STATES);
const alias: Guard<string> = (v): v is string => name(v) && /^[a-z0-9-]+$/.test(v) && !/^(con|prn|aux|nul|com\d|lpt\d)$/.test(v);
const envName: Guard<string> = (v): v is string => text(128)(v) && /^[a-zA-Z_]\w*$/.test(v);
const endpoint: Guard<string> = (v): v is string => {
  if (!text(1024)(v) || !/^https:\/\/[^/?#\s\\@]+(\/[^\\?#\s]*)?$/.test(v)) return false;
  try { const u = new URL(v); return !u.username && !u.password && !!u.host; } catch { return false; }
};
const manifest = shape({ display_name: name, kind: driver, model, notes: note,
  reasoning: maybe(choice("none", "minimal", "low", "medium", "high", "xhigh", "max")),
  base_url: maybe(endpoint), key_env: maybe(envName) });
const create: Guard<NewAccount> = (v): v is NewAccount => manifest(v) &&
  (v.kind === "codex-chatgpt" ? v.base_url === null && v.key_env === null : v.base_url !== null && v.key_env !== null);
const changeFields: Record<ExternalChange["op"], Shape> = {
  enable: { enabled: bool }, addGroup: { name },
  addAccount: { alias, group: name, model: maybe(model), create: maybe(create) },
  editAccount: { account: isAttemptId, group: name, notes: note },
  answer: { attemptId: isAttemptId, questionId: isAttemptId, text: text(4096) },
  retire: { account: isAttemptId }, cancelOperation: { account: isAttemptId },
  accountOperation: { account: isAttemptId, operation },
  grant: { account: isAttemptId, project: ref, session: ref },
  revoke: { grant: isAttemptId },
  decide: { attemptId: isAttemptId, approve: bool }, cancel: { attemptId: isAttemptId },
  acknowledge: { attemptId: isAttemptId }, delete: { attemptId: isAttemptId },
  continue: { attemptId: isAttemptId, account: isAttemptId, brief: text(32_000) },
};
function change(v: unknown): v is ExternalChange {
  if (!record(v) || typeof v.op !== "string" || !Object.hasOwn(changeFields, v.op)) return false;
  return shape({ op: choice(v.op), ...changeFields[v.op as ExternalChange["op"]] })(v);
}
export const validExternalCommand = shape({ actionId: model, expectedRevision: natural, change });
export function validExternalQuery(v: unknown): v is ExternalQuery {
  return record(v) && subset(v, { page: natural, size: natural, model: text(160, true), from: date, to: date, revision: natural, pending: bool, unread: bool })
    && !(v.unread && v.pending) && (v.size == null || (natural(v.size) && v.size >= 1 && v.size <= 100));
}
const handle = { runId: isAttemptId, attemptId: isAttemptId, state };
export function validExternalReceipt(v: unknown): v is ExternalReceipt {
  return record(v) && natural(v.revision) && subset(v, { revision: natural, account: isAttemptId, attempt: shape(handle) });
}
const quota = shape({ label: text(512, true), remaining: maybe(amount), balance: maybe(text(512, true)), window: maybe(text(128, true)), resetAt: maybe(natural), observedAt: maybe(natural), stale: bool });
const account = shape({ id: isAttemptId, alias, displayName: name, group: name, notes: note, model, driver, source: maybe(endpoint), epoch: natural, ready: bool,
  retired: bool, operation: maybe(operation), error: maybe(ref), busy: bool, quota: list(quota) });
const candidate = shape({ session: ref, name: maybe(text(512, true)), project: ref, projectName: maybe(text(512)), role: choice("director", "deputy", "member") });
const grant = shape({ id: isAttemptId, host: ref, project: ref, session: ref, account: isAttemptId, epoch: natural });
const attempt = shape({ ...handle, waiting: bool, lastConfirmed: ref, alias, model, account: isAttemptId, created: natural, expires: natural, reason: maybe(ref), sealed: bool, session: ref, project: ref });
const tokens = { input: maybe(natural), cached: maybe(natural), output: maybe(natural), reasoning: maybe(natural), usd: maybe(amount) };
const total = shape({ ...tokens, calls: natural, partial: natural, unknown: natural, unpriced: natural });
const usage: Guard<Record<string, Known<typeof total>>> = (v): v is Record<string, Known<typeof total>> =>
  record(v) && Object.entries(v).every(([id, entry]) => isAttemptId(id) && total(entry));
const header = { revision: natural, enabled: choice(true), pending: natural, unread: natural };
const inactive = shape({ enabled: choice(false), revision: natural });
const unchanged = shape({ unchanged: choice(true), revision: natural });
const inbox = shape(header);
const snapshot = shape({ ...header, groups: list(name), accounts: list(account), candidates: list(candidate), grants: list(grant), directory: maybe(text(32768)), claudeInstalled: bool,
  attempts: list(attempt), total: natural, usage, cliInstalled: bool });
export type ExternalAccount = Known<typeof account>;
export type ExternalAttempt = Known<typeof attempt>;
export type ExternalUsage = Known<typeof total>;
export type ExternalData = Known<typeof snapshot>;
export type ExternalSnapshot = ExternalData | Known<typeof inactive>;
export type ExternalInbox = Known<typeof inbox> | Known<typeof inactive>;
export type ExternalReply = ExternalSnapshot | Known<typeof unchanged>;
export const validExternalInbox = (v: unknown): v is ExternalInbox => inactive(v) || inbox(v);
export const validExternalSnapshot = (v: unknown): v is ExternalReply => inactive(v) || unchanged(v) || snapshot(v);
export const validExternalDetail = shape({
  ...handle, version: choice(1), revision: natural, summary: attempt, account: name, model, previous: maybe(isAttemptId),
  progress: list(shape({ at: natural, kind: choice("report", "commentary"), text: text(4096) })),
  question: maybe(shape({ questionId: isAttemptId, text: text(4096), asked: natural, ownerReady: bool, answered: bool, origin: choice("externalUntrustedText") })),
  brief: text(32_000), reason: maybe(ref), lastConfirmed: ref, workspace: choice("none"), tests: choice("notRun"),
  usage: maybe(shape({ ...tokens, partial: bool })), next: ref, modelNote: maybe(text(64_000)), modelNoteOrigin: choice("externalUntrustedText"),
  delivery: choice("requesterDirectorOwner", "requester"), driver, source: maybe(endpoint), epoch: natural, approved: maybe(natural),
  started: maybe(natural), ended: maybe(natural), originalDirector: maybe(ref), director: maybe(ref), canContinue: bool, unread: bool,
});
export type ExternalDetail = Known<typeof validExternalDetail>;

export type ExternalRequest =
  | { op: "inbox" }
  | { op: "snapshot"; query: ExternalQuery }
  | { op: "detail"; attemptId: string }
  | { op: "change"; command: ExternalCommand };
export type ExternalResponse = ExternalReply | ExternalInbox | ExternalDetail | ExternalReceipt;
export type Result<T> = { ok: true; value: T } | { ok: false; code: string; message: string };
export function validRequest(v: unknown): v is ExternalRequest {
  return shape({ op: choice("inbox") })(v)
    || shape({ op: choice("snapshot"), query: validExternalQuery })(v)
    || shape({ op: choice("detail"), attemptId: isAttemptId })(v)
    || shape({ op: choice("change"), command: validExternalCommand })(v);
}

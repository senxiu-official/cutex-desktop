// Turn-error surface (cutex `turn-error-surface`, contract 2026-11-04): a session whose last turn ended
// `failed` carries `activity.lastTurnError` on its resource (null once a later turn completes). The agent
// list shows a small error badge, the conversation header a banner with a localized summary, a link to the
// failed turn and — only when an unauthorized-family failure repeats — a way to the Profile's login.
// Timeline rows also work without the sidebar feature.
import { legacyTurnAccessFailure, readTurnFailureKind, type TurnFailureKind } from "@cutex-desktop/cutex-client";
import type { SessionResource } from "@cutex-desktop/protocol";
import type { MessageKey } from "../i18n";

export const TURN_ERROR_SURFACE_FEATURE = "turn-error-surface";
/** The camelCase spelling of the same capability (host `(kebab, camel)` table). */
const TURN_ERROR_SURFACE_FEATURE_CAMEL = "turnErrorSurface";

export interface LastTurnError {
  failureKind?: TurnFailureKind | null;
  turnId: string;
  message: string;
  /** Stable lowercase code: `refresh_token_reused`, `unauthorized`, a codexErrorInfo name, or `other`. */
  code: string;
  codexErrorInfo: unknown;
  at: string | null;
  /** Consecutive failed turns ending with this one (1 = the first). */
  consecutive: number;
}

export function turnErrorSurfaceOn(features: ReadonlySet<string> | null | undefined): boolean {
  return !!features && (features.has(TURN_ERROR_SURFACE_FEATURE) || features.has(TURN_ERROR_SURFACE_FEATURE_CAMEL));
}

/** The session's `activity.lastTurnError`, null when absent / null / malformed. */
export function lastTurnErrorOf(session: Pick<SessionResource, "activity"> | null | undefined): LastTurnError | null {
  const raw = session?.activity?.lastTurnError;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.turnId !== "string" || !r.turnId) return null;
  const failureKind = readTurnFailureKind(r) ?? legacyTurnAccessFailure(r.message);
  const consecutive = typeof r.consecutive === "number" && Number.isFinite(r.consecutive) && r.consecutive >= 1 ? Math.floor(r.consecutive) : 1;
  return {
    turnId: r.turnId,
    ...(failureKind ? { failureKind } : {}),
    message: typeof r.message === "string" ? r.message : "",
    code: typeof r.code === "string" && r.code ? r.code : "other",
    codexErrorInfo: r.codexErrorInfo ?? null,
    at: typeof r.at === "string" ? r.at : null,
    consecutive,
  };
}

/** Codes that mean the Profile's login was refused (a re-login may help when it repeats). */
const UNAUTHORIZED_FAMILY: ReadonlySet<string> = new Set(["unauthorized", "refresh_token_reused"]);

export const isUnauthorizedFamily = (e: Pick<LastTurnError, "code">): boolean => UNAUTHORIZED_FAMILY.has(e.code);

export type TurnCredential = "key" | "env" | "login" | "unknown";

/** A bound runtime variant can use different credentials from its profile's default. */
export function turnCredential(session: Pick<SessionResource, "launchBinding"> | undefined, authKind?: string): TurnCredential {
  const source = session?.launchBinding?.credential?.source;
  if (source === "env") return "env";
  if (source === "stored") return "key";
  if (source) return ["chatgptLogin", "claudeAccount", "kimiAccount", "antigravitySubscription"].includes(source) ? "login" : "unknown";
  if (authKind === "apiKey") return "key";
  return authKind === "chatgpt" || authKind === "claude" ? "login" : "unknown";
}

export function offersRelogin(e: Pick<LastTurnError, "code" | "consecutive" | "failureKind">, credential: TurnCredential): boolean {
  return credential === "login" && e.consecutive >= 2 && (e.failureKind ? e.failureKind === "auth_invalid" : isUnauthorizedFamily(e));
}

/** Longest error message the banner shows inline (the full text is its tooltip). */
export const TURN_ERROR_MESSAGE_MAX = 160;

export function truncateMessage(message: string, max = TURN_ERROR_MESSAGE_MAX): string {
  const line = message.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

const failureMessages = {
  auth_invalid: "turnError.failure.auth_invalid",
  key: "turnError.failure.key",
  env: "turnError.failure.env",
  login: "turnError.failure.login",
  insufficient_balance: "turnError.failure.insufficient_balance",
  quota: "turnError.failure.quota",
  provider_refused: "turnError.failure.provider_refused",
  region_blocked: "turnError.failure.region_blocked",
  rate_limited: "turnError.failure.rate_limited",
  provider_busy: "turnError.failure.provider_busy",
  network: "turnError.failure.network",
  model_not_found: "turnError.failure.model_not_found",
  runtime_error: "turnError.failure.runtime_error",
  unknown: "turnError.failure.unknown",
} satisfies Record<TurnFailureKind | TurnCredential, MessageKey>;

export function failureReason(t: Translate, kind: TurnFailureKind, credential: TurnCredential): string {
  const reason = kind === "auth_invalid" && credential !== "unknown" ? credential : kind;
  return t(failureMessages[reason]);
}

/** The reason part of the summary: the localized wording for known codes, else the (truncated) message. */
export function turnErrorReason(t: Translate, e: LastTurnError, credential: TurnCredential): string {
  if (e.failureKind) return failureReason(t, e.failureKind, credential);
  if (isUnauthorizedFamily(e) && credential !== "login") return failureReason(t, "auth_invalid", credential);
  if (e.code === "refresh_token_reused") return t("turnError.refreshTokenReused");
  if (e.code === "unauthorized") return t(e.consecutive >= 2 ? "turnError.unauthorizedRepeated" : "turnError.unauthorized");
  return truncateMessage(e.message) || e.code;
}

/** One line: 「上一回合失败：…」, or 「连续 N 个回合失败：…」 when it repeats. */
export function turnErrorSummary(t: Translate, e: LastTurnError, credential: TurnCredential): string {
  const reason = turnErrorReason(t, e, credential);
  return e.consecutive >= 2 ? t("turnError.repeatedWithReason", { n: e.consecutive, reason }) : t("turnError.withReason", { reason });
}

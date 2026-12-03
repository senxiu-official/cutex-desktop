// Google Antigravity (Gemini) runtime, cutex r308 (docs/development/antigravity-runtime-contract.md in cutex): the host
// sign-in status the desktop shows. The sign-in itself runs on the host (`agy acp --login` in a terminal, as the OS
// account that runs cutex); the status carries no URL, code, token, e-mail or credential path, and the desktop sends none.
import type { VariantModel } from "./profileVariants";

/** Host feature: Antigravity-kind Profiles can be created and discovered (even with the component missing). */
export const ANTIGRAVITY_PROFILES_FEATURE = "antigravity-runtime-profiles";
/** Host feature: the adapter and the pinned official CLI can start agents. */
export const ANTIGRAVITY_RUNTIME_FEATURE = "antigravity-runtime";

export const ANTIGRAVITY_STATES = ["componentMissing", "cliMissing", "unknown", "signedOut", "verificationRequired", "ready", "unavailable"] as const;
export type AntigravityState = (typeof ANTIGRAVITY_STATES)[number];

/** `GET /v2/antigravity/status` / `POST …/status/refresh {}` (owner-only). */
export interface AntigravityStatus {
  contractVersion: number;
  status: AntigravityState;
  /** When the facts were last observed by an official probe; null = never. */
  observedAt: string | null;
  cliVersion: string | null;
  tier: string | null;
  /** The models the official CLI reported (empty before a ready probe). */
  models: VariantModel[];
}

/** The reply as the desktop keeps it: unknown states fold into `unavailable`, odd fields into null. */
export function antigravityStatusOf(raw: unknown): AntigravityStatus | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
  const status = (ANTIGRAVITY_STATES as readonly string[]).includes(r.status as string) ? (r.status as AntigravityState) : "unavailable";
  const models = Array.isArray(r.models) ? (r.models.filter((m) => m && typeof m === "object" && typeof (m as { id?: unknown }).id === "string") as VariantModel[]) : [];
  return { contractVersion: typeof r.contractVersion === "number" ? r.contractVersion : 1, status, observedAt: str(r.observedAt), cliVersion: str(r.cliVersion), tier: str(r.tier), models };
}

/** `POST …/status/refresh` answer: the new status, or cutex's refusal. */
export type AntigravityRefreshResult = { ok: true; status: AntigravityStatus } | { ok: false; error: { code: string; message: string } };

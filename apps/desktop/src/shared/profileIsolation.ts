import { CORE_NAME } from "./brand";
import type { ProfileDetail } from "./ipc";

/** Optional, read-only fields on Codex variants in a profile detail GET. */
export interface ProfileFingerprint {
  installationId: string | null;
  installationIdSource: "profile" | "nativeHome" | "unknown";
  shared: boolean | null;
  telemetry: "off" | "on" | "unknown";
  telemetryScope: "managed" | "unknown";
  disabledChannels: ("analytics" | "statsig" | "otel" | "feedback" | "startupUpdateCheck")[];
  runtimeVersion: string | null;
  userAgent: string | null;
}

/**
 * Whose device identifier a runtime sends: `account` one per account (Native: this cutex account; Claude Code, Kimi: the
 * provider account), `agent` one per agent, `nativeHome` one per Native home.
 */
export type DeviceScope = "account" | "agent" | "nativeHome" | "unknown";

export type IsolationFact = "credential" | "device" | "runtimeEgress";

/**
 * The first version with each separation, per runtime. Only what a source or a release record shows (checked 2026-12-29);
 * absent: no version has it, it always was so (Native's credentials), the value is a shared one, or nothing confirms it.
 * - Native device: the installation ID per account needs both cutex r340 (a605cc3d1 sets `CODEX_PROFILE_INSTALLATION_ID`)
 *   and Native 0.177.3-r81 (cute-codex 7395b928cc reads it).
 * - Claude Code: each account has its own CLAUDE_CONFIG_DIR, which keeps the `device_id` it sends (`claude-accounts`, cutex
 *   743f4a6 = r219; two directories measured with the shipped CLI).
 * - Kimi: `kimi-accounts` / `kimi-runtime-profiles` are in cutex 60ab2f065 = r267 (docs/deploy/r266/RELEASE-SCOPE.md leaves
 *   them out); `kimi_launch.rs` copies the account's `device_id` into each agent's KIMI_CODE_HOME.
 * - DSH: a key per account (`stored_keys.rs`) from r267; each agent its own DSH_HOME from r265 (1c36212cd), where the pinned
 *   @deepseek-ai/dsh 0.2.1-rc.3 (package dsh-anonymous-user-id) keeps its random ID, one per DSH_HOME.
 * - Gemini (Antigravity): runs from r309 (588bd907e; the released r308, cb33064de, is without it), with the host's shared
 *   Google sign-in. Nothing shows where its CLI keeps a device identifier: `unknown`.
 * - account proxy (`profile-proxy`): Native and Claude Code from r241 (00de417; r240h1 9820e51 is without it). cutex starts
 *   the other three without any proxy (`dsh.rs` launch environment, through r361).
 */
export const ISOLATION_SINCE: Readonly<Record<string, Partial<Record<IsolationFact, string>>>> = {
  codex: { device: `${CORE_NAME} r340 + Native 0.177.3-r81`, runtimeEgress: `${CORE_NAME} r241` },
  claude: { credential: `${CORE_NAME} r219`, device: `${CORE_NAME} r219`, runtimeEgress: `${CORE_NAME} r241` },
  kimi: { credential: `${CORE_NAME} r267`, device: `${CORE_NAME} r267` },
  dsh: { credential: `${CORE_NAME} r267`, device: `${CORE_NAME} r265` },
};

export interface ProfileIsolationView {
  browserEgress: "independent";
  variants: Array<{
    id: string;
    /** `none`: the account has no sign-in or credential source set (or one cutex does not know). */
    credential: "profile" | "account" | "host" | "environment" | "none" | "unknown";
    device: DeviceScope;
    runtimeEgress: "profile" | "host" | "unknown";
  }>;
}

/** Mutation replies omit the GET-only observations. Carry them across an edit of the same
 * account and variant, never across a fresh read or a replacement with the same name. */
export function retainProfileFingerprints(previous: ProfileDetail | null, next: ProfileDetail): ProfileDetail {
  if (!previous?.id || previous.id !== next.id || !next.runtimeVariants || !previous.runtimeVariants?.some(v => v.fingerprint)) return next;
  const runtimeVariants = next.runtimeVariants.map(v => {
    if (v.runtime !== "codex" || v.fingerprint || v.device !== undefined) return v;
    const prior = previous.runtimeVariants?.find(old => old.id === v.id && old.runtime === v.runtime);
    return prior?.fingerprint ? { ...v, device: prior.device, fingerprint: prior.fingerprint } : v;
  });
  const isolation = next.isolation;
  if (!isolation) return { ...next, runtimeVariants };
  const variants = isolation.variants.map(v => {
    const device = runtimeVariants.find(item => item.id === v.id)?.device;
    return device === undefined ? v : { ...v, device };
  });
  return { ...next, runtimeVariants, isolation: { ...isolation, variants } };
}

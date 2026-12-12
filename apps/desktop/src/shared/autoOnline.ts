// 开机自动上线 (cutex r331 `runtime-auto-online-on-boot`, contract from gemini-runtime 2026-12-11): whether cutex starts
// an agent's runtime when the host boots. The resource carries the effective value (`autoOnlineOnBoot`; personal
// assistants default on, others off); the owner-only update takes `{ enabled }` and no revision fence (store
// performSessionAction). Hosts without the capability show nothing.
import type { SessionResource } from "@cutex-desktop/protocol";

export const AUTO_ONLINE_FEATURE = "runtime-auto-online-on-boot";
export const AUTO_ONLINE_METHOD = "cutex/session/autoOnlineOnBoot/update";

/** Throws unless `params` is exactly `{ enabled: boolean }`. */
export function checkAutoOnlineParams(params: Record<string, unknown>): void {
  const keys = Object.keys(params);
  if (keys.length !== 1 || keys[0] !== "enabled" || typeof params.enabled !== "boolean") throw new Error("autoOnlineOnBoot: params must be { enabled: boolean }");
}

/** The effective value cutex reports; undefined when the resource has none (older host). */
export function autoOnlineOf(s: Pick<SessionResource, "autoOnlineOnBoot">): boolean | undefined {
  return typeof s.autoOnlineOnBoot === "boolean" ? s.autoOnlineOnBoot : undefined;
}

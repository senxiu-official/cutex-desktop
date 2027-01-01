import type { ProfileDetail } from "../shared/ipc";
import type { DeviceScope, ProfileIsolationView } from "../shared/profileIsolation";

/** Where each runtime keeps its device identifier (evidence: shared/profileIsolation ISOLATION_SINCE; `unknown` without
 * any). cutex reports it for Native only, whose scope depends on the selected version; a value it reports always wins. */
function deviceScope(runtime: string, credential: string | undefined): DeviceScope {
  switch (runtime) {
    case "codex": return "nativeHome";
    case "claude": return "account";
    // Without a sign-in set there is no saying which identifier it will send.
    case "kimi": return credential === "kimiAccount" ? "account" : credential === "none" || !credential ? "unknown" : "agent";
    case "dsh": return "agent";
    default: return "unknown";
  }
}

/** Runtimes cutex starts without any proxy setting: their requests use the host's network as it is. */
const HOST_NETWORK: ReadonlySet<string> = new Set(["antigravity", "dsh", "kimi"]);

/** Use the host's reported credential and enabled variants. Device scope describes
 * the verified storage boundary, without inferring the identity of a running pin. */
export function withProfileIsolation(profile: ProfileDetail): ProfileDetail {
  if (!Array.isArray(profile.runtimeVariants)) return profile;
  const source = profile.credential?.source;
  const credential = source === "stored" || source === "chatgptLogin" ? "profile"
    : source === "claudeAccount" || source === "kimiAccount" ? "account"
    : source === "antigravitySubscription" ? "host" : source === "env" ? "environment" : source === "none" ? "none" : "unknown";
  const isolation: ProfileIsolationView = {
    browserEgress: "independent",
    variants: profile.runtimeVariants.map(variant => ({
      id: variant.id,
      credential,
      device: variant.device ?? deviceScope(variant.runtime, source),
      runtimeEgress: (variant.runtime === "codex" || variant.runtime === "claude") && profile.proxy ? "profile"
        : HOST_NETWORK.has(variant.runtime) ? "host" : "unknown",
    })),
  };
  return { ...profile, isolation };
}

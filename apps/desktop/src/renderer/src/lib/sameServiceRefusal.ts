import { errorCode } from "./transientError";

export function historySwitchKey(error: unknown) {
  const message = error instanceof Error ? error.message : error;
  switch (errorCode(error) ?? message) {
    case "same_service_history_replay_unsupported": return "sameService.historyBlocked";
    case "profile_switch_busy": return "sameService.historyBusy";
    case "profile_switch_recovery_unconfirmed": return "sameService.error.profile_switch_recovery_unconfirmed";
    default: return null;
  }
}

export function switchStartKey(error: unknown) {
  const issue = error as { code?: unknown; message?: unknown } | null;
  const code = issue?.code ?? errorCode(error);
  const message = typeof error === "string" ? error : issue?.message;
  // Retryable on the wire, but only taking the agent offline helps: its words, never an automatic retry.
  if (code === "profile_switch_recovery_unconfirmed") return "sameService.error.profile_switch_recovery_unconfirmed";
  if (typeof message !== "string" || (code && code !== "runtime_start_failed" && code !== "runtime_mutation_failed")) return null;
  const detail = message.split(": ").at(-1);
  switch (detail) {
    case "the confirmed same-service target route changed before launch": return "sameService.routeChanged";
    case "the reviewed Native launch differs from the saved same-service context boundary": return "sameService.modelChanged";
    case "the account group changed before same-service launch": return "sameService.groupChanged";
    case "the target account is outside the project's account scope": return "sameService.scopeChanged";
    default: return null;
  }
}

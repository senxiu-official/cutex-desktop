import type { SessionResource } from "@cutex-desktop/protocol";

// Full resources have runtime.*. Management summaries expose the same observation
// flat. Neither the summary's activity status nor an old turn id proves a connection.
export type ConnectionProblem = "session_offline" | "runtime_disconnected" | "runtime_binding_mismatch"
  | "runtime_closing" | "runtime_stopped" | "unconfirmed";

export const connectionKeys = {
  session_offline: "runtime.connection.session_offline",
  runtime_disconnected: "runtime.connection.runtime_disconnected",
  runtime_binding_mismatch: "runtime.connection.runtime_binding_mismatch",
  runtime_closing: "runtime.connection.runtime_closing",
  runtime_stopped: "runtime.connection.runtime_stopped",
  unconfirmed: "runtime.connection.unconfirmed",
} as const;

export const queueKeys = {
  offlineAutoStart: "runtime.queue.offlineAutoStart",
  session_offline: "runtime.queue.session_offline",
  runtime_disconnected: "runtime.queue.runtime_disconnected",
  runtime_binding_mismatch: "runtime.queue.runtime_binding_mismatch",
  runtime_closing: "runtime.queue.runtime_closing",
  runtime_stopped: "runtime.queue.runtime_stopped",
  unconfirmed: "runtime.queue.unconfirmed",
} as const;

interface Observation {
  connectionReason?: string | null;
  runtimeStatus?: string;
  runtimeGeneration?: number;
  appServerConnected?: boolean;
  activeTurnId?: string | null;
  attentionRunning?: unknown;
  runtime?: Pick<SessionResource["runtime"], "status" | "appServerConnected" | "connectionReason">;
}

export function connectionProblem(row: Observation | null | undefined): ConnectionProblem | null {
  if (!row) return null;
  const reason = row.runtime ? row.runtime.connectionReason : row.connectionReason;
  switch (reason) {
    case "session_offline": case "runtime_disconnected": case "runtime_binding_mismatch":
    case "runtime_closing": case "runtime_stopped": return reason;
  }
  const status = row.runtime ? row.runtime.status : row.runtimeStatus;
  const connected = row.runtime ? row.runtime.appServerConnected : row.appServerConnected;
  if (status === "offline") return "session_offline";
  if (status === "online" && connected === false) return "runtime_disconnected";
  // Older full resources may only carry the explicit runtime status. A flat
  // summary must independently confirm connectivity and runtimeStatus.
  if (status !== "online" || (!row.runtime && connected !== true) || (reason && reason !== "request_outcome_unknown")) return "unconfirmed";
  return null;
}

/** A missing observer is normal for an offline agent. Still suppress stale activity. */
export function runtimeWarning(reason: ConnectionProblem | null) {
  return reason === "session_offline" ? null : reason;
}

export function manualStartKey(reason: ConnectionProblem | null) {
  if (reason === "runtime_disconnected") return "runtime.connection.reconnect" as const;
  if (reason === "session_offline" || reason === "runtime_stopped") return "menu.start" as const;
  return null;
}

export function queueRuntimeState(reason: ConnectionProblem | null, offlineSubmit: boolean): keyof typeof queueKeys | null {
  return reason === "session_offline" && offlineSubmit ? "offlineAutoStart" : reason;
}

export function allowAutomaticStart(row: Observation | undefined): boolean {
  const reason = connectionProblem(row);
  return !reason || reason === "session_offline";
}

/** Keep the original observation and generation. Never save a stale running projection. */
export function connectedResource<T extends Observation>(row: T): T {
  const reason = connectionProblem(row);
  if (!reason) return row;
  const rt = row.runtime as SessionResource["runtime"] | undefined;
  const clear = rt && (rt.activeTurnId || rt.activeTurnObservedAt || rt.pausedAtTool || rt.status === "online" && reason !== "unconfirmed");
  if (!clear && !row.activeTurnId && !row.attentionRunning) return row;
  return {
    ...row,
    ...(row.activeTurnId ? { activeTurnId: null } : {}),
    ...(row.attentionRunning ? { attentionRunning: null } : {}),
    ...(clear ? { runtime: {
      ...rt, activeTurnId: null, activeTurnObservedAt: null, pausedAtTool: false,
      ...(rt.status === "online" && reason !== "unconfirmed" ? { status: "offline", connectionReason: reason } : {}),
    } } : {}),
  };
}

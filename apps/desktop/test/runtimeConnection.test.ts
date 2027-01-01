import { describe, expect, it } from "vitest";
import type { SessionResource } from "@cutex-desktop/protocol";
import { hostFeatureSet } from "../src/shared/users";
import { agentStatus } from "../src/renderer/src/lib/sidebar";
import { sessionBusy, workHeld } from "../src/renderer/src/lib/workState";
import { allowAutomaticStart, manualStartKey, connectedResource, connectionProblem } from "../src/renderer/src/lib/runtimeConnection";

const old = { activeTurnId: "old", attentionRunning: { turnId: "old" } };
const resource = (connectionReason?: string | null, status = "online", appServerConnected = true) => ({
  lifecycle: "active", ...old, workState: "generating",
  runtime: { ...old, connectionReason, status, runtimeGeneration: 5, appServerConnected, activeTurnObservedAt: "earlier", lastError: "private text" },
}) as unknown as SessionResource & typeof old;

describe("runtime-connection-reason", () => {
  it("accepts either advertised spelling and treats older hosts as unadvertised", () => {
    expect(hostFeatureSet({ features: { runtimeConnectionReason: true } }).has("runtime-connection-reason")).toBe(true);
    expect(hostFeatureSet({ featureList: ["runtime-connection-reason"] }).has("runtime-connection-reason")).toBe(true);
    expect(hostFeatureSet({}).has("runtime-connection-reason")).toBe(false);
  });
  it.each(["runtime_disconnected", "session_offline", "runtime_binding_mismatch", "runtime_closing", "runtime_stopped"] as const)(
    "%s overrides stale activity in full records and in summaries", reason => {
      const before = resource(reason);
      const row = connectedResource(before);
      expect(row.runtime.activeTurnId).toBeNull();
      expect(row.runtime.activeTurnObservedAt).toBeNull();
      expect(row.attentionRunning).toBeNull();
      expect(row.activeTurnId).toBeNull();
      expect(before.runtime.activeTurnId).toBe("old");
      expect(sessionBusy(before)).toBe(false);
      expect(workHeld({ ...before, workState: "held" })).toBe(false);
      expect(agentStatus(before, false)).toBe("offline");
      expect(manualStartKey(reason)).toBe(reason === "runtime_disconnected" ? "runtime.connection.reconnect"
        : reason === "session_offline" || reason === "runtime_stopped" ? "menu.start" : null);
      expect(allowAutomaticStart(before)).toBe(reason === "session_offline");
      const summary = { status: "running", runtimeStatus: "online", appServerConnected: true, connectionReason: reason, ...old };
      expect(connectedResource(summary)).toMatchObject({ activeTurnId: null, attentionRunning: null });
    });
  it("uses the connection bit on legacy hosts and ignores old ids, activity status and unknown states", () => {
    expect(connectionProblem(resource(undefined, "online", false))).toBe("runtime_disconnected");
    expect(connectionProblem(resource(undefined, "offline", true))).toBe("session_offline");
    expect(connectionProblem(resource(undefined, "unknown"))).toBe("unconfirmed");
    expect(connectionProblem({ ...old, runtimeStatus: "unknown", appServerConnected: true })).toBe("unconfirmed");
    expect(connectionProblem({ ...old })).toBe("unconfirmed");
    expect(connectedResource({ ...old, runtimeStatus: "online", appServerConnected: true })).toEqual(expect.objectContaining(old));
  });
  it("does not infer a disconnect from request_outcome_unknown or a last error", () => {
    const current = resource(null);
    current.runtime.lastError = { code: "request_outcome_unknown" };
    expect(connectedResource(current)).toBe(current);
    expect(connectionProblem(resource("request_outcome_unknown"))).toBeNull();
    expect(agentStatus(current, false)).toBe("running");
  });
});

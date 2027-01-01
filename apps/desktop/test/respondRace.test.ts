// Answering a native server request (store.respond) while another client (phone, second desktop)
// may answer it too: a request resolved elsewhere never comes back into the dock; a failure that a
// retry can fix puts it back.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EventEnvelope } from "@cutex-desktop/protocol";
import { applyEvent, timelineFromThreadRead } from "../src/renderer/src/lib/timeline";
import { translate } from "../src/renderer/src/i18n";
import { viewKey } from "../src/renderer/src/lib/viewKey";
import { useApp } from "../src/renderer/src/store";

const api = vi.hoisted(() => ({
  respond: vi.fn<(...args: unknown[]) => Promise<void>>(),
  bootstrap: vi.fn<(...args: unknown[]) => Promise<never>>(),
  subscribe: vi.fn(async () => undefined),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api, onEvent: () => () => {} }));

const REQUEST = { id: 7, method: "item/commandExecution/requestApproval", params: { threadId: "t", command: "rm -rf build" } };
const ACCEPT = { result: { decision: "accept" } };
const UNREACHABLE = "cutex management API unreachable at http://127.0.0.1:24270";

const resolvedEvent = (requestId: number) =>
  ({ correlation: {}, native: { kind: "notification", message: { method: "serverRequest/resolved", params: { threadId: "t", requestId } } } }) as unknown as EventEnvelope;

function seed() {
  const timeline = timelineFromThreadRead({ thread: { id: "t", turns: [] } }, [{ runtimeGeneration: 3, native: REQUEST }]);
  useApp.setState({ selectedId: "a", sessions: { [viewKey("local", "a")]: { timeline, runtimeGeneration: 3, version: 0 } as never }, notice: null });
  return timeline;
}

describe("store.respond with several clients", () => {
  beforeEach(() => {
    api.respond.mockReset();
    api.bootstrap.mockReset();
    api.bootstrap.mockImplementation(() => new Promise<never>(() => {}));
  });

  it("success: the card is gone, nothing left in flight", async () => {
    api.respond.mockResolvedValueOnce(undefined);
    const timeline = seed();
    await useApp.getState().respond(7, ACCEPT);
    expect(api.respond).toHaveBeenCalledWith("a", 3, 7, ACCEPT);
    expect(timeline.pending.size).toBe(0);
    expect(timeline.answering.size).toBe(0);
    expect(useApp.getState().notice).toBeNull();
  });

  it("another client answered first (409 server_request_resolved): not put back, a notice instead of an error", async () => {
    api.respond.mockRejectedValueOnce(new Error("server_request_resolved: the native server request was already resolved"));
    const timeline = seed();
    await useApp.getState().respond(7, ACCEPT);
    expect(timeline.pending.has("7")).toBe(false);
    expect(timeline.answering.size).toBe(0);
    expect(useApp.getState().notice).toMatchObject({ text: translate("interaction.err.resolved"), tone: "info" });
  });

  it("no longer pending (404 server_request_not_found): not put back", async () => {
    api.respond.mockRejectedValueOnce(new Error("server_request_not_found: the exact native server request is not pending for this runtime generation"));
    const timeline = seed();
    await useApp.getState().respond(7, ACCEPT);
    expect(timeline.pending.has("7")).toBe(false);
    expect(useApp.getState().notice).toMatchObject({ text: translate("interaction.err.gone"), tone: "info" });
  });

  // A 403 refusal (device_scope_denied / owner_required) may come from a card that is out of date: the agent is read
  // again first, and a request that has gone says so instead of the refusal.
  const boot = (pending: unknown[]) => ({ checkpoint: { streamId: "s", cursor: null }, native: { result: { thread: { id: "t", turns: [] } } }, cutexState: { pendingServerRequests: pending, runtime: { runtimeGeneration: 3 }, userInputQueue: [], agentBusMessages: [], agentBusSentMessages: [] } });
  it("refused (403 owner_required) but the request has gone meanwhile: read again, then 不再等待, not the refusal", async () => {
    api.respond.mockRejectedValueOnce(new Error("owner_required: only the host owner answers this request this way"));
    api.bootstrap.mockImplementation(() => Promise.resolve(boot([])) as never);
    seed();
    await useApp.getState().respond(7, ACCEPT);
    expect(api.bootstrap).toHaveBeenCalled();
    expect(useApp.getState().notice).toMatchObject({ text: translate("interaction.err.gone"), tone: "info" });
  });

  it("refused (403 device_scope_denied) and still pending after the re-read: the card is back with the refusal", async () => {
    api.respond.mockRejectedValueOnce(new Error("device_scope_denied: this device may not do this (required: full)"));
    api.bootstrap.mockImplementation(() => Promise.resolve(boot([{ runtimeGeneration: 3, native: REQUEST }])) as never);
    seed();
    await useApp.getState().respond(7, ACCEPT);
    expect(api.bootstrap).toHaveBeenCalled();
    expect(useApp.getState().notice).toMatchObject({ text: translate("interaction.err.scopeDenied"), tone: "error" });
    expect(useApp.getState().sessions[viewKey("local", "a")]!.timeline.pending.has("7")).toBe(true);
  });

  it("serverRequest/resolved while the reply is in flight: a failing reply does not bring the card back", async () => {
    let fail!: (e: unknown) => void;
    api.respond.mockImplementationOnce(() => new Promise<void>((_, reject) => (fail = reject)));
    const timeline = seed();
    const answer = useApp.getState().respond(7, ACCEPT);
    expect(timeline.pending.has("7")).toBe(false);
    expect(timeline.answering.has("7")).toBe(true);
    // What the session event handler does with the stream event.
    applyEvent(timeline, resolvedEvent(7));
    fail(new Error(UNREACHABLE));
    await answer;
    expect(timeline.pending.has("7")).toBe(false);
    expect(timeline.answering.size).toBe(0);
    expect(useApp.getState().notice).toBeNull();
  });

  it("a failure a retry can fix (daemon unreachable): the card comes back with the error", async () => {
    api.respond.mockRejectedValueOnce(new Error(UNREACHABLE));
    const timeline = seed();
    await useApp.getState().respond(7, ACCEPT);
    expect(timeline.pending.get("7")).toEqual(REQUEST);
    expect(timeline.answering.size).toBe(0);
    expect(useApp.getState().notice).toMatchObject({ text: UNREACHABLE, tone: "error" });
  });

  it("runtime restarted (412 stale_runtime_generation): re-reads the agent instead of restoring the card", async () => {
    api.respond.mockRejectedValueOnce(new Error("stale_runtime_generation: the app-server runtime generation no longer matches this request occurrence"));
    const timeline = seed();
    await useApp.getState().respond(7, ACCEPT);
    expect(timeline.pending.has("7")).toBe(false);
    expect(api.bootstrap.mock.calls.map((call) => call[0])).toEqual(["a"]);
    expect(useApp.getState().sessions[viewKey("local", "a")]?.resyncing).toBe(true);
    expect(useApp.getState().notice).toMatchObject({ text: translate("interaction.err.stale"), tone: "info" });
  });
});

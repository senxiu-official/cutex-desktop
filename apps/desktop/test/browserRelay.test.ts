import { afterEach, describe, expect, it, vi } from "vitest";
import { CutexClient } from "@cutex-desktop/cutex-client";
import { ProtocolError } from "@cutex-desktop/browser-protocol";
import { BrowserRelay, type BrowserTabObservation, type RelayExecutionContext } from "../src/main/browser/relay";
import { BrowserRelayError, parseRelayMessage, parseRelayRegistration, relayError, relayErrorDetail, RELAY_MAX_BYTES, type RelayCommand, type RelayLease } from "../src/main/browser/relayTypes";
const key = "a".repeat(64), generation = "00000000-0000-4000-8000-000000000001";
const binding = { hostId: "host", deviceId: "device", providerId: "browser" as const, executor: "inApp" as const, connectionGeneration: generation };
const lease = (): RelayLease => ({ leaseId: "lease", cutexSessionId: "session", target: { hostId: "host", deviceId: "device", guestId: "guest" }, state: "active", title: "Dummy", url: "http://localhost/", origin: "owner", agentName: "Fixture" });
const command = (overrides: Partial<RelayCommand> = {}): RelayCommand => ({ version: 1, providerId: "browser", deviceId: "device", connectionGeneration: generation, kind: "command", requestId: "request", dispatchSeq: 1, remainingMs: 1000, cutexSessionId: "session", turnId: "turn", target: { hostId: "host", deviceId: "device", guestId: "guest" }, leaseId: "lease", title: "PRIVATE_TITLE", operation: { kind: "tab.act", action: { kind: "click", ref: "ref" } }, purpose: "agent", ...overrides });
const registration = () => ({ ...binding, connectionKey: key, heartbeatMs: 10_000, offlineMs: 30_000 });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const flush = async () => { for (let i = 0; i < 80; i++) await Promise.resolve(); };
function deferred<T>() { let resolve!: (value: T) => void, reject!: (reason: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
const grant = () => ({ deviceId: "device", guestId: "guest", cutexSessionId: "session", title: "Dummy", url: "http://localhost/", source: { kind: "owner" as const } });
const activePending = (): RelayLease => ({ ...lease(), leaseId: "pending" });
const sample: BrowserTabObservation = { committedUrl: "https://example.test/first", pendingUrl: "https://example.test/next",
  title: "First", pageGeneration: 3, loading: true, controller: "agent", availability: "background" };
const instances: BrowserRelay[] = [];
afterEach(() => { for (const instance of instances.splice(0)) instance.stop(); vi.useRealTimers(); });
function fixture(options: { execute?: (command: RelayCommand, context: RelayExecutionContext) => Promise<any>; inventory?: RelayLease[]; first?: unknown; streamType?: string; response?: (route: string, body: any, count: number) => Response | Promise<Response> | undefined; requestTimeoutMs?: number; errorDetail?: boolean; capabilities?: string[] } = {}) {
  let controller: ReadableStreamDefaultController<Uint8Array>, regCount = 0, mono = 0, wall = 100_000;
  let leases = [lease()]; const requests: { route: string; headers: Headers; body: any }[] = [], states: unknown[] = [], audits: unknown[] = [];
  const execute = vi.fn(options.execute ?? (async () => ({ kind: "tab.act", pageGeneration: 1 })));
  const gen = () => `00000000-0000-4000-8000-${String(regCount).padStart(12, "0")}`;
  const envelope = (data: unknown) => `event: browser_relay\ndata: ${JSON.stringify(data)}\n\n`;
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const route = new URL(String(input)).pathname, body = init?.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ route, headers: new Headers(init?.headers), body });
    const override = options.response?.(route, body, regCount); if (override) return override;
    if (route.endsWith("/register")) { regCount++; return json({ ...registration(), connectionGeneration: gen() }); }
    if (route.endsWith("/commands/stream")) return new Response(new ReadableStream<Uint8Array>({ start(c) { controller = c; c.enqueue(new TextEncoder().encode(envelope(options.first ?? { version: 1, providerId: "browser", deviceId: "device", connectionGeneration: gen(), kind: "inventory", leases: options.inventory ?? leases }))); } }), { headers: { "Content-Type": options.streamType ?? "text/event-stream" } });
    if (route.endsWith("/result")) return json({ accepted: true, late: false });
    if (route.endsWith("/revoke")) return json({ revoked: true });
    if (route.endsWith("/heartbeat")) return json({ online: true });
    if (route.endsWith("/grant")) return json({ ...lease(), state: "pending", leaseId: "pending" });
    if (route.endsWith("/activate")) return json({ ...lease(), state: "active", leaseId: "pending" });
    throw Error("Unexpected fixture route");
  });
  const client = new CutexClient({ baseUrl: "http://relay-fixture.test", token: "PRIVATE_CREDENTIAL" }, { fetch });
  const revokeLocal = vi.fn((id: string) => { leases = leases.filter(value => value.leaseId !== id); });
  const relay = new BrowserRelay({ hostId: "host", deviceId: "device", client, execute, localLeases: () => leases, observeTab: () => sample, revokeLocal, onState: value => states.push(value), onAudit: value => audits.push(value), monotonicNow: () => mono, wallNow: () => wall, reconnectDelayMs: 10, requestTimeoutMs: options.requestTimeoutMs, errorDetail: () => options.errorDetail === true, ...(options.capabilities ? { capabilities: () => options.capabilities! } : {}) }); instances.push(relay);
  return { relay, execute, requests, states, audits, revokeLocal, client, setMono: (v: number) => { mono = v; }, setWall: (v: number) => { wall = v; }, setLeases: (v: RelayLease[]) => { leases = v; }, send: (value: unknown) => controller.enqueue(new TextEncoder().encode(envelope(value))), raw: (value: string) => controller.enqueue(new TextEncoder().encode(value)), disconnect: () => controller.close(), results: () => requests.filter(r => r.route.endsWith("/result")).map(r => r.body) };
}
describe("strict relay wire", () => {
  it.each(["\u3000legacy-report.txt", "NUL .legacy-report.txt"])(
    "refuses an incompatible selection name on its own request (%s)",
    async name => {
      const f = fixture({ capabilities: ["browser-task-files-v1"], errorDetail: true });
      const selection = command({ operation: { kind: "tab.files", mode: "set", ref: "ref",
        files: [{ fileRef: "cutex:file/report", name, bytes: 1, sha256: "a".repeat(64) }] } });
      await f.relay.start();
      f.send(selection);
      await flush();
      f.send(selection);
      await flush();
      expect(f.execute).not.toHaveBeenCalled();
      expect(f.results()).toMatchObject([
        { status: "failed", operationKind: "tab.files", error: { code: "invalid_request",
          detail: { field: "name", reason: "invalid_task_file_name" } } },
        { status: "failed", operationKind: "tab.files", metadataOnly: true },
      ]);
      expect(JSON.stringify([f.results(), f.audits])).not.toContain("legacy-report");
      const next = command({ requestId: "next", dispatchSeq: 2 });
      f.send(next);
      await flush();
      expect(f.execute).toHaveBeenCalledExactlyOnceWith(next, expect.any(Object));
      expect(f.results().at(-1)).toMatchObject({ status: "succeeded", operationKind: "tab.act" });
      expect(f.relay.online).toBe(true);
      expect(f.revokeLocal).not.toHaveBeenCalled();
    },
  );
  it.each([false, true])("reports preset refusal without leaking input or adding unnegotiated fields (detail %s)", async errorDetail => {
    const detail = { reason: "dialog_accept_needs_bound_click", rule: "click_with_dialog" };
    const f = fixture({ errorDetail, capabilities: ["browser-click-dialog-v1"], execute: async () => {
      throw new BrowserRelayError("permission_denied", undefined, undefined, detail);
    } });
    const cmd = command({ operation: { kind: "tab.act", action: { kind: "dialog", response: "accept", promptText: "PRIVATE_PROMPT" } } });
    await f.relay.start();
    f.send(cmd); await flush(); f.send(cmd); await flush();
    expect(f.execute).toHaveBeenCalledOnce();
    expect(f.results()[0].error).toStrictEqual({ code: "permission_denied", ...(errorDetail && { detail }) });
    expect(JSON.stringify([f.results(), f.audits])).not.toContain("PRIVATE_PROMPT");
  });
  it.each([true, false])("dispatches a long transfer only with a separate device capability (%s)", async enabled => {
    const f = fixture({
      capabilities: ["browser-task-files-v1", ...(enabled ? ["browser-task-files-transfer-deadline-v1"] : [])],
      execute: async (_command, ctx) => {
        expect(ctx.remainingMs()).toBe(225_000);
        return { kind: "tab.files", mode: "set", selected: true, multiple: false, count: 1 };
      },
    });
    await f.relay.start();
    f.send(command({ remainingMs: 225_000, operation: { kind: "tab.files", mode: "set", ref: "ref",
      files: [{ fileRef: "cutex:file/report", name: "report.txt", bytes: 1, sha256: "a".repeat(64) }] } }));
    await flush();
    expect(f.execute).toHaveBeenCalledTimes(enabled ? 1 : 0);
    expect(f.results().at(-1)).toMatchObject(enabled ? { status: "succeeded" } : { error: { code: "unsupported_operation" } });
  });
  const evidenceCap = "browser-action-evidence-v1", errorCap = "browser-error-detail-v1";
  it.each([
    [[], false, false], [[], true, false], [[errorCap], true, false],
    [[evidenceCap], true, false], [[evidenceCap, errorCap], false, false], [[evidenceCap, errorCap], true, true],
  ] as [string[], boolean, boolean][])("error evidence needs both repeats (%j) and host error detail (%s)", async (capabilities, errorDetail, enabled) => {
    const evidence = { downAck: true as const, before: "private", after: "", verified: false };
    const f = fixture({ capabilities, errorDetail, execute: async () => {
      throw new BrowserRelayError("outcome_unknown", undefined, undefined, { stage: "execute", evidence });
    } });
    await f.relay.start(); f.send(command()); await flush();
    expect(f.results()[0].error).toEqual({ code: "outcome_unknown", ...(errorDetail && {
      detail: { stage: "execute", ...(enabled && { evidence }) } }) });
    f.send(command()); await flush();
    expect(f.results()[1]).toMatchObject({ metadataOnly: true, status: "outcome_unknown" });
    expect(JSON.stringify([f.results()[1], f.audits])).not.toContain("private");
    expect(f.execute).toHaveBeenCalledOnce();
  });
  it.each(["cancel", "lease-revoked"])("keeps only mechanical evidence when %s wins the race", async kind => {
    const f = fixture({ capabilities: [evidenceCap, errorCap], errorDetail: true, execute: async (_command, context) => {
      context.onEvidence?.({ downAck: true, before: "private" });
      return new Promise(() => {});
    } });
    await f.relay.start(); f.send(command()); await flush();
    f.send({ version: 1, providerId: "browser", deviceId: "device", connectionGeneration: generation, kind, reason: "owner",
      ...(kind === "cancel" ? { requestId: "request", dispatchSeq: 1 } : { leaseId: "lease" }) });
    await flush();
    expect(f.results()[0].error).toEqual({ code: "outcome_unknown", detail: { evidence: { downAck: true } } });
    expect(f.execute.mock.calls[0]![1].signal.aborted).toBe(true);
    expect(JSON.stringify(f.audits)).not.toContain("private");
  });
  it.each([false, true])("downgrades a capability missing on either side of registration (initial=%s)", async initial => {
    const capabilities = initial ? [evidenceCap, errorCap] : [errorCap];
    const f = fixture({ capabilities, errorDetail: true, execute: async () => {
      if (initial) capabilities.shift(); else capabilities.push(evidenceCap);
      return { kind: "tab.act", pageGeneration: 1, evidence: { observed: true } };
    } });
    await f.relay.start(); f.send(command()); await flush();
    expect(f.results()[0].result).toEqual({ kind: "tab.act", pageGeneration: 1 });
  });
  it("drops a malformed evidence object without changing the failure", async () => {
    const f = fixture({ capabilities: [evidenceCap, errorCap], errorDetail: true, execute: async () => {
      throw Object.assign(new ProtocolError("outcome_unknown", "private"), { evidence: { redacted: true, before: "private" } });
    } });
    await f.relay.start(); f.send(command()); await flush();
    expect(f.results()[0].error).toEqual({ code: "outcome_unknown" });
  });
  it.each([true, false])("admits locator find only on a registered locator connection (%s)", async advertised => {
    const f = fixture({ capabilities: advertised ? ["browser-locator-v1"] : [], execute: async () => ({
      kind: "tab.find", pageGeneration: 1, snapshotId: 1, url: "about:blank", nodes: [], truncated: false,
      match: { count: 0, matched: false, elapsedMs: 1, reason: "not_found" },
    }) });
    await f.relay.start();
    f.send(command({ operation: { kind: "tab.find", query: { locator: [{ by: "text", value: "Hello" }] } } }));
    await flush();
    expect(f.execute).toHaveBeenCalledTimes(advertised ? 1 : 0);
    expect(f.results().at(-1)).toMatchObject(advertised ? { status: "succeeded", result: { match: { count: 0 } } }
      : { status: "failed", error: { code: "unsupported_operation" } });
  });
  it.each([false, true])("negotiates bound clicks before dispatch and never replays them (batch %s)", async batch => {
    const capability = "browser-click-dialog-v1";
    const action = { kind: "click", ref: "ref", dialog: { type: "prompt", response: "accept", text: "PRIVATE_PROMPT" } } as const;
    const receipt = { matched: true, handled: true, responseApplied: true, expired: false, actualType: "prompt", dialogId: "d" };
    const cmd = command({ operation: batch ? { kind: "tab.actBatch", actions: [action] } : { kind: "tab.act", action } });
    const execute = async () => batch ? { kind: "tab.actBatch", steps: [{ status: "done", dialog: receipt }] }
      : { kind: "tab.act", pageGeneration: 1, dialog: receipt };
    for (const enabled of [false, true]) {
      const capabilities = ["browser-action-batch-v1", ...(enabled ? [capability] : [])];
      const f = fixture({ capabilities, execute });
      await f.relay.start();
      capabilities.splice(1, 1, ...(enabled ? [] : [capability])); // only the registration counts
      f.send(cmd); await flush(); f.send(cmd); await flush();
      expect(f.execute).toHaveBeenCalledTimes(enabled ? 1 : 0);
      expect(f.results()[0]).toMatchObject(enabled ? { status: "succeeded", result: await execute() }
        : { status: "failed", error: { code: "unsupported_operation" } });
      expect(JSON.stringify([f.results(), f.audits])).not.toContain("PRIVATE_PROMPT");
    }
  });
  it.each([false, true])("gates local content at registration (%s) and deduplicates page delivery", async negotiated => {
    const result = { kind: "tab.snapshot", pageGeneration: 1, snapshotId: 2, url: "about:blank", nodes: [],
      truncated: false, content: { format: "code", offset: 0, text: "sample" } };
    const f = fixture({ capabilities: negotiated ? ["browser-content-read-v1"] : [], execute: async () => result });
    await f.relay.start();
    const cmd = command({ operation: { kind: "tab.snapshot", content: { format: "code" } } });
    f.send(cmd); await flush();
    expect(f.results().at(-1)).toMatchObject(negotiated
      ? { status: "succeeded", result }
      : { status: "failed", error: { code: "unsupported_operation" } });
    f.send(cmd); await flush();
    expect(f.execute).toHaveBeenCalledTimes(negotiated ? 1 : 0);
    expect(f.results().at(-1)).toMatchObject({ metadataOnly: true });
    expect(f.results().at(-1)).not.toHaveProperty("result");
    expect(JSON.stringify(f.audits)).not.toContain("sample");
  });
  it.each([true, false])("holds edit actions behind device negotiation and deduplication (enabled=%s)", async enabled => {
    const capabilities = ["browser-action-batch-v1", ...(enabled ? ["browser-edit-actions-v1"] : [])];
    const f = fixture({ capabilities, execute: async command => command.operation.kind === "tab.actBatch"
      ? { kind: "tab.actBatch", steps: [{ status: "done" }, { status: "done" }] } : { kind: "tab.act", pageGeneration: 3 } });
    await f.relay.start();
    expect(f.requests[0]!.body.capabilities).toEqual(capabilities);
    const edit = { kind: "dblclick", ref: "row" } as const;
    const single = command({ operation: { kind: "tab.act", action: edit } });
    const batch = command({ requestId: "batch", dispatchSeq: 2, operation: { kind: "tab.actBatch",
      actions: [{ kind: "fill", ref: "row", text: "test" }, { kind: "press", key: "Ctrl+A", ref: "row" }] } });
    for (const request of [single, batch]) {
      f.send(request); await flush();
      expect(f.results().at(-1)).toMatchObject(enabled ? { status: "succeeded" } : { status: "failed", error: { code: "unsupported_operation" } });
      f.send(request); await flush();
      expect(f.results().at(-1)).toHaveProperty("metadataOnly", true);
    }
    expect(f.execute).toHaveBeenCalledTimes(enabled ? 2 : 0);
  });
  it.each(["invalid_request", "message_too_large"] as const)("keeps the device and leases online when optional heartbeat observations are refused (%s)", async code => {
    vi.useFakeTimers();
    const f = fixture({ capabilities: ["browser-tab-observation-v1"],
      response: (route, body) => route.endsWith("/heartbeat") && body.tabs ? json({ error: { code } }, 400) : undefined });
    await f.relay.start();
    f.relay.noteOwnerActivity();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(f.requests.filter(request => request.route.endsWith("/heartbeat")).map(request => request.body)).toEqual([
      { ownerActivity: true, tabs: [{ leaseId: "lease", ...sample }] }, { ownerActivity: true },
    ]);
    expect(f.audits).toContainEqual({ event: "rejected", stage: "heartbeat_http", code });
    expect(f.relay.online).toBe(true);
    expect(f.revokeLocal).not.toHaveBeenCalled();
  });
  it("reports an invalid bare heartbeat and tries the next interval without discarding leases", async () => {
    vi.useFakeTimers();
    let rejected = false;
    const f = fixture({ response: route => {
      if (!route.endsWith("/heartbeat") || rejected) return undefined;
      rejected = true;
      return json({ error: { code: "invalid_request" } }, 400);
    } });
    await f.relay.start();
    f.relay.noteOwnerActivity();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(f.requests.filter(request => request.route.endsWith("/heartbeat")).map(request => request.body)).toEqual([
      { ownerActivity: true }, { ownerActivity: true },
    ]);
    expect(f.relay.online).toBe(true);
    expect(f.revokeLocal).not.toHaveBeenCalled();
  });
  it("reports the current active lease's document observation only to a host that supports it", async () => {
    vi.useFakeTimers();
    const legacy = fixture(), upgraded = fixture({ capabilities: ["browser-tab-observation-v1"] });
    await Promise.all([legacy.relay.start(), upgraded.relay.start()]);
    const observed = (f: ReturnType<typeof fixture>) => f.requests.filter(r => r.route.endsWith("/heartbeat")).at(-1)?.body;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(observed(legacy)).toEqual({});
    expect(observed(upgraded)).toEqual({ tabs: [{ leaseId: "lease", ...sample }] });
    upgraded.setLeases([]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(observed(upgraded)).toEqual({ tabs: [] });
  });
  it.each([{ kind: "identities.list" }, { kind: "tabs.claim", reason: "Resume the owner's page" }] as const)(
    "dispatches $kind before the agent holds any tab",
    async operation => {
      const f = fixture({ inventory: [], execute: async () => { throw new BrowserRelayError("permission_denied"); } });
      f.setLeases([]);
      await f.relay.start();
      const cmd = command({ operation, target: { ...command().target, guestId: null }, leaseId: undefined });
      f.send(cmd);
      await flush();
      expect(f.execute).toHaveBeenCalledWith(expect.objectContaining({ operation }), expect.anything());
      expect(f.results().at(-1)).toMatchObject({ status: "failed", error: { code: "permission_denied" } });
    },
  );
  it("registration repeats only the capabilities main supports; negotiated needs both a connection and the repeat (r308)", async () => {
    const plain = fixture(); expect(plain.relay.negotiated("browser-identities-v1")).toBe(false);
    await plain.relay.start();
    expect(plain.requests.find(r => r.route.endsWith("/register"))!.body).not.toHaveProperty("capabilities");
    expect(plain.relay.negotiated("browser-identities-v1")).toBe(false);
    const f = fixture({ capabilities: ["browser-identities-v1", "browser-identities-v1"] });
    await f.relay.start();
    expect(f.requests.find(r => r.route.endsWith("/register"))!.body.capabilities).toEqual(["browser-identities-v1"]);
    expect(f.relay.negotiated("browser-identities-v1")).toBe(true);
    expect(f.relay.negotiated("browser-other")).toBe(false);
  });
  it("audits the execution stage and original deadline without adding wire fields", async () => {
    const f = fixture({ execute: async (_c, ctx) => { f.setMono(25); ctx.stage?.("grant_http"); throw new BrowserRelayError("deadline_exceeded"); } });
    await f.relay.start(); f.send(command()); await flush();
    expect(f.audits).toContainEqual(expect.objectContaining({ event: "stage", stage: "grant_http", elapsedMs: 25 }));
    expect(f.audits).toContainEqual(expect.objectContaining({ state: "outcome_unknown", abortCause: "deadline_exceeded" }));
    expect(f.results().at(-1)).toEqual({ dispatchSeq: 1, target: command().target, operationKind: "tab.act", status: "outcome_unknown", error: { code: "outcome_unknown" } });
  });
  it("names the inflight busy branch with counts", async () => {
    const f = fixture({ execute: async () => new Promise(() => {}) }); await f.relay.start();
    for (let i = 1; i <= 17; i++) { f.send(command({ requestId: `r${i}`, dispatchSeq: i })); await flush(); }
    expect(f.audits).toContainEqual(expect.objectContaining({ requestId: "r17", code: "busy", cause: "relay_inflight_limit", inflight: 16 }));
    expect(f.execute).toHaveBeenCalledTimes(16);
  });
  it("keeps covered targets out of older hosts' invalid-argument messages", () => {
    const error = Object.assign(new ProtocolError("not_actionable", "private page message"), { reason: "covered" });
    expect(relayErrorDetail(error)).toStrictEqual({ stage: "check_target", rule: "actionable_element", reason: "covered" });
  });
  it.each([
    ["invalid_request", "unsupported_key", "invalid_request", "validate_action", "key", "supported_key", "unsupported_key"],
    ["invalid_request", "invalid_numeric_value", "invalid_request", "validate_action", "text", "finite_number", "invalid_numeric_value"],
    ["not_actionable", "invalid_temporal_value", "invalid_request", "validate_action", "text", "valid_temporal_value", "invalid_temporal_value"],
    ["not_actionable", "multiline_required", "invalid_request", "check_target", undefined, "actionable_element", "multiline_required"],
    ["unsupported_frame", undefined, "unsupported_operation", "resolve_target", undefined, "main_frame_only", "unsupported_frame"],
    ["not_actionable", "covered", "invalid_request", "check_target", undefined, "actionable_element", "covered"],
    ["not_actionable", "outside_viewport", "invalid_request", "check_target", undefined, "actionable_element", "outside_viewport"],
    ["not_actionable", "disabled_or_hidden", "invalid_request", "check_target", undefined, "actionable_element", "disabled_or_hidden"],
    ["not_actionable", "private_page_word", "invalid_request", "check_target", undefined, "actionable_element", "not_actionable"],
    ["stale_ref", undefined, "stale_ref", "resolve_target", undefined, "fresh_ref", "stale_ref"],
  ] as const)("reports %s (%s) without changing older hosts' codes", async (source, attached, code, stage, field, rule, reason) => {
    for (const errorDetail of [true, false]) {
      const f = fixture({ errorDetail, execute: async () => {
        throw Object.assign(new ProtocolError(source, "private page message"), { reason: attached });
      } });
      await f.relay.start(); f.send(command()); await flush();
      expect(f.results().at(-1).error).toStrictEqual(errorDetail ? { code, detail: { stage, ...(field && { field }), rule, reason } } : { code });
    }
  });
  it("sends a failure's detail (stage, page, net error, busy reason) only to a host that reads it", async () => {
    for (const errorDetail of [true, false]) {
      const detail = { url: "http://127.0.0.1:9/trade/detail?id=5", netError: { code: -102, name: "ERR_CONNECTION_REFUSED" } };
      const f = fixture({ errorDetail, execute: async (_command, context) => { context.stage?.("navigation"); throw new BrowserRelayError("navigation_failed", undefined, undefined, detail); } });
      await f.relay.start(); f.send(command({ operation: { kind: "tab.navigate", url: "http://127.0.0.1:9/trade/detail?id=5" } })); await flush();
      expect(f.results().at(-1).error).toEqual(errorDetail ? { code: "navigation_failed", detail: { ...detail, stage: "navigation" } } : { code: "navigation_failed" });
      const busy = fixture({ errorDetail, execute: async () => { throw new BrowserRelayError("busy", undefined, "ledger_capacity"); } });
      await busy.relay.start(); busy.send(command()); await flush();
      expect(busy.results().at(-1).error).toEqual(errorDetail ? { code: "busy", detail: { reason: "ledger_capacity" } } : { code: "busy" });
    }
  });
  it.each(["ledger_capacity", "guest_already_mounted"] as const)("preserves exact busy cause %s without changing the wire code", async cause => {
    const f = fixture({ execute: async () => { throw new BrowserRelayError("busy", undefined, cause); } });
    await f.relay.start(); f.send(command()); await flush();
    expect(f.audits).toContainEqual(expect.objectContaining({ code: "busy", cause }));
    expect(f.results().at(-1)).toMatchObject({ status: "failed", error: { code: "busy" } });
  });
  it("accepts only the strict wait URL shape for cutex:service and retains its original encoding", () => {
    const input=command({operation:{kind:"tab.act",action:{kind:"wait",condition:{kind:"url",url:"cutex:service/docs/a%252Fb%3Fq%3Da%2526b"}}}});
    expect(parseRelayMessage(input,binding)).toEqual(input);
    for(const condition of [{kind:"url",url:"cutex:service/docs/%GG"},{kind:"url",url:"cutex:service/docs/a",partition:"owner"},{kind:"url",url:"file:///private"}])
      expect(()=>parseRelayMessage({...input,operation:{kind:"tab.act",action:{kind:"wait",condition}}},binding)).toThrow();
  });
  it.each(["tabs.open", "tab.navigate"] as const)("keeps main-only %s service aliases exact without allowing arbitrary schemes or extra fields", kind => {
    const operation = { kind, url: "cutex:service/docs/encoded%252Fpart%3Fq%3Da%2526b" };
    const input = command({ operation, ...(kind === "tabs.open" ? { target: { ...command().target, guestId: null }, leaseId: undefined } : {}) });
    expect(parseRelayMessage(input, binding)).toEqual(input);
    for (const url of ["cutex:service/docs/__cutex/auth", "cutex:service/docs/%23fragment", "cutex:service/docs/%0a", "cutex:service/../x", "file:///tmp/a", "cutex:service/docs/%GG"])
      expect(() => parseRelayMessage({ ...input, operation: { kind, url } }, binding)).toThrow();
    expect(() => parseRelayMessage({ ...input, operation: { ...operation, partition: "owner" } }, binding)).toThrow();
  });
  it("accepts frozen registration and rejects extra fields/key encoding/binding mismatch", () => { expect(parseRelayRegistration(registration(), binding)).toEqual(registration()); for (const delta of [{ connectionKey: "x" }, { deviceId: "other" }, { connectionGeneration: 1 }, { heartbeatMs: 0 }, { offlineMs: 1 }, { extra: true }]) expect(() => parseRelayRegistration({ ...registration(), ...delta }, binding)).toThrow(); });
  it("strict command target, operation, purpose and field whitelist", () => { expect(parseRelayMessage(command(), binding)).toEqual(command()); for (const delta of [{ connectionKey: key }, { providerId: "computer" }, { deviceId: "other" }, { connectionGeneration: "old" }, { remainingMs: 30001 }, { dispatchSeq: 1.5 }, { target: { hostId: "wrong", deviceId: "device", guestId: "guest" } }, { leaseId: undefined }, { title: "bad\n" }, { purpose: "owner-turn-shot" }, { operation: { kind: "tab.evaluate", code: "anything" } }]) expect(() => parseRelayMessage({ ...command(), ...delta }, binding)).toThrow(); });
  it("only open allows a null guest; owner turn shot only screenshot", () => { expect(() => parseRelayMessage(command({ operation: { kind: "tabs.open", url: "http://localhost/" }, target: { ...command().target, guestId: null }, leaseId: undefined }), binding)).not.toThrow(); expect(() => parseRelayMessage(command({ target: { ...command().target, guestId: null } }), binding)).toThrow(); expect(() => parseRelayMessage(command({ purpose: "owner-turn-shot", operation: { kind: "tab.screenshot" } }), binding)).not.toThrow(); });
  it("rejects oversized payload before schema parsing", () => { expect(() => parseRelayMessage({ ...command(), title: "x".repeat(RELAY_MAX_BYTES) }, binding)).toThrowError("message_too_large"); });
  it.each(["scope_unsupported", "scope_invalid"])("preserves typed shell refusal %s without exposing raw messages", code => { expect(relayError({ code, message: "PRIVATE_CREDENTIAL" })).toBe(code); expect(relayError(Error("PRIVATE_CREDENTIAL"))).toBe("browser_unavailable"); });
});
describe("injected per-host relay", () => {
  it("a cancelled pre-execution command copy fails deterministically without invoking or retrying the provider", async () => {
    const f = fixture(); await f.relay.start();
    const copy = vi.spyOn(globalThis, "structuredClone").mockImplementationOnce(() => { throw { code: "cancelled" }; });
    try {
      f.send(command()); await flush(); expect(f.execute).not.toHaveBeenCalled();
      expect(f.results().at(-1)).toMatchObject({ status: "failed", error: { code: "cancelled" } });
      f.send(command()); await flush(); expect(f.execute).not.toHaveBeenCalled();
      expect(f.results().at(-1)).toMatchObject({ status: "failed", metadataOnly: true, error: { code: "cancelled" } });
    } finally { copy.mockRestore(); }
  });
  it("reports native owner activity once on heartbeat, without renderer or client timestamps", async () => {
    vi.useFakeTimers(); const f = fixture(); await f.relay.start();
    f.relay.noteOwnerActivity(); f.relay.noteOwnerActivity(); await vi.advanceTimersByTimeAsync(10_000);
    expect(f.requests.filter(r=>r.route.endsWith('/heartbeat')).at(-1)?.body).toEqual({ownerActivity:true});
    await vi.advanceTimersByTimeAsync(10_000);
    expect(f.requests.filter(r=>r.route.endsWith('/heartbeat')).at(-1)?.body).toEqual({});
  });
  it.each(["external_pages_unavailable", "service_proxy_required", "navigation_failed", "service_unavailable", "service_auth_failed", "browser_identity_unavailable"])("keeps deterministic write refusal %s failed, never unknown", async code => {
    const f=fixture({execute:async()=>{throw Object.assign(new Error(code),{code});}}); await f.relay.start(); f.send(command()); await flush();
    expect(f.results().at(-1)).toMatchObject({status:"failed",error:{code}}); expect(f.execute).toHaveBeenCalledOnce();
  });
  it("registers once, starts one exact SSE route and keeps key only in headers/main memory", async () => { const f = fixture(); await Promise.all([f.relay.start(), f.relay.start()]); expect(f.relay.online).toBe(true); expect(f.requests.filter(x => x.route.endsWith("/register"))).toHaveLength(1); expect(f.requests.filter(x => x.route.endsWith("/stream"))).toHaveLength(1); const stream = f.requests.find(x => x.route.endsWith("/stream"))!; expect(stream.headers.get("X-Cutex-Browser-Key")).toBe(key); expect(stream.headers.get("X-Cutex-Browser-Generation")).toBe(generation); expect(JSON.stringify([f.relay, f.relay.binding(), f.states, f.audits])).not.toContain(key); expect(JSON.stringify(f.states)).not.toContain("PRIVATE_CREDENTIAL"); expect(f.requests.every(x => !(JSON.stringify(x.body) ?? "").includes(key))).toBe(true); });
  it("duplicate active returns running then duplicate terminal returns metadata only, never reexecutes", async () => { let finish!: (value: unknown) => void; const f = fixture({ execute: () => new Promise(resolve => { finish = resolve; }) }); await f.relay.start(); f.send(command()); await flush(); f.send(command()); await flush(); expect(f.execute).toHaveBeenCalledTimes(1); expect(f.results()).toContainEqual(expect.objectContaining({ status: "running" })); finish({ kind: "tab.act", pageGeneration: 1 }); await flush(); f.send(command()); await flush(); expect(f.execute).toHaveBeenCalledTimes(1); expect(f.results().at(-1)).toEqual({ dispatchSeq: 1, target: command().target, operationKind: "tab.act", status: "succeeded", metadataOnly: true }); });
  it("250ms rejection invokes no provider", async () => { const f = fixture(); await f.relay.start(); f.send(command({ remainingMs: 250 })); await flush(); expect(f.execute).not.toHaveBeenCalled(); expect(f.results().at(-1)).toMatchObject({ status: "failed", error: { code: "deadline_exceeded" } }); });
  it.each([-3600000, 3600000])("provider deadline adapts wall jump %i but preserves monotonic remainder", async wallOffset => { let observed!: RelayExecutionContext; const f = fixture({ execute: async (_c, ctx) => { observed = ctx; return new Promise(() => {}); } }); await f.relay.start(); f.send(command()); await flush(); expect(observed.deadline).toBe(101000); f.setMono(400); f.setWall(100000 + wallOffset); expect(observed.remainingMs()).toBe(600); expect(observed.deadline).toBe(100600 + wallOffset); });
  it.each(["tab.act", "tab.snapshot"] as const)("cancel dispatched %s is unknown for write / failed for read; late value cannot overwrite", async kind => { let finish!: (v: any) => void; const f = fixture({ execute: () => new Promise(resolve => { finish = resolve; }) }); await f.relay.start(); f.send(command({ operation: kind === "tab.act" ? command().operation : { kind: "tab.snapshot" } })); await flush(); f.send({ version: 1, providerId: "browser", deviceId: "device", connectionGeneration: generation, kind: "cancel", requestId: "request", dispatchSeq: 1, reason: "user_stop" }); await flush(); expect(f.results().at(-1)).toMatchObject({ status: kind === "tab.act" ? "outcome_unknown" : "failed" }); expect(f.execute.mock.calls[0]![1].signal.aborted).toBe(true); finish(kind === "tab.act" ? { kind, pageGeneration: 1 } : { kind, pageGeneration: 1, snapshotId: 1, url: "http://localhost/", nodes: [], truncated: false }); await flush(); expect(f.audits).toContainEqual({ event: "lateResult", requestId: "request" }); expect(f.results()).not.toContainEqual(expect.objectContaining({ status: "succeeded" })); });
  it("wrong cancel seq cannot cancel another dispatch", async () => { const f = fixture({ execute: () => new Promise(() => {}) }); await f.relay.start(); f.send(command()); await flush(); f.send({ version: 1, providerId: "browser", deviceId: "device", connectionGeneration: generation, kind: "cancel", requestId: "request", dispatchSeq: 2, reason: "user_stop" }); await flush(); expect(f.execute.mock.calls[0]![1].signal.aborted).toBe(false); });
  it("disconnect synchronously aborts/revokes, then reconnect registers a fresh generation before stream", async () => { const f = fixture({ execute: () => new Promise(() => {}) }); await f.relay.start(); f.send(command()); await flush(); const before = f.relay.binding(); f.relay.stop(); expect(f.execute.mock.calls[0]![1].signal.aborted).toBe(true); expect(f.revokeLocal).toHaveBeenCalledWith("lease", "stale_connection"); expect(f.relay.online).toBe(false); await f.relay.start(); expect(f.relay.binding()!.connectionGeneration).not.toBe(before!.connectionGeneration); expect(f.requests.filter(x => x.route.endsWith("/register"))).toHaveLength(2); expect(f.audits).toContainEqual(expect.objectContaining({ state: "outcome_unknown" })); });
  it("first inventory revokes missing local and unrecognized remote without restoring either", async () => { const remote = { ...lease(), leaseId: "foreign", target: { ...lease().target, guestId: "foreign" } }; const f = fixture({ inventory: [remote] }); await f.relay.start(); expect(f.revokeLocal).toHaveBeenCalledWith("lease", "lease_revoked"); expect(f.requests).toContainEqual(expect.objectContaining({ route: "/v2/browser/leases/foreign/revoke", body: { deviceId: "device" } })); expect(f.execute).not.toHaveBeenCalled(); });
  it("requires inventory first and rejects non-SSE response content type", async () => { const a = fixture({ first: command() }); await expect(a.relay.start()).rejects.toThrow(); const b = fixture({ streamType: "application/json" }); await expect(b.relay.start()).rejects.toThrow(); });
  it("old generation, extra key field and event cursor never execute", async () => { for (const raw of [`event: browser_relay\ndata: ${JSON.stringify({ ...command(), connectionGeneration: "old" })}\n\n`, `event: browser_relay\ndata: ${JSON.stringify({ ...command(), connectionKey: key })}\n\n`, `id: old-cursor\nevent: browser_relay\ndata: ${JSON.stringify(command())}\n\n`]) { const f = fixture(); await f.relay.start(); f.raw(raw); await flush(); expect(f.execute).not.toHaveBeenCalled(); expect(f.relay.online).toBe(false); f.relay.stop(); } });
  it("session/lease target mismatch is rejected before provider", async () => { const f = fixture(); await f.relay.start(); f.send(command({ cutexSessionId: "other" })); await flush(); expect(f.execute).not.toHaveBeenCalled(); expect(f.results().at(-1)).toMatchObject({ status: "failed", error: { code: "lease_revoked" } }); });
  it("result kind mismatch after write is unknown and raw exception never escapes", async () => { const f = fixture({ execute: async () => ({ kind: "tab.release" }) }); await f.relay.start(); f.send(command()); await flush(); expect(f.results().at(-1)).toMatchObject({ status: "outcome_unknown", error: { code: "outcome_unknown" } }); expect(JSON.stringify(f.audits)).not.toContain("PRIVATE_TITLE"); });
  it("a popup grant carries its opener lease's origin: an agent-opened tab's popup is agent-origin", async () => {
    const origins: Record<string, string> = { opener: "agent", popup: "agent", ownerPopup: "owner" };
    let next = "opener";
    const f = fixture({ response: route => route.endsWith("/grant") ? json({ ...lease(), target: { ...lease().target, guestId: next === "opener" ? "list" : "detail" }, state: "pending", leaseId: next, origin: origins[next] }) : undefined });
    await f.relay.start();
    await f.relay.grantLease({ ...grant(), guestId: "list", source: { kind: "agent-open", requestId: "open" } });
    next = "popup";
    await expect(f.relay.grantLease({ ...grant(), guestId: "detail", source: { kind: "popup", openerLeaseId: "opener" } })).resolves.toMatchObject({ leaseId: "popup", origin: "agent" });
    next = "ownerPopup";
    await expect(f.relay.grantLease({ ...grant(), guestId: "detail", source: { kind: "popup", openerLeaseId: "opener" } })).rejects.toMatchObject({ code: "stale_connection" });
    await expect(f.relay.grantLease({ ...grant(), guestId: "detail", source: { kind: "popup", openerLeaseId: "unknown" } })).rejects.toMatchObject({ code: "stale_connection" });
  });
  it("grant and activation return exact pending/active lease; revoke closes locally first", async () => { const f = fixture(); await f.relay.start(); expect(await f.relay.grantLease({ deviceId: "device", guestId: "guest", cutexSessionId: "session", title: "Dummy", url: "http://localhost/", source: { kind: "owner" } })).toMatchObject({ leaseId: "pending", state: "pending" }); expect(await f.relay.activateLease("pending")).toMatchObject({ state: "active" }); await f.relay.revokeLease("lease"); expect(f.revokeLocal).toHaveBeenCalledWith("lease", "lease_revoked"); for (const request of f.requests.filter(x => x.route.includes("/leases/"))) expect(request.headers.get("X-Cutex-Browser-Key")).toBe(key); });
  it("pending lease refuses commands until activate is in flight, then accepts a command preceding its HTTP reply", async () => {
    const ack = deferred<Response>(), f = fixture({ response: route => route.endsWith("/activate") ? ack.promise : undefined }); await f.relay.start(); await f.relay.grantLease(grant()); f.setLeases([lease(), activePending()]);
    f.send(command({ leaseId: "pending" })); await flush(); expect(f.execute).not.toHaveBeenCalled(); expect(f.results().at(-1)).toMatchObject({ error: { code: "lease_revoked" } });
    const activation = f.relay.activateLease("pending"); f.send(command({ requestId: "during-activate", dispatchSeq: 2, leaseId: "pending" })); await flush(); expect(f.execute).toHaveBeenCalledTimes(1);
    ack.resolve(json(activePending())); await expect(activation).resolves.toMatchObject({ state: "active" });
  });
  it("activate-in-flight still requires independently prepared local active admission", async () => {
    const ack = deferred<Response>(), f = fixture({ response: route => route.endsWith("/activate") ? ack.promise : undefined }); await f.relay.start(); await f.relay.grantLease(grant());
    const activation = f.relay.activateLease("pending"); f.send(command({ leaseId: "pending" })); await flush(); expect(f.execute).not.toHaveBeenCalled(); ack.resolve(json(activePending())); await activation;
  });
  it("activation failure synchronously closes admission and dispatched writes become unknown", async () => {
    const ack = deferred<Response>(), result = deferred<any>(), f = fixture({ response: route => route.endsWith("/activate") ? ack.promise : undefined, execute: () => result.promise }); await f.relay.start(); await f.relay.grantLease(grant()); f.setLeases([activePending()]);
    const activation = f.relay.activateLease("pending"), rejected = expect(activation).rejects.toThrow("browser_unavailable"); f.send(command({ leaseId: "pending" })); await flush(); expect(f.execute).toHaveBeenCalledTimes(1); ack.reject(Error("PRIVATE_CREDENTIAL")); await rejected; await flush();
    expect(f.execute.mock.calls[0]![1].signal.aborted).toBe(true); expect(f.results().at(-1)).toMatchObject({ status: "outcome_unknown" }); expect(f.revokeLocal).toHaveBeenCalledWith("pending", "lease_revoked");
    f.setLeases([activePending()]); f.send(command({ requestId: "after-failure", dispatchSeq: 2, leaseId: "pending" })); await flush(); expect(f.execute).toHaveBeenCalledTimes(1); expect(f.results().at(-1)).toMatchObject({ error: { code: "lease_revoked" } }); result.resolve({ kind: "tab.act", pageGeneration: 1 }); await flush(); expect(f.results()).not.toContainEqual(expect.objectContaining({ status: "succeeded" }));
  });
  it("revocation wins over a late activation acknowledgement and cannot resurrect a lease", async () => {
    const ack = deferred<Response>(), f = fixture({ response: route => route.endsWith("/activate") ? ack.promise : undefined }); await f.relay.start(); await f.relay.grantLease(grant()); f.setLeases([activePending()]);
    const activation = f.relay.activateLease("pending"), rejected = expect(activation).rejects.toThrow("lease_revoked"); await f.relay.revokeLease("pending"); ack.resolve(json(activePending())); await rejected; f.setLeases([activePending()]); f.send(command({ leaseId: "pending" })); await flush(); expect(f.execute).not.toHaveBeenCalled();
  });
  it("a late activation response from a stopped generation cannot revoke the new generation's same-named lease", async () => {
    const ack = deferred<Response>(), f = fixture({ response: route => route.endsWith("/activate") ? ack.promise : undefined }); await f.relay.start(); await f.relay.grantLease(grant()); f.setLeases([activePending()]);
    const activation = f.relay.activateLease("pending"), rejected = expect(activation).rejects.toThrow("stale_connection"); f.relay.stop(); await rejected; f.setLeases([activePending()]); await f.relay.start(); f.revokeLocal.mockClear(); ack.resolve(json(activePending())); await flush(); expect(f.revokeLocal).not.toHaveBeenCalled();
    f.send(command({ leaseId: "pending", connectionGeneration: f.relay.binding()!.connectionGeneration })); await flush(); expect(f.execute).toHaveBeenCalledTimes(1);
  });
  it("a local-only lease cannot bypass daemon inventory membership", async () => { const f = fixture({ inventory: [] }); await f.relay.start(); f.setLeases([lease()]); f.send(command()); await flush(); expect(f.execute).not.toHaveBeenCalled(); });
  it("duplicate arriving after monotonic expiry aborts the active execution without extending its deadline", async () => { const f = fixture({ execute: () => new Promise(() => {}) }); await f.relay.start(); f.send(command()); await flush(); f.setMono(1001); f.send(command({ remainingMs: 30000 })); await flush(); expect(f.execute).toHaveBeenCalledTimes(1); expect(f.execute.mock.calls[0]![1].signal.aborted).toBe(true); expect(f.results().at(-1)).toMatchObject({ status: "outcome_unknown", metadataOnly: true }); });
  it.each(["tab.act", "tab.snapshot"] as const)("late %s completion before timer callback still publishes the fixed deadline terminal state", async kind => { const result = deferred<any>(), f = fixture({ execute: () => result.promise }); await f.relay.start(); f.send(command({ operation: kind === "tab.act" ? command().operation : { kind: "tab.snapshot" } })); await flush(); f.setMono(1001); result.resolve(kind === "tab.act" ? { kind, pageGeneration: 1 } : { kind, pageGeneration: 1, snapshotId: 1, url: "http://localhost/", nodes: [], truncated: false }); await flush(); expect(f.results().at(-1)).toMatchObject({ status: kind === "tab.act" ? "outcome_unknown" : "failed" }); expect(f.execute.mock.calls[0]![1].signal.aborted).toBe(true); });
  it("known request conflicts fail closed without sending a replacement failure for the original write", async () => { const f = fixture({ execute: () => new Promise(() => {}) }); await f.relay.start(); f.send(command()); await flush(); f.send(command({ title: "changed" })); await flush(); expect(f.relay.online).toBe(false); expect(f.execute).toHaveBeenCalledTimes(1); expect(f.results()).toHaveLength(0); expect(f.execute.mock.calls[0]![1].signal.aborted).toBe(true); });
  it("a lost result acknowledgement closes the connection, never replays the action", async () => { const f = fixture({ response: route => route.endsWith("/result") ? Promise.reject(Error("PRIVATE_CREDENTIAL")) : undefined }); await f.relay.start(); f.send(command()); await flush(); expect(f.execute).toHaveBeenCalledTimes(1); expect(f.relay.online).toBe(false); expect(JSON.stringify([f.states, f.audits])).not.toContain("PRIVATE_CREDENTIAL"); });
  it("bounds unresolved execution promises across cancellation, not just the active job map", async () => { const f = fixture({ execute: () => new Promise(() => {}) }); await f.relay.start(); for (let n = 1; n <= 16; n++) { f.send(command({ requestId: `request-${n}`, dispatchSeq: n })); await flush(); f.send({ version: 1, providerId: "browser", deviceId: "device", connectionGeneration: generation, kind: "cancel", requestId: `request-${n}`, dispatchSeq: n, reason: "cancel" }); await flush(); } f.send(command({ requestId: "request-17", dispatchSeq: 17 })); await flush(); expect(f.execute).toHaveBeenCalledTimes(16); expect(f.results().at(-1)).toMatchObject({ status: "failed", error: { code: "busy" } }); });
  it("execution callback mutation cannot redirect the result route or target", async () => { const f = fixture({ execute: async c => { c.requestId = "changed"; c.target.guestId = "changed"; return { kind: "tab.act", pageGeneration: 1 }; } }); await f.relay.start(); f.send(command()); await flush(); expect(f.requests.find(r => r.route.endsWith("/result"))!.route).toContain("/commands/request/result"); expect(f.results().at(-1).target.guestId).toBe("guest"); });
  it("dispose is terminal and repeated-generation registration never resets a ledger", async () => { const f = fixture(); await f.relay.start(); f.relay.dispose(); await expect(f.relay.start()).rejects.toThrow("browser_unavailable"); const g = fixture({ response: (route, _body, n) => route.endsWith("/register") && n > 0 ? json(registration()) : undefined }); await g.relay.start(); g.relay.stop(); await expect(g.relay.start()).rejects.toThrow("invalid_result"); expect(g.requests.filter(r => r.route.endsWith("/stream"))).toHaveLength(1); });
  it("cancels an unread HTTP response body on stop even when injected fetch ignores its AbortSignal", async () => { const cancel = vi.fn(), f = fixture({ response: route => route.endsWith("/register") ? new Response(new ReadableStream({ cancel }), { headers: { "Content-Type": "application/json" } }) : undefined }); const start = f.relay.start(), rejected = expect(start).rejects.toThrow("stale_connection"); await flush(); f.relay.stop(); await rejected; await flush(); expect(cancel).toHaveBeenCalledTimes(1); });
  it("cancels a stream response arriving after stop without opening its reader", async () => { const ack = deferred<Response>(), cancel = vi.fn(), f = fixture({ response: route => route.endsWith("/commands/stream") ? ack.promise : undefined }); const start = f.relay.start(), rejected = expect(start).rejects.toThrow("stale_connection"); await flush(); f.relay.stop(); await rejected; ack.resolve(new Response(new ReadableStream({ cancel }), { headers: { "Content-Type": "text/event-stream" } })); await flush(); expect(cancel).toHaveBeenCalledTimes(1); });
  it.each(["text/plain", "application/json"])("bounds and cancels invalid HTTP response %s before keeping its body", async type => { const cancel = vi.fn(), f = fixture({ response: route => route.endsWith("/register") ? new Response(new ReadableStream({ cancel }), { headers: { "Content-Type": type, "Content-Length": "65537" } }) : undefined }); await expect(f.relay.start()).rejects.toThrow(type === "text/plain" ? "invalid_result" : "message_too_large"); expect(cancel).toHaveBeenCalledTimes(1); });
  it("HTTP timeout cancels a stalled body without an unhandled rejection", async () => { vi.useFakeTimers(); const cancel = vi.fn(), f = fixture({ requestTimeoutMs: 100, response: route => route.endsWith("/register") ? new Response(new ReadableStream({ cancel }), { headers: { "Content-Type": "application/json" } }) : undefined }); const start = f.relay.start(), rejected = expect(start).rejects.toThrow(); await flush(); await vi.advanceTimersByTimeAsync(100); await rejected; expect(cancel).toHaveBeenCalledTimes(1); });
  it("monotonic offline timeout ignores a healthy heartbeat HTTP reply when the event stream stopped", async () => { vi.useFakeTimers(); const f = fixture(); await f.relay.start(); f.setWall(-3500000); f.setMono(30001); await vi.advanceTimersByTimeAsync(10000); expect(f.relay.online).toBe(false); expect(f.revokeLocal).toHaveBeenCalledWith("lease", "browser_unavailable"); });
  it("oversized SSE comments fail closed before any command can be dispatched", async () => { const f = fixture(); await f.relay.start(); f.raw(`:${"x".repeat(4097)}\n\n`); await flush(); expect(f.relay.online).toBe(false); expect(f.execute).not.toHaveBeenCalled(); });
  it.each(["scope_unsupported", "scope_invalid"])("provider %s refusal remains typed without retry", async code => { const f = fixture({ execute: async () => { throw { code, message: "PRIVATE_CREDENTIAL" }; } }); await f.relay.start(); f.send(command({ operation: { kind: "tabs.open", url: "http://localhost/" }, target: { ...command().target, guestId: null }, leaseId: undefined })); await flush(); expect(f.results().at(-1)).toMatchObject({ status: "failed", error: { code } }); expect(f.execute).toHaveBeenCalledTimes(1); expect(JSON.stringify(f.results())).not.toContain("PRIVATE_CREDENTIAL"); });
  it.each(["tab.act", "tab.snapshot"] as const)("oversized provider %s body yields only a bounded error", async kind => { const f = fixture({ execute: async () => ({ kind, data: "PRIVATE_VALUE".repeat(RELAY_MAX_BYTES / 10) }) }); await f.relay.start(); f.send(command({ operation: kind === "tab.act" ? command().operation : { kind: "tab.snapshot" } })); await flush(); expect(f.results().at(-1)).toMatchObject({ status: kind === "tab.act" ? "outcome_unknown" : "failed", error: { code: kind === "tab.act" ? "outcome_unknown" : "message_too_large" } }); expect(JSON.stringify(f.results()).length).toBeLessThan(1000); expect(JSON.stringify(f.audits)).not.toContain("PRIVATE_VALUE"); });
  it("SSE lease revocation aborts just that lease and cannot be reversed by local inventory alone", async () => { const f = fixture({ execute: () => new Promise(() => {}) }); await f.relay.start(); f.send(command()); await flush(); f.send({ version: 1, providerId: "browser", deviceId: "device", connectionGeneration: generation, kind: "lease-revoked", leaseId: "lease", reason: "owner" }); await flush(); expect(f.execute.mock.calls[0]![1].signal.aborted).toBe(true); expect(f.results().at(-1)).toMatchObject({ status: "outcome_unknown" }); f.setLeases([lease()]); f.send(command({ requestId: "new", dispatchSeq: 2 })); await flush(); expect(f.execute).toHaveBeenCalledTimes(1); });
});

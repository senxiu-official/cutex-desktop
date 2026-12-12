import { endsBrowserActionBatch, isBrowserUrl, MAX_ACTION_BATCH, MAX_BATCH_FILL_BYTES, ProtocolError, type BrowserAction, type BrowserBatchStep, type BrowserOperationResult, type BrowserTabOperation, type BrowserTabSummary } from "@cutex-desktop/browser-protocol";
import type { OperationOptions } from "@cutex-desktop/browser-cdp";
import { waitOperation, type InAppProvider } from "./provider";
import { modelScreenshot, modelSnapshot, type BrowserImageDecoder } from "./modelOutput";
import { parseBrowserServiceUrl } from "./services";
import type { AgentPopupOutcome } from "./agentPopups";
import { relayError } from "./relayTypes";

export interface BrowserModelAdapterOptions {
  provider: Pick<InAppProvider, "hasGrant" | "controlView" | "snapshot" | "find" | "action" | "navigate" | "screenshot" | "release">;
  /** Return admitted current-identity targets with sanitized, policy-allowed public URLs only. */
  tabs(): BrowserTabSummary[];
  decodeImage: BrowserImageDecoder;
  /** True when the host reads the optional tab.act `scroll` outcome (browser-scroll-outcome);
   * an older host rejects the unknown field, so it must not be sent there. */
  scrollOutcome?: () => boolean;
  /** browser-page-links-v1 hosts: link / image urls (through `linkUrl`, "" = drop) and the
   * click's `newTab`. Older hosts reject both fields, so they never see them. */
  pageLinks?: () => boolean;
  linkUrl?: (raw: string) => string;
  /** Resolves true when main admitted a popup of this tab as the agent's own since `since`. */
  openedTab?: (since: number) => Promise<AgentPopupOutcome | undefined>;
  /** r308 send confirmation: runs before every agent tab.act (after the ref check). Throws to refuse it
   * (approval_required / approval_denied); resolves to let it run. */
  beforeAct?: (guestId: string, action: BrowserAction, control: OperationOptions) => Promise<void>;
  mainNavigationStarts?: (guestId: string) => number;
  batchReadback?: () => boolean;
}
class BatchNavigationStarted extends Error {}
const MIN_BATCH_SNAPSHOT_TIME_MS = 1500;
const BATCH_RECEIPT_RESERVE_MS = 500;
/** Decode the sanitized CutexRef key once; never expose an auth/tunnel URL or invent a port. */
export function publicBrowserServiceUrl(displayUrl: string, connectionPort: number | undefined): string {
  if (!displayUrl.startsWith("cutex:service/")) return displayUrl;
  const service = parseBrowserServiceUrl(displayUrl);
  if (!service || !Number.isInteger(connectionPort) || connectionPort! < 1 || connectionPort! > 65535)
    throw new ProtocolError("permission_denied", "Service display target is unavailable");
  const url = new URL(`http://${service.slug}.svc.localhost:${connectionPort}${service.path}`);
  let pathname: string;
  try { pathname = decodeURIComponent(url.pathname); }
  catch { throw new ProtocolError("permission_denied", "Service display target is invalid"); }
  // Inspect the URL-normalized endpoint too (dot segments / escaped underscores). This is
  // a deny check only: do not decode the returned path/query a second time.
  if (/^\/__cutex(?:\/|$)/i.test(pathname) || !isBrowserUrl(url.href))
    throw new ProtocolError("permission_denied", "Service display target is invalid");
  return url.href;
}
function publicTab(tab: BrowserTabSummary): BrowserTabSummary {
  if (!isBrowserUrl(tab.url)) throw new ProtocolError("permission_denied", "Browser public URL is unavailable");
  return tab;
}
/** Shared agent open/navigate boundary, after URL normalization but before any allocation/effect. */
export function assertPublicBrowserNavigation(raw: string): void {
  if (!isBrowserUrl(raw)) throw new ProtocolError("permission_denied", "Navigation target is not a public browser URL");
  const target = new URL(raw);
  if (target.hostname.endsWith(".svc.localhost")) {
    let path: string;
    try { path = decodeURIComponent(target.pathname); } catch { throw new ProtocolError("permission_denied", "Service navigation path is invalid"); }
    if (/^\/__cutex(?:\/|$)/i.test(path)) throw new ProtocolError("permission_denied", "Private service endpoints are main-only");
  }
}

/** No discovery token, session identity, grant method, evaluator or arbitrary host RPC. */
export function createBrowserModelAdapter(options: BrowserModelAdapterOptions) {
  const { provider } = options;
  // This is the FINAL model-visible ref set, not the provider's larger AX snapshot. A new
  // attempt clears old authority immediately; identity/TTL remain independently executor-owned.
  const snapshots = new Map<string, { refs: Set<string>; pageGeneration?: number }>();
  const batches = new Set<string>();
  function currentTabs(): BrowserTabSummary[] {
    let tabs: BrowserTabSummary[];
    try { tabs = options.tabs().filter(tab => provider.hasGrant(tab.guestId)); }
    catch (error) { snapshots.clear(); throw error; }
    const admitted = new Map(tabs.map(tab => [tab.guestId, tab]));
    for (const [id, snapshot] of snapshots) {
      const tab = admitted.get(id);
      if (!tab || provider.controlView(id)?.state !== "granted" ||
        snapshot.pageGeneration !== undefined && snapshot.pageGeneration !== tab.pageGeneration) snapshots.delete(id);
    }
    return tabs;
  }
  function owned(guestId: string): BrowserTabSummary {
    const tab = currentTabs().find(tab => tab.guestId === guestId);
    if (!tab) throw new ProtocolError("permission_denied", "No active browser lease for this browser tab");
    return publicTab(tab);
  }
  function requireReturnedRef(guestId: string, ref: string): void {
    if (provider.controlView(guestId)?.state !== "granted") throw new ProtocolError("permission_denied", "Browser control is paused");
    if (!snapshots.get(guestId)?.refs.has(ref)) throw new ProtocolError("stale_ref", "Read or find a model-visible ref before acting");
  }
  async function runAction(guestId: string, action: BrowserAction, control: OperationOptions, checkTarget?: () => void) {
    checkTarget?.();
    if ("ref" in action && action.ref !== undefined) requireReturnedRef(guestId, action.ref);
    if (["back", "forward", "reload"].includes(action.kind) || action.kind === "wait" && !checkTarget) snapshots.delete(guestId);
    await options.beforeAct?.(guestId, action, control);
    if (checkTarget) checkTarget();
    else owned(guestId);
    const since = Date.now();
    const value = await provider.action(guestId, action, checkTarget ? { ...control, checkTarget } : control);
    return { since, value };
  }
  async function runBatch(guestId: string, operation: Extract<BrowserTabOperation, { kind: "tab.actBatch" }>, control: OperationOptions,
    checkAccess?: () => void): Promise<BrowserOperationResult> {
    const { actions } = operation;
    const readback = options.batchReadback?.() === true;
    if (actions.length < 1 || actions.length > MAX_ACTION_BATCH || actions.slice(0, -1).some(endsBrowserActionBatch))
      throw new ProtocolError("invalid_request", "An action batch must contain 1–20 actions; a committing action must be last");
    const fillBytes = actions.reduce((sum, action) => sum + (action.kind === "fill" ? Buffer.byteLength(action.text) : 0), 0);
    if (fillBytes > MAX_BATCH_FILL_BYTES) throw new ProtocolError("message_too_large", "Batch fill text exceeds 256 KiB");
    const { pageGeneration: startingGeneration } = owned(guestId);
    const deadline = control.deadline ?? Date.now() + 10_000;
    control = { ...control, deadline };
    const startingNavigation = options.mainNavigationStarts?.(guestId);
    const navigationStarted = () => options.mainNavigationStarts?.(guestId) !== startingNavigation;
    const checkTarget = () => {
      if (navigationStarted()) throw new BatchNavigationStarted();
      if (control.signal?.aborted) throw new ProtocolError("cancelled", "Action batch was cancelled");
      if (control.deadline !== undefined && Date.now() >= control.deadline)
        throw new ProtocolError("deadline_exceeded", "Action batch deadline expired");
      checkAccess?.();
      if (owned(guestId).pageGeneration !== startingGeneration)
        throw new ProtocolError("stale_ref", "Page changed during the action batch");
    };
    const steps: BrowserBatchStep[] = actions.map(() => ({ status: "not_run" }));
    let navigationStopped = false;
    batches.add(guestId);
    try {
      for (const [index, action] of actions.entries()) {
        if (navigationStarted()) { navigationStopped = true; break; }
        try {
          const now = Date.now();
          const stepControl = action.kind === "wait"
            ? { ...control, deadline: now + Math.min(3000, Math.floor((deadline - now) / 3)) } : control;
          const { value: result } = await runAction(guestId, action, stepControl, checkTarget);
          const value = readback ? result.readback : undefined;
          const fits = typeof value === "string" ? [...value].length <= 512
            : Array.isArray(value) ? value.length <= 100 && value.reduce((size, v) => size + Buffer.byteLength(v), 0) <= 2048
            : value !== undefined;
          steps[index] = { status: "done", ...(fits && value !== undefined && { value }) };
        } catch (error) {
          if (error instanceof BatchNavigationStarted) { navigationStopped = true; break; }
          steps[index] = { status: "failed", code: relayError(error), ...(readback && { kind: action.kind,
            ...("ref" in action && action.ref !== undefined && { ref: action.ref }) }) };
          navigationStopped = index + 1 < actions.length && navigationStarted();
          break;
        }
      }
      let page: { pageGeneration: number; url: string } | undefined;
      try { const { pageGeneration, url } = owned(guestId); page = { pageGeneration, url }; } catch { /* The target has been lost. */ }
      let snapshot;
      if (operation.snapshot && readback && !navigationStarted() && !control.signal?.aborted
        && deadline - Date.now() >= MIN_BATCH_SNAPSHOT_TIME_MS) {
        try {
          checkAccess?.();
          snapshot = await observe(guestId, { kind: "tab.snapshot" }, { ...control, deadline: deadline - BATCH_RECEIPT_RESERVE_MS });
        }
        catch { /* Keep the mutation receipt even when the observation cannot finish. */ }
      }
      return { kind: "tab.actBatch", steps, ...(page && { page }),
        ...(navigationStopped && { stopReason: "navigation_started" as const }), ...(snapshot && { snapshot }) };
    } finally { batches.delete(guestId); }
  }
  async function observe<K extends "tab.snapshot" | "tab.find">(guestId: string,
    operation: { kind: K; query?: Extract<BrowserTabOperation, { kind: "tab.find" }>["query"] }, control: OperationOptions) {
    const state = { refs: new Set<string>(), pageGeneration: undefined as number | undefined };
    snapshots.set(guestId, state);
    try {
      const pending = operation.query ? provider.find(guestId, operation.query, control) : provider.snapshot(guestId, control);
      const value = await waitOperation(pending, control);
      const current = owned(guestId);
      const links = options.pageLinks?.() === true;
      const nodes = value.nodes.map(({ url, ...node }) => {
        const kept = links && url ? options.linkUrl?.(url) ?? "" : "";
        return kept ? { ...node, url: kept } : node;
      });
      const output = modelSnapshot({ kind: operation.kind, ...value, nodes }, current.url);
      if (snapshots.get(guestId) !== state) throw new ProtocolError("stale_ref", "A newer snapshot attempt superseded this result");
      // The executor and the registry have independent page-generation clocks.
      state.refs = new Set(output.nodes.map(node => node.ref)); state.pageGeneration = current.pageGeneration;
      return output;
    } catch (error) { if (snapshots.get(guestId) === state) snapshots.delete(guestId); throw error; }
  }
  return {
    async list(_control: OperationOptions): Promise<BrowserTabSummary[]> {
      return currentTabs().map(publicTab);
    },
    async execute(guestId: string, operation: BrowserTabOperation, control: OperationOptions, checkAccess?: () => void): Promise<BrowserOperationResult> {
      if (batches.has(guestId)) throw new ProtocolError("busy", "An action batch is running for this tab");
      if (operation.kind === "tab.snapshot" || operation.kind === "tab.find" || operation.kind === "tab.release") snapshots.delete(guestId);
      owned(guestId);
      switch (operation.kind) {
        case "tab.snapshot":
          return observe(guestId, operation, control);
        case "tab.find":
          return observe(guestId, operation, control);
        case "tab.actBatch":
          return runBatch(guestId, operation, control, checkAccess);
        case "tab.act": {
          const { since, value } = await runAction(guestId, operation.action, control);
          // A click / key press may open a tab (target=_blank, window.open): say so, so the
          // agent looks for it instead of re-reading an unchanged opener.
          // A page popup main blocked is said too (fixed reason), so the agent does not wait for a tab.
          const popup = options.pageLinks?.() === true && ["click", "press"].includes(operation.action.kind)
            ? await options.openedTab?.(since) : undefined;
          const newTab = popup && "opened" in popup ? true as const : popup ? { blocked: popup.blocked } : undefined;
          return { kind: operation.kind, pageGeneration: value.pageGeneration,
            ...(value.scroll && options.scrollOutcome?.() ? { scroll: value.scroll } : {}), ...(newTab ? { newTab } : {}) };
        }
        case "tab.navigate": {
          snapshots.delete(guestId);
          assertPublicBrowserNavigation(operation.url);
          const value = await provider.navigate(guestId, operation.url, control);
          try { return { kind: operation.kind, pageGeneration: value.pageGeneration, url: owned(guestId).url }; }
          catch { throw new ProtocolError("outcome_unknown", "Navigation completed but its current target is unconfirmed; never replay automatically"); }
        }
        case "tab.screenshot": {
          if (operation.ref !== undefined) requireReturnedRef(guestId, operation.ref);
          const value = await provider.screenshot(guestId, { ...control, ref: operation.ref, format: operation.format, quality: operation.quality });
          owned(guestId);
          return { kind: operation.kind, ...modelScreenshot(value, options.decodeImage) };
        }
        case "tab.release":
          // A paused grant can always be relinquished, but release can never grant/resume.
          provider.release(guestId);
          return { kind: operation.kind };
        default:
          throw new ProtocolError("unsupported_operation", "Browser model adapter does not support this operation");
      }
    },
  };
}

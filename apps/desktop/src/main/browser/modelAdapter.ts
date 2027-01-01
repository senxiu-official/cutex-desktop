import { endsBrowserActionBatch, isBrowserUrl, MAX_ACTION_BATCH, MAX_BATCH_FILL_BYTES, ProtocolError, type BrowserAction, type BrowserBatchStep, type BrowserOperationResult, type BrowserTabOperation, type BrowserTabSummary } from "@cutex-desktop/browser-protocol";
import type { OperationOptions } from "@cutex-desktop/browser-cdp";
import { validateEditAction } from "./editActions";
import { isBrowserEditAction } from "@cutex-desktop/browser-protocol";
import type { BrowserTaskFileOperation, BrowserTaskFileResult } from "@cutex-desktop/browser-protocol";
import { waitOperation, type InAppProvider } from "./provider";
import { modelScreenshot, modelSnapshot, type BrowserImageDecoder } from "./modelOutput";
import { parseBrowserServiceUrl } from "./services";
import type { AgentPopupOutcome } from "./agentPopups";
import { relayError } from "./relayTypes";
import { actionErrorEvidence } from "./relayTypes";
import { validatedEvidence, withoutControlState } from "./actionEvidence";
import { wantsClickDialog } from "./clickDialog";
import { parseBrowserAction, type BrowserClickDialogResult } from "@cutex-desktop/browser-protocol";
import { parseBrowserContentQuery } from "@cutex-desktop/browser-protocol";
import { createContentReader } from "./contentRead";

export interface BrowserModelAdapterOptions {
  provider: Pick<InAppProvider, "hasGrant" | "controlView" | "snapshot" | "find" | "action" | "navigate" | "screenshot" | "release">
    & Partial<Pick<InAppProvider, "readContent">>;
  contentRead?: () => boolean;
  /** Return admitted current-identity targets with sanitized, policy-allowed public URLs only. */
  tabs(): BrowserTabSummary[];
  decodeImage: BrowserImageDecoder;
  /** True when the host reads the optional tab.act `scroll` outcome (browser-scroll-outcome);
   * an older host rejects the unknown field, so it must not be sent there. */
  scrollOutcome?: () => boolean;
  actionNavigation?: () => boolean;
  actionEvidence?: () => boolean;
  /** browser-page-links-v1 hosts: link / image urls (through `linkUrl`, "" = drop) and the
   * click's `newTab`. Older hosts reject both fields, so they never see them. */
  pageLinks?: () => boolean;
  snapshotCoverage?: () => boolean;
  linkUrl?: (raw: string) => string;
  /** Resolves true when main admitted a popup of this tab as the agent's own since `since`. */
  openedTab?: (since: number) => Promise<AgentPopupOutcome | undefined>;
  /** r308 send confirmation: runs before every agent tab.act (after the ref check). Throws to refuse it
   * (approval_required / approval_denied); resolves to let it run. */
  beforeAct?: (guestId: string, action: BrowserAction, control: OperationOptions) => Promise<void | OperationOptions["verifyClick"]>;
  mainNavigationStarts?: (guestId: string) => number;
  batchReadback?: () => boolean;
  locator?: () => boolean;
  clickDialog?: (guestId: string) => boolean;
  editActions?: () => boolean;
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
  type SnapshotRefs = { refs: Set<string>; pageGeneration?: number; locator?: boolean; fileOnly?: string };
  const snapshots = new Map<string, SnapshotRefs>();
  const batches = new Set<string>();
  const readContent = createContentReader();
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
  function requireReturnedRef(guestId: string, ref: string, fileInput = false): void {
    if (provider.controlView(guestId)?.state !== "granted") throw new ProtocolError("permission_denied", "Browser control is paused");
    const snapshot = snapshots.get(guestId);
    if (!snapshot || !(snapshot.refs.has(ref) || fileInput && snapshot.fileOnly === ref))
      throw new ProtocolError("stale_ref", "Read or find a model-visible ref before acting");
    if (snapshot.locator && !options.locator?.()) throw new ProtocolError("unsupported_operation", "Locator queries are not negotiated");
  }
  async function runAction(guestId: string, action: BrowserAction, control: OperationOptions, checkTarget?: () => void) {
    checkTarget?.();
    const locatorRef = snapshots.get(guestId)?.locator;
    if (action.kind === "click" && action.dialog) control.checkDialog?.();
    validateEditAction(action, options.editActions?.() === true);
    if ("ref" in action && action.ref !== undefined) requireReturnedRef(guestId, action.ref);
    const edit = isBrowserEditAction(action);
    const locatorTarget = locatorRef && "ref" in action && action.ref !== undefined ? action.ref : undefined;
    if (edit || locatorTarget) {
      const start = options.mainNavigationStarts?.(guestId);
      const checkInput = () => {
        checkTarget?.();
        if (edit && !options.editActions?.()) throw new ProtocolError("unsupported_operation", "Editing is unavailable on this connection");
        if (options.mainNavigationStarts?.(guestId) !== start) throw new ProtocolError("stale_ref", "Navigation started during input");
        owned(guestId);
        if (locatorTarget) requireReturnedRef(guestId, locatorTarget);
      };
      control = { ...control, ...(edit && { editActions: true }), checkInput };
    }
    if (["back", "forward", "reload"].includes(action.kind) || action.kind === "wait" && !checkTarget) snapshots.delete(guestId);
    const verifyClick = await options.beforeAct?.(guestId, action, control);
    if (action.kind === "click" && action.dialog) control.checkDialog?.();
    if (control.checkInput) control.checkInput();
    else if (checkTarget) checkTarget();
    else owned(guestId);
    const since = Date.now();
    const value = await provider.action(guestId, action, { ...control, ...(checkTarget && { checkTarget }), ...(verifyClick && { verifyClick }) });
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
    // Older hosts can send unsupported keys. Reject the batch before any earlier fill or approval.
    for (const action of actions) validateEditAction(action, options.editActions?.() === true);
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
        let settled: BrowserClickDialogResult | undefined;
        try {
          const now = Date.now();
          const stepControl: OperationOptions = action.kind === "wait"
            ? { ...control, deadline: now + Math.min(3000, Math.floor((deadline - now) / 3)) }
            : action.kind === "click" && action.dialog ? { ...control, onDialogReceipt: receipt => { settled = receipt; } } : control;
          const { value: result } = await runAction(guestId, action, stepControl, checkTarget);
          // Never reintroduce a masked value through the older parallel channel.
          const value = readback && !isBrowserEditAction(action) && !result.evidence?.redacted ? result.readback : undefined;
          const fits = typeof value === "string" ? [...value].length <= 512
            : Array.isArray(value) ? value.length <= 100 && value.reduce((size, v) => size + Buffer.byteLength(v), 0) <= 2048
            : value !== undefined;
          const evidence = options.actionEvidence?.() && validatedEvidence(result.evidence);
          steps[index] = { status: "done", ...(evidence && { evidence }), ...(fits && value !== undefined && { value }),
            ...(action.kind === "click" && action.dialog && result.dialog && options.clickDialog?.(guestId) && { dialog: result.dialog }) };
        } catch (error) {
          if (error instanceof BatchNavigationStarted) { navigationStopped = true; break; }
          const code = relayError(error);
          const dialog = settled ?? (code === "outcome_unknown" ? undefined
            : { matched: false, handled: false, responseApplied: false, expired: false, reason: "trigger_failed" as const });
          const evidence = options.actionEvidence?.() && actionErrorEvidence(error);
          steps[index] = { status: "failed", code, ...(evidence && { evidence }),
            ...(action.kind === "click" && action.dialog && dialog && options.clickDialog?.(guestId) && { dialog }),
            ...(readback && { kind: action.kind,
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
    operation: { kind: K; query?: Extract<BrowserTabOperation, { kind: "tab.find" }>["query"] }, control: OperationOptions, checkAccess?: () => void) {
    const state: SnapshotRefs = { refs: new Set<string>(), locator: false };
    snapshots.set(guestId, state);
    try {
      const locator = operation.query && "locator" in operation.query ? operation.query : undefined;
      state.locator = !!locator;
      const checkTarget = () => {
        checkAccess?.();
        if (!options.locator?.()) throw new ProtocolError("unsupported_operation", "Locator queries are not negotiated");
      };
      if (locator) checkTarget();
      const pending = operation.query ? provider.find(guestId, operation.query, locator ? { ...control, checkTarget } : control) : provider.snapshot(guestId, control);
      const value = await waitOperation(pending, control);
      if (locator) checkTarget();
      const current = owned(guestId);
      const links = options.pageLinks?.() === true;
      const states = options.actionEvidence?.() === true;
      const nodes = value.nodes.map(source => {
        const { url, ...node } = states ? source : withoutControlState(source);
        const kept = links && url ? options.linkUrl?.(url) ?? "" : "";
        return kept ? { ...node, url: kept } : node;
      });
      const { coverage, match, ...snapshot } = value;
      if (locator && !match) throw new ProtocolError("transport_error", "Missing locator result");
      let output = modelSnapshot({ kind: operation.kind, ...snapshot, nodes, ...(locator && { match }),
        ...(coverage && options.snapshotCoverage?.() ? { coverage } : {}) }, current.url);
      if (locator && match && (output.truncated || output.nodes.length < match.count)) {
        const { blocker: _blocker, ...partial } = match;
        output = modelSnapshot({ ...output, truncated: true,
          match: { ...partial, matched: false, reason: "limit" } }, current.url);
      }
      if (snapshots.get(guestId) !== state) throw new ProtocolError("stale_ref", "A newer snapshot attempt superseded this result");
      // The executor and the registry have independent page-generation clocks.
      if (!locator || output.match?.matched && output.match.count === 1 && value.nodes.length === 1 && locator.state !== "hidden" && output.match.visible)
        state.refs = new Set(output.nodes.map(node => node.ref));
      // The executor retains a hidden target only for an actual enabled file
      // control and verifies it again, including after the owner decides.
      else if (locator.state === "enabled" && locator.strict !== false && output.match?.matched &&
        output.match.enabled && output.match.count === 1 && output.nodes.length === 1)
        state.fileOnly = output.nodes[0]!.ref;
      state.pageGeneration = current.pageGeneration;
      return output;
    } catch (error) { if (snapshots.get(guestId) === state) snapshots.delete(guestId); throw error; }
  }
  return {
    async list(_control: OperationOptions): Promise<BrowserTabSummary[]> {
      return currentTabs().map(publicTab);
    },
    async execute(guestId: string, operation: BrowserTabOperation | Extract<BrowserTaskFileOperation, { mode: "set" }>,
      control: OperationOptions, checkAccess?: () => void,
      selectFiles?: (verifyRef: () => void) => Promise<BrowserTaskFileResult>): Promise<BrowserOperationResult> {
      if (batches.has(guestId)) throw new ProtocolError("busy", "An action batch is running for this tab");
      // A content page carries no new AX refs. Keep the model-visible set, including for continuation.
      if (operation.kind === "tab.snapshot" && operation.content !== undefined) {
        if (!provider.readContent || options.contentRead?.() !== true)
          throw new ProtocolError("unsupported_operation", "Content reads require browser-content-read-v1");
        const query = parseBrowserContentQuery(operation.content);
        const { pageGeneration, url } = owned(guestId);
        const checkTarget = () => {
          checkAccess?.();
          if (options.contentRead?.() !== true) throw new ProtocolError("unsupported_operation", "Content read unavailable");
          const current = owned(guestId);
          if (current.pageGeneration !== pageGeneration || current.url !== url)
            throw new ProtocolError("stale_ref", "Page changed during content read");
          if (provider.controlView(guestId)?.state !== "granted") throw new ProtocolError("permission_denied", "Control unavailable");
          if (query.within) requireReturnedRef(guestId, query.within);
        };
        checkTarget();
        return readContent(guestId, pageGeneration, url, query, async () => {
          const source = await waitOperation(provider.readContent!(guestId, query, { ...control, checkTarget }), control);
          checkTarget();
          return source;
        }, options.snapshotCoverage?.() === true);
      }
      if (operation.kind === "tab.snapshot" || operation.kind === "tab.find" || operation.kind === "tab.release") snapshots.delete(guestId);
      const startingTab = owned(guestId);
      if (wantsClickDialog(operation)) {
        const startingNavigation = options.mainNavigationStarts?.(guestId);
        const startingGeneration = startingTab.pageGeneration;
        // Reject an unsupported final click before any earlier batch input or send approval.
        const checkDialog = () => {
          if (!options.clickDialog?.(guestId)) throw new ProtocolError("unsupported_operation", "Click dialogs are unavailable");
          checkAccess?.();
          if (options.mainNavigationStarts?.(guestId) !== startingNavigation || owned(guestId).pageGeneration !== startingGeneration)
            throw new ProtocolError("stale_ref", "Dialog target changed");
        };
        checkDialog();
        const actions = operation.kind === "tab.actBatch" ? operation.actions : operation.kind === "tab.act" ? [operation.action] : [];
        for (const action of actions) if (action.kind === "click") parseBrowserAction(action);
        control = { ...control, checkDialog };
      }
      if (options.actionEvidence?.()) control = { ...control, actionEvidence: true };
      switch (operation.kind) {
        case "tab.files": {
          if (!selectFiles) throw new ProtocolError("unsupported_operation", "File selection is unavailable");
          // Hold per-tab exclusion through consent and transfer. Only a ref actually
          // returned to this lease can be selected, even if the page changes meanwhile.
          const verifyRef = () => {
            requireReturnedRef(guestId, operation.ref, true);
            if (owned(guestId).pageGeneration !== startingTab.pageGeneration) throw new ProtocolError("stale_ref", "The file target changed");
          };
          verifyRef();
          batches.add(guestId);
          try { return await selectFiles(verifyRef); }
          finally { batches.delete(guestId); }
        }
        case "tab.snapshot":
          return observe(guestId, operation, control);
        case "tab.find":
          return observe(guestId, operation, control, checkAccess);
        case "tab.actBatch":
          return runBatch(guestId, operation, control, checkAccess);
        case "tab.act": {
          const { since, value } = await runAction(guestId, operation.action, control, isBrowserEditAction(operation.action) ? checkAccess : undefined);
          // A click / key press may open a tab (target=_blank, window.open): say so, so the
          // agent looks for it instead of re-reading an unchanged opener.
          // A page popup main blocked is said too (fixed reason), so the agent does not wait for a tab.
          const popup = options.pageLinks?.() === true && ["click", "dblclick", "press"].includes(operation.action.kind)
            ? await options.openedTab?.(since) : undefined;
          const newTab = popup && "opened" in popup ? true as const : popup ? { blocked: popup.blocked } : undefined;
          const evidence = options.actionEvidence?.() && validatedEvidence(value.evidence);
          return { kind: operation.kind, pageGeneration: value.pageGeneration,
            ...(evidence && { evidence }),
            ...(value.navigation && options.actionNavigation?.() ? { navigation: value.navigation } : {}),
            ...(operation.action.kind === "click" && operation.action.dialog && value.dialog && options.clickDialog?.(guestId) && { dialog: value.dialog }),
            ...(value.scroll && options.scrollOutcome?.() && !isBrowserEditAction(operation.action) ? { scroll: value.scroll } : {}), ...(newTab ? { newTab } : {}) };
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

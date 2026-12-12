import { BROWSER_ERROR_CODES, isBrowserUrl, MAX_FILL_TEXT_CODE_POINTS, MAX_SCREENSHOT_BASE64_LENGTH,
  MAX_SNAPSHOT_BYTES, MAX_SNAPSHOT_NODES, ProtocolError } from '@cutex-desktop/browser-protocol';
import { browserEnterModifiers, parseBrowserAction, parseBrowserFindQuery, DEFAULT_FIND_LIMIT, DEFAULT_SCROLL_AMOUNT, MAX_DIALOG_POLICY_MS } from '@cutex-desktop/browser-protocol';
import type { BrowserErrorCode, BrowserAction, BrowserActionReadback, BrowserFindQuery } from '@cutex-desktop/browser-protocol';
import { ARM_RECEIPT, CHECK_FOCUS, COMMIT_FACTS, FRAME_IDENTITY, INSPECT, SELECT_VALUE, SET_TEMPORAL_VALUE, SCROLL_INTO_VIEW, SELECT_OPTIONS, CHECKED_STATE, ARM_MOTION, SENSITIVE_CONTROL_METADATA } from './page-functions.js';
import { imageDimensions } from './image.js';
import { exceedsCodePointLimit, serializedBytes, snapshotNode } from './limits.js';
import type { SnapshotNode } from './limits.js';
export type { SnapshotNode } from './limits.js';

const MOTION_POLL_MS = 50;
/** The host keyboard's receipt wait (ExecutorOptions.keyboard): input is queued, not acknowledged after handling. */
const NATIVE_RECEIPT_POLL_MS = 25;
const NATIVE_RECEIPT_POLLS = 40;
/** ~1.5 s: covers rAF-aligned delivery and a smooth-scroll animation of a large wheel delta. */
const MOTION_MAX_POLLS = 30;
/** Unchanged position over this many consecutive polls (~150 ms) counts as settled. */
const MOTION_STABLE_POLLS = 3;
/** Stop polling early enough that the command's own deadline cannot turn a seen input unknown. */
const MOTION_DEADLINE_MARGIN_MS = 250;

export interface CdpEvent { method: string; params?: Record<string, unknown> }
export interface CdpTransport {
  send(method: string, params?: Record<string, unknown>): Promise<unknown>;
  onEvent(callback: (event: CdpEvent) => void): () => void;
  onDetach(callback: (reason?: string) => void): () => void;
}
export type ExecutorOperation = 'read' | 'find' | BrowserAction['kind'] | 'navigate' | 'screenshot';
/** Optional main-process visual sink. Never contains refs, text, values or page objects. */
export interface ActionFeedback {
  kind: 'click' | 'hover' | 'type' | 'scroll'; phase: 'move' | 'dispatch';
  x: number; y: number; viewport: { width: number; height: number };
  rect?: { x: number; y: number; width: number; height: number };
}
export interface ExecutorOptions {
  /** Guest registry allocator, persistent across executor replacement/LRU reload/regrant. */
  nextPageGeneration(): number;
  /** Check lease/permission; called before every CDP command, not just at operation entry. */
  authorize(operation: ExecutorOperation): void | Promise<void>;
  /** Pure preflight: host decides H2 visibility without focusing/restoring anything. */
  ensureVisible(): void | Promise<void>;
  /** Optional guest-only focus; called after preflight and tracked as a possible side effect. */
  focusTarget?(): void | Promise<void>;
  /**
   * Optional host keyboard for this operation (route B, 2026-12-08): when it returns a sink, fill / press send their keys
   * and text through it instead of CDP Input.*. An Electron <webview> guest is an inner WebContents: Chromium redirects a
   * top-level frame's CDP key / text input to the focused widget of the focused frame tree, which for an inner
   * WebContents is the host's (the owner's composer). The host's own per-WebContents input reaches the guest's widget.
   * Every gate of a CDP side effect (authorize, visibility, cancellation, ref expiry) still runs before each call.
   */
  keyboard?(): ExecutorKeyboard | undefined;
  /** Host owns navigation/redirect interception too; this only checks operation boundaries. */
  allowUrl(url: string): boolean | Promise<boolean>;
  /** False means this target has no visible feedback surface (e.g. an offscreen carrier). */
  canShowAction?(): boolean;
  onAction?(feedback: ActionFeedback): boolean | void | Promise<boolean | void>;
  now?: () => number;
  snapshotTtlMs?: number;
  defaultTimeoutMs?: number;
}
export interface OperationOptions { signal?: AbortSignal; deadline?: number }
/** A key in CDP terms (the key's DOM name, code, Windows virtual key, the text it types, CDP modifier bits: 2 = Ctrl). */
export interface ExecutorKey { key: string; code: string; windowsVirtualKeyCode: number; text?: string; modifiers?: number }
/** The host's own input path into the guest (see ExecutorOptions.keyboard). */
export interface ExecutorKeyboard {
  key(key: ExecutorKey): void | Promise<void>;
  insertText(text: string): void | Promise<void>;
}
export interface ScreenshotOptions extends OperationOptions { ref?: string; format?: 'png' | 'jpeg'; quality?: number }
export interface ScreenshotResult { mimeType: 'image/png' | 'image/jpeg'; data: string; pageGeneration: number;
  viewport: { width: number; height: number }; captureRect: { x: number; y: number; width: number; height: number }; imageScale: { x: number; y: number } }
export interface BrowserSnapshot { pageGeneration: number; snapshotId: number; url: string; nodes: SnapshotNode[]; truncated: boolean }
/** Observed effect of a wheel scroll on the container that moved (or would have): CSS px moved
 * and whether it now sits at the edge in the requested direction (e.g. the bottom for `down`). */
export interface ScrollOutcome { dx: number; dy: number; atEdge: boolean }
export interface DispatchResult { status: 'dispatched'; observed?: true; pageGeneration: number; scroll?: ScrollOutcome; readback?: BrowserActionReadback }
const TEMPORAL_INPUT_TYPES = new Set(['date', 'time', 'datetime-local', 'month', 'week']);
const editableText = (text: string) => text.replace(/\r\n?/g, '\n');
/** Structural description of the element a click / press would act on. `null` = could not be read. */
export interface CommitTarget {
  /** Lower-case local name. */
  tag: string | null;
  /** The control's normalized type (input / button only; a button without a valid type is "submit"). */
  type: string | null;
  /** Computed AX role, else the explicit role attribute, else the implicit button / link role. */
  role: string | null;
  /** Computed accessible name (AX), untrimmed. */
  name: string | null;
  /** Text-entry input, textarea or contenteditable. */
  editable: boolean | null;
  /** Has a form owner (ancestor form or a form= attribute naming a form). */
  formOwner: boolean | null;
  /** The owner form has a submit button (button type submit, input submit / image). */
  formHasSubmit: boolean | null;
  /** Text-entry inputs in the owner form (counted over at most COMMIT_FORM_CAP controls). */
  formTextFields: number | null;
}
/** At most this many form controls are inspected per describeCommit. */
export const COMMIT_FORM_CAP = 200;
type Ref = { backendNodeId: number; generation: number; expiresAt: number; frameId: string; unsupported: boolean };
type Active = { operation: ExecutorOperation; controller: AbortController; sideEffects: boolean; generation: number; deadline: number; refExpiresAt?: number; focusEmulationSent?: boolean; focusResetAttempt?: Promise<boolean>; allowNavigation?: boolean };
type FocusResetFlight = { wait: Promise<boolean>; pending: boolean; timedOut: boolean };
type IsolatedWorld = { frameId: string; generation: number; executionContextId: number };
const FOCUS_RESET_TIMEOUT_MS = 1000;
const CHROME_ERROR_URL = 'chrome-error://chromewebdata/';
type Json = Record<string, any>;
const error = (code: BrowserErrorCode, message: string) => new ProtocolError(code, message);
// Hosts may bundle protocol separately (or use another JS realm); instanceof alone is not enough.
function knownError(cause: unknown): ProtocolError | undefined {
  if (cause instanceof ProtocolError) return cause;
  if (cause && typeof cause === 'object' && 'code' in cause && typeof cause.code === 'string' &&
    (BROWSER_ERROR_CODES as readonly string[]).includes(cause.code))
    return error(cause.code as BrowserErrorCode, 'Browser host rejected the operation');
  return undefined;
}

/** One guest / one transport. Never retries commands or owns an Electron/chrome connection. */
export class BrowserCdpExecutor {
  private refs = new Map<string, Ref>();
  private snapshot = 0;
  private generation = 0;
  private generationFailure?: ProtocolError;
  private readonly refNamespace: string;
  private rootFrame = '';
  private currentUrl = '';
  private closed = false;
  private stopped = false;
  private initialized = false;
  private isolatedWorld?: IsolatedWorld;
  private worldCreationDestroyedContexts?: Set<number>;
  private active?: Active;
  private focusEmulationDirty = false;
  private focusResetFlight?: FocusResetFlight;
  private terminalFocusReset?: Promise<boolean>;
  private dialogPolicy?: { response: 'accept' | 'dismiss'; promptText?: string; expiresAt: number; generation: number };
  private readonly unsubscribe: (() => void)[];
  private readonly now: () => number;

  constructor(private readonly transport: CdpTransport, private readonly options: ExecutorOptions) {
    this.now = options.now ?? Date.now;
    // No time/counter/Math.random fallback: capability refs need an independent crypto namespace.
    try {
      this.refNamespace = Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),
        byte => byte.toString(16).padStart(2, '0')).join('');
    } catch { throw error('transport_error', 'Cryptographic ref namespace is unavailable'); }
    this.allocateGeneration();
    this.unsubscribe = [transport.onEvent(event => this.onEvent(event)), transport.onDetach(() => {
      this.closed = true;
      this.invalidate();
      this.active?.controller.abort(error('transport_error', 'Debugger transport detached'));
    })];
  }
  get pageGeneration(): number {
    if (this.generationFailure) throw this.generationFailure;
    return this.generation;
  }

  async read(options: OperationOptions = {}): Promise<BrowserSnapshot> {
    return this.run('read', options, ctx => this.snapshotFor(ctx));
  }
  async find(query: BrowserFindQuery, options: OperationOptions = {}): Promise<BrowserSnapshot> {
    const parsed = parseBrowserFindQuery(query);
    return this.run('find', options, ctx => this.snapshotFor(ctx, parsed));
  }
  /** The http(s) source of an <img> (a lazy image's real one while src is a placeholder). */
  private async imageSource(ctx: Active, backendNodeId: number): Promise<string | undefined> {
    let described: Json;
    try { described = await this.send(ctx, 'DOM.describeNode', { backendNodeId, depth: 0 }) as Json; }
    catch (cause) { if (knownError(cause)?.code !== 'transport_error' || this.closed) throw cause; this.check(ctx); return undefined; }
    this.samePage(ctx);
    const attributes = described.node?.attributes;
    if (String(described.node?.nodeName ?? '').toUpperCase() !== 'IMG' || !Array.isArray(attributes)) return undefined;
    const attrs = new Map<string, string>();
    for (let i = 0; i + 1 < attributes.length; i += 2) if (typeof attributes[i] === 'string' && typeof attributes[i + 1] === 'string') attrs.set(attributes[i].toLowerCase(), attributes[i + 1]);
    for (const name of ['src', 'data-src', 'data-original', 'data-ks-lazyload', 'data-lazy-src']) {
      const raw = attrs.get(name)?.trim();
      if (!raw) continue;
      try { const url = new URL(raw, this.currentUrl); if ((url.protocol === 'http:' || url.protocol === 'https:') && url.href.length <= 8192) return url.href; } catch { /* next candidate */ }
    }
    return undefined;
  }
  private async snapshotFor(ctx: Active, query?: BrowserFindQuery): Promise<BrowserSnapshot> {
      // A failed new snapshot also invalidates the previous one: never silently reuse refs.
      this.refs.clear();
      const snapshotId = ++this.snapshot;
      await this.initialize(ctx);
      await this.checkCurrentUrl(ctx);
      const result = await this.send(ctx, 'Accessibility.getFullAXTree', { frameId: this.rootFrame }) as Json;
      this.samePage(ctx);
      if (!Array.isArray(result.nodes)) throw error('transport_error', 'Malformed AX response');
      const nodes: SnapshotNode[] = [];
      const snapshot: BrowserSnapshot = { pageGeneration: this.generation, snapshotId, url: this.currentUrl,
        nodes, truncated: false };
      // Reserve the longer boolean spelling (false) and the full serialized metadata, including URL.
      let byteLength = serializedBytes(snapshot);
      if (byteLength > MAX_SNAPSHOT_BYTES) throw error('message_too_large', 'Snapshot metadata exceeds the output budget');
      let inspected = 0, images = 0;
      // Nearest element of each AX node (itself, or its closest element ancestor) and that
      // element's accessible name: a text ref acts on its element, and a link's own label
      // text is not repeated after it.
      const element = new Map<string, { backendNodeId: number; name: string }>();
      for (const original of documentOrder(result.nodes)) {
        let node = original;
        const parent = node.parentId === undefined ? undefined : element.get(String(node.parentId));
        const axRole = String(node.role?.value ?? '');
        const text = axRole === 'StaticText' || axRole === 'InlineTextBox' || axRole === 'LineBreak';
        if (Number.isInteger(node.backendDOMNodeId) && !text) element.set(String(node.nodeId), { backendNodeId: node.backendDOMNodeId, name: node.ignored ? '' : String(node.name?.value ?? '') });
        else if (parent) element.set(String(node.nodeId), parent);
        // An <img alt=""> is AX-ignored (emptyAlt), yet its source is often the product picture.
        if (!query && node.ignored && Number.isInteger(node.backendDOMNodeId) && Array.isArray(node.ignoredReasons)
          && node.ignoredReasons.some((reason: Json) => reason?.name === 'emptyAlt') && images++ < 256) {
          const source = await this.imageSource(ctx, node.backendDOMNodeId);
          if (!source) continue;
          node = { ...node, ignored: false, role: { value: 'image' }, name: { value: '' }, value: undefined, properties: [{ name: 'url', value: { value: source } }] };
        }
        if (node.ignored || !Number.isInteger(node.backendDOMNodeId)) continue;
        if (query && !matchesQuery(node, query)) continue; // Filter original AX before ANY output truncation.
        // A read lists what a person sees: nameless wrappers and a link's repeated label say
        // nothing and only spend the budget (their text stays, in document order).
        const label = String(node.name?.value ?? '').trim();
        const wrapper = node.role?.value === 'generic' || node.role?.value === 'none';
        if (!query && node.value?.value === undefined && (!label && (text || wrapper)
          || text && parent && parent.name.trim() === label)) continue;
        if (nodes.length >= (query?.limit ?? (query ? DEFAULT_FIND_LIMIT : MAX_SNAPSHOT_NODES))) { snapshot.truncated = true; break; }
        // AX roles do not establish privacy: <input list> is a combobox, number
        // inputs are spinbuttons, and custom controls may report other roles.
        // Every value needs the same bounded, fail-closed DOM check.
        if (node.value?.value !== undefined) {
          let safe = false;
          if (inspected++ < 256) {
            try {
              const described = await this.send(ctx, 'DOM.describeNode', { backendNodeId: node.backendDOMNodeId, depth: 0 }) as Json;
              this.samePage(ctx);
              const attributes = described.node?.attributes;
              if (Array.isArray(attributes) && attributes.length % 2 === 0 && attributes.every(value => typeof value === 'string')) {
                const attrs = new Map<string, string>();
                for (let i = 0; i < attributes.length; i += 2) attrs.set(attributes[i]!.toLowerCase(), attributes[i + 1]!.toLowerCase());
                const name = String(described.node?.nodeName ?? '').toUpperCase();
                const sensitive = SENSITIVE_CONTROL_METADATA.test([
                  ...['autocomplete','id','name','aria-label','placeholder'].map(key => attrs.get(key)),
                  node.name?.value,
                ].join(' '));
                safe = (name === 'INPUT' || name === 'TEXTAREA' || name === 'SELECT' || attrs.has('contenteditable'))
                  && attrs.get('type') !== 'password' && !sensitive;
              }
            } catch (cause) {
              // DOM disappearance/protocol errors redact. Cancellation, revocation, timeout,
              // navigation and detach are operation failures, not privacy fallbacks.
              if (knownError(cause)?.code !== 'transport_error' || this.closed) throw cause;
              this.check(ctx); this.samePage(ctx);
            }
          }
          if (!safe) node = { ...node, value: undefined };
        }
        const frameId = typeof node.frameId === 'string' ? node.frameId : this.rootFrame;
        const role = String(node.role?.value ?? '');
        const ref = `${this.refNamespace}-g${this.generation}s${snapshotId}n${nodes.length}`;
        const outputNode = snapshotNode(ref, node);
        const addition = serializedBytes(outputNode) + (nodes.length ? 1 : 0);
        if (byteLength + addition > MAX_SNAPSHOT_BYTES) { snapshot.truncated = true; break; }
        byteLength += addition;
        if (outputNode.truncated) snapshot.truncated = true;
        this.refs.set(ref, {
          // Text is not an element: its ref acts on (and shoots) the element that holds it.
          backendNodeId: text && parent ? parent.backendNodeId : node.backendDOMNodeId, generation: this.generation,
          expiresAt: this.now() + (this.options.snapshotTtlMs ?? 30_000), frameId,
          unsupported: frameId !== this.rootFrame || /iframe/i.test(role),
        });
        nodes.push(outputNode);
      }
      return snapshot;
  }

  async action(action: BrowserAction, options: OperationOptions = {}): Promise<DispatchResult> {
    const input = parseBrowserAction(action);
    if (input.kind === 'click' || input.kind === 'fill' || input.kind === 'press')
      return this.act(input.ref, input.kind, input.kind === 'fill' ? input.text : input.kind === 'press' ? input.key : '', options);
    return this.run(input.kind, options, async ctx => {
      await this.initialize(ctx);
      if (input.kind === 'wait') return this.waitCondition(ctx, input.condition);
      await this.checkCurrentUrl(ctx);
      if (input.kind === 'dialog') {
        await this.wait(ctx, this.options.ensureVisible());
        this.samePage(ctx);
        this.dialogPolicy = { ...input, expiresAt: Math.min(ctx.deadline, this.now() + MAX_DIALOG_POLICY_MS), generation: this.generation };
        return { status: 'dispatched', pageGeneration: this.generation };
      }
      if (input.kind === 'back' || input.kind === 'forward' || input.kind === 'reload') {
        ctx.allowNavigation = true;
        if (input.kind === 'reload') { this.invalidate(); await this.send(ctx, 'Page.reload', {}, true); }
        else {
          const history = await this.send(ctx, 'Page.getNavigationHistory') as Json;
          const destination = history.entries?.[history.currentIndex + (input.kind === 'back' ? -1 : 1)];
          if (!destination || !Number.isInteger(destination.id)) throw error('not_actionable', 'No history entry in that direction');
          await this.permitUrl(ctx, destination.url); this.invalidate();
          await this.send(ctx, 'Page.navigateToHistoryEntry', { entryId: destination.id }, true);
        }
        return { status: 'dispatched', pageGeneration: this.generation };
      }
      let scroll: ScrollOutcome | undefined;
      const work = async (objectId: string): Promise<DispatchResult> => {
        let readback: BrowserActionReadback | undefined;
        if (input.kind === 'scrollIntoView') {
          const position = await this.viewport(ctx);
          await this.actionFeedback(ctx, 'scroll', position, () => this.viewport(ctx));
          this.pageResult(await this.call(ctx, objectId, SCROLL_INTO_VIEW, [], true));
          this.pageResult(await this.call(ctx, objectId, INSPECT, ['hover']));
        } else if (input.kind === 'select') {
          const position = await this.call(ctx, objectId, INSPECT, ['select']); this.pageResult(position);
          await this.actionFeedback(ctx, 'click', position, () => this.call(ctx, objectId, INSPECT, ['select']));
          this.pageResult(await this.call(ctx, objectId, SELECT_OPTIONS, [input.by, input.values, false]));
          const result = await this.call(ctx, objectId, SELECT_OPTIONS, [input.by, input.values, true], true); this.pageResult(result);
          if (!Array.isArray(result.values) || !Array.isArray(result.expected) || JSON.stringify([...result.values].sort()) !== JSON.stringify([...result.expected].sort()))
            throw error('outcome_unknown', 'Select state was not observed; never replay');
          if (!result.sensitive) readback = result.values;
        } else {
          const position: Json = input.kind === 'scroll' && !input.ref ? await this.viewport(ctx)
            : await this.call(ctx, objectId, INSPECT, [input.kind]);
          this.pageResult(position);
          if (input.kind !== 'check' && input.kind !== 'uncheck' || position.checked !== (input.kind === 'check'))
            await this.actionFeedback(ctx, input.kind === 'hover' ? 'hover' : input.kind === 'scroll' ? 'scroll' : 'click', position,
              () => input.kind === 'scroll' && !input.ref ? this.viewport(ctx) : this.call(ctx, objectId, INSPECT, [input.kind]));
          if (input.kind === 'check' || input.kind === 'uncheck') {
            const desired = input.kind === 'check';
            if (position.checked !== desired) {
              await this.send(ctx, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: position.x, y: position.y, button: 'left', buttons: 1, clickCount: 1 }, true);
              await this.send(ctx, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: position.x, y: position.y, button: 'left', buttons: 0, clickCount: 1 }, true);
            }
            const reading = await this.call(ctx, objectId, CHECKED_STATE);
            if (reading.checked !== desired)
              throw error('outcome_unknown', 'Checkbox state not observed; never replay');
            readback = reading.checked;
          } else if (input.kind === 'hover' || input.kind === 'scroll') {
            const armed = await this.send(ctx, 'Runtime.callFunctionOn', { objectId, functionDeclaration: ARM_MOTION,
              arguments: [{ value: input.kind }, { value: position.x }, { value: position.y },
                { value: input.kind === 'scroll' ? input.direction : 'none' }], returnByValue: false }) as Json;
            const receiptId = armed.result?.objectId;
            if (!receiptId || armed.exceptionDetails) throw error('not_actionable', 'Input receipt could not be armed');
            try {
              const amount = input.kind === 'scroll' ? input.amount ?? DEFAULT_SCROLL_AMOUNT : 0;
              await this.send(ctx, 'Input.dispatchMouseEvent', input.kind === 'hover'
                ? { type: 'mouseMoved', x: position.x, y: position.y, button: 'none' }
                : { type: 'mouseWheel', x: position.x, y: position.y,
                  deltaX: input.direction === 'left' ? -amount : input.direction === 'right' ? amount : 0,
                  deltaY: input.direction === 'up' ? -amount : input.direction === 'down' ? amount : 0 }, true);
              const reading = await this.motionReceipt(ctx, receiptId, input.kind === 'scroll');
              if (input.kind === 'scroll' && Number.isSafeInteger(reading.dx) && Number.isSafeInteger(reading.dy) && typeof reading.atEdge === 'boolean')
                scroll = { dx: reading.dx, dy: reading.dy, atEdge: reading.atEdge };
            } finally {
              this.cleanupRemote('Runtime.callFunctionOn', { objectId: receiptId, functionDeclaration: 'function() { this.cleanup(); }' });
              this.cleanupRemote('Runtime.releaseObject', { objectId: receiptId });
            }
          }
        }
        return { status: 'dispatched', observed: true, pageGeneration: this.generation,
          ...(scroll && { scroll }), ...(readback !== undefined && { readback }) };
      };
      if ('ref' in input && input.ref) return this.withRef(ctx, input.ref, work);
      const world = await this.ensureIsolatedWorld(ctx);
      const result = await this.send(ctx, 'Runtime.evaluate', { expression: 'window', contextId: world.executionContextId, returnByValue: false }) as Json;
      const objectId = result.result?.objectId;
      if (!objectId || result.exceptionDetails) throw error('transport_error', 'Isolated viewport unavailable');
      try { return await work(objectId); }
      finally { this.cleanupRemote('Runtime.releaseObject', { objectId }); }
    });
  }

  async act(ref: string, action: 'click' | 'fill' | 'press', value = '', options: OperationOptions = {}): Promise<DispatchResult> {
    return this.run(action, options, async ctx => {
      if (!['click', 'fill', 'press'].includes(action)) throw error('invalid_request', 'Unsupported action');
      if (typeof value !== 'string' || exceedsCodePointLimit(value, MAX_FILL_TEXT_CODE_POINTS))
        throw error('invalid_request', 'Invalid action value');
      const key = action === 'press' ? keySpec(value) : undefined;
      const entry = this.refs.get(ref);
      if (!entry || entry.generation !== this.generation || entry.expiresAt <= this.now())
        throw error('stale_ref', 'Read a new snapshot before acting');
      if (entry.unsupported) throw error('unsupported_frame', 'Iframe actions are not implemented');
      ctx.refExpiresAt = entry.expiresAt;
      await this.checkCurrentUrl(ctx);
      await this.wait(ctx, this.options.ensureVisible());
      this.samePage(ctx);
      let objectId: string | undefined;
      let receiptId: string | undefined;
      let mainWindowId: string | undefined;
      let keyboard: ExecutorKeyboard | undefined;
      try {
        const world = await this.ensureIsolatedWorld(ctx);
        try {
          const resolved = await this.send(ctx, 'DOM.resolveNode', { backendNodeId: entry.backendNodeId,
            executionContextId: world.executionContextId }) as Json;
          objectId = resolved.object?.objectId;
        } catch (cause) {
          const failure = knownError(cause);
          if (failure && (failure.code !== 'transport_error' || this.closed)) throw failure;
          throw error('stale_ref', 'Referenced DOM node is no longer resolvable');
        }
        if (!objectId) throw error('stale_ref', 'Referenced DOM node is missing');
        // AX frameId is optional on non-root nodes. Do not infer frame identity from absence:
        // Both objects are resolved into the same private MAIN-frame world. Never evaluate
        // in the default/page context, even when the isolated world is unavailable.
        const mainWindow = await this.send(ctx, 'Runtime.evaluate', { expression: 'window',
          contextId: world.executionContextId, returnByValue: false }) as Json;
        mainWindowId = mainWindow.result?.objectId;
        if (!mainWindowId || mainWindow.exceptionDetails)
          throw error('unsupported_frame', 'Could not establish isolated main-frame identity');
        let frameCheck: Json;
        try {
          frameCheck = await this.send(ctx, 'Runtime.callFunctionOn', {
            objectId, functionDeclaration: FRAME_IDENTITY,
            arguments: [{ objectId: mainWindowId }], returnByValue: true,
          }) as Json;
        } catch (cause) {
          // CDP refuses objects from different execution contexts, including same-process frames.
          if (knownError(cause)?.code === 'transport_error' && !this.closed)
            throw error('unsupported_frame', 'Element belongs to an unsupported frame context');
          throw cause;
        }
        if (frameCheck.exceptionDetails || frameCheck.result?.value !== true)
          throw error('unsupported_frame', 'Only main-frame elements are supported');
        const position = await this.call(ctx, objectId, INSPECT, [action]);
        this.pageResult(position);
        this.samePage(ctx);
        const shiftEnter = key?.key === 'Enter' && key.modifiers === 8;
        if (shiftEnter && !position.multiline)
          throw error('not_actionable', 'Shift+Enter requires a multiline editor');
        if (action === 'fill' && position.fillKind === 'number') {
          value = value.trim();
          if (value && (!Number.isFinite(Number(value)) || !/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)))
            throw error('invalid_request', 'Numeric fill requires a finite HTML number');
        }
        await this.actionFeedback(ctx, action === 'click' ? 'click' : 'type', position,
          () => this.call(ctx, objectId!, INSPECT, [action]));
        if (action === 'fill' && TEMPORAL_INPUT_TYPES.has(position.fillKind)) {
          const args = [position.fillKind, value];
          this.pageResult(await this.call(ctx, objectId, SET_TEMPORAL_VALUE, [...args, false]));
          const reading = await this.call(ctx, objectId, SET_TEMPORAL_VALUE, [...args, true], true);
          this.pageResult(reading);
          if (reading.reason === 'temporal_value_rolled_back')
            throw error('outcome_unknown', 'Rejected value; the original field value was restored. Observe the page before retrying.');
          if (reading.value !== value) throw error('outcome_unknown', 'Temporal control value was not verified');
          return { status: 'dispatched', observed: true, pageGeneration: this.generation,
            ...(!reading.sensitive && { readback: reading.value }) };
        }
        const receipt = await this.send(ctx, 'Runtime.callFunctionOn', {
          objectId, functionDeclaration: ARM_RECEIPT,
          arguments: [{ value: action }, { value: key?.key ?? '' }], returnByValue: false,
        }) as Json;
        receiptId = receipt.result?.objectId;
        if (!receiptId || receipt.exceptionDetails) throw error('not_actionable', 'Could not observe input delivery');
        if (this.options.focusTarget) {
          await this.wait(ctx, this.options.authorize(ctx.operation));
          await this.wait(ctx, this.options.ensureVisible());
          await this.wait(ctx, this.options.authorize(ctx.operation));
          this.check(ctx);
          this.samePage(ctx);
          if (ctx.refExpiresAt !== undefined && ctx.refExpiresAt <= this.now())
            throw error('stale_ref', 'Snapshot expired before guest focus');
          ctx.sideEffects = true;
          await this.wait(ctx, this.options.focusTarget());
        }
        if (action === 'click') {
          await this.send(ctx, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: position.x, y: position.y,
            button: 'left', buttons: 1, clickCount: 1 }, true);
          await this.send(ctx, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: position.x, y: position.y,
            button: 'left', buttons: 0, clickCount: 1 }, true);
        } else {
          // The host's keyboard when it offers one for this operation (a guest without the app's focus), else CDP.
          keyboard = this.options.keyboard?.();
          // Focus emulation is guest-local; the host callback rejects unsupported hidden states.
          await this.send(ctx, 'Emulation.setFocusEmulationEnabled', { enabled: true }, true);
          await this.send(ctx, 'DOM.focus', { backendNodeId: entry.backendNodeId }, true);
          const focused = await this.call(ctx, objectId, CHECK_FOCUS);
          if (!focused.focused) throw error('not_actionable', 'Guest element did not receive focus');
          this.samePage(ctx);
          if (action === 'fill') {
            const selected = await this.call(ctx, objectId, SELECT_VALUE, [], true); this.pageResult(selected);
            if (selected.keyboardSelect) await this.dispatchKey(ctx, { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 }, keyboard);
            if (value) await this.insertText(ctx, value, keyboard);
            else await this.dispatchKey(ctx, keySpec('Backspace'), keyboard);
          } else await this.dispatchKey(ctx, key!, keyboard);
        }
        let observed = await this.call(ctx, receiptId, 'function() { return this.read(); }');
        const isEditingHost = position.fillKind === 'contenteditable';
        const expected = isEditingHost ? editableText(value) : value;
        const readback = (actual: unknown) => {
          if (typeof actual !== 'string' || !isEditingHost) return actual;
          const normalized = editableText(actual);
          return normalized === expected + '\n' ? expected : normalized;
        };
        const matchesFill = (actual: unknown) => actual === expected
          || isEditingHost && typeof actual === 'string' && expected === actual + '\n';
        // The host's input is queued to the guest rather than acknowledged after handling as CDP is: give it a moment.
        for (let i = 0; i < NATIVE_RECEIPT_POLLS && keyboard && (!observed.seen || (action === 'fill' && !matchesFill(readback(observed.value)))); i++) {
          await this.wait(ctx, new Promise<void>(resolve => setTimeout(resolve, NATIVE_RECEIPT_POLL_MS)));
          observed = await this.call(ctx, receiptId, 'function() { return this.read(); }');
        }
        if (shiftEnter && observed.connected === false)
          throw error('outcome_unknown', 'The editor disappeared after Shift+Enter. Observe before continuing.');
        const actual = readback(observed.value);
        if (!observed.seen || (action === 'fill' && (!matchesFill(actual) || observed.connected === false)))
          throw error('outcome_unknown', 'CDP acknowledged input but the expected page receipt was not observed; do not replay');
        return { status: 'dispatched', observed: true, pageGeneration: this.generation,
          ...(action === 'fill' && typeof actual === 'string' && !observed.sensitive && position.fillKind !== 'password' && { readback: actual }) };
      } finally {
        // Cleanup is non-blocking: stop/deadline must not wait on a broken transport.
        if (receiptId) {
          this.cleanupRemote('Runtime.callFunctionOn', { objectId: receiptId,
            functionDeclaration: 'function() { this.cleanup(); }' });
          this.cleanupRemote('Runtime.releaseObject', { objectId: receiptId });
        }
        if (objectId) this.cleanupRemote('Runtime.releaseObject', { objectId });
        if (mainWindowId) this.cleanupRemote('Runtime.releaseObject', { objectId: mainWindowId });
        // Restoration is not an agent command: it must survive hide/revocation/cancellation.
        // stop/dispose share this exact attempt even when it already failed synchronously.
        if (ctx.focusEmulationSent && !await this.resetFocusFor(ctx))
          throw error('transport_error', 'Focus-emulation restoration is unconfirmed; release and detach if repair cannot complete');
      }
    });
  }

  /**
   * Read-only description of the element a click / press would act on: the ref'd node (a press
   * focuses that node before its key, so it is the key's target too). No input, focus or
   * visibility change. Null for other actions. Throws what action() would for an invalid action,
   * unsupported key, stale ref or unsupported frame; unreadable facts are null fields instead.
   */
  async describeCommit(action: BrowserAction, options: OperationOptions = {}): Promise<CommitTarget | null> {
    const input = parseBrowserAction(action);
    if (input.kind !== 'click' && input.kind !== 'press') return null;
    if (input.kind === 'press') keySpec(input.key);
    return this.run('read', options, async ctx => {
      const entry = this.refs.get(input.ref);
      if (!entry || entry.generation !== this.generation || entry.expiresAt <= this.now())
        throw error('stale_ref', 'Read a new snapshot before acting');
      if (entry.unsupported) throw error('unsupported_frame', 'Iframe actions are not implemented');
      await this.checkCurrentUrl(ctx);
      return this.withRef(ctx, input.ref, async objectId => {
        const target: CommitTarget = { tag: null, type: null, role: null, name: null,
          editable: null, formOwner: null, formHasSubmit: null, formTextFields: null };
        // Protocol / page failures leave fields null; cancellation, detach and navigation throw.
        const tolerate = (cause: unknown) => {
          const code = knownError(cause)?.code;
          if (!(code === 'not_actionable' || code === 'transport_error' && !this.closed)) throw cause;
          this.check(ctx); this.samePage(ctx);
        };
        let domRole: string | null = null;
        try {
          const facts = await this.call(ctx, objectId, COMMIT_FACTS, [COMMIT_FORM_CAP]);
          if (facts.error === 'stale_ref') this.pageResult(facts);
          this.samePage(ctx);
          const text = (value: unknown) => typeof value === 'string' && value ? value.slice(0, 64) : null;
          const flag = (value: unknown) => typeof value === 'boolean' ? value : null;
          target.tag = text(facts.tag); target.type = text(facts.type); domRole = text(facts.domRole);
          target.editable = flag(facts.editable); target.formOwner = flag(facts.formOwner); target.formHasSubmit = flag(facts.formHasSubmit);
          target.formTextFields = Number.isSafeInteger(facts.formTextFields) && facts.formTextFields >= 0 ? facts.formTextFields : null;
        } catch (cause) { tolerate(cause); }
        try {
          const ax = await this.send(ctx, 'Accessibility.getPartialAXTree', { backendNodeId: entry.backendNodeId, fetchRelatives: false }) as Json;
          this.samePage(ctx);
          const node = Array.isArray(ax.nodes) ? ax.nodes.find((candidate: Json) => candidate?.backendDOMNodeId === entry.backendNodeId) : undefined;
          if (node && !node.ignored) {
            if (typeof node.role?.value === 'string' && node.role.value) target.role = node.role.value.slice(0, 64);
            if (typeof node.name?.value === 'string') target.name = node.name.value.slice(0, 1024);
          }
        } catch (cause) { tolerate(cause); }
        target.role ??= domRole;
        return target;
      });
    });
  }

  async navigate(url: string, options: OperationOptions = {}): Promise<DispatchResult> {
    return this.run('navigate', options, async ctx => {
      await this.permitUrl(ctx, url);
      await this.wait(ctx, this.options.ensureVisible());
      await this.initialize(ctx);
      ctx.allowNavigation = true;
      this.invalidate();
      const result = await this.send(ctx, 'Page.navigate', { url }, true) as Json;
      if (result.errorText === 'net::ERR_ABORTED') {
        // Not a failure to reach the server: a 204 / 205 response, a download, or a navigation
        // cancelled by another one. The request may have had its effect while no new document
        // committed, so this stays outcome_unknown (sideEffects is set): observe, never replay.
        this.invalidate();
        throw error('outcome_unknown', 'Navigation was aborted without a new page (e.g. a 204 response or a download); the request may have reached the server. Inspect the tab before deciding; never replay automatically.');
      }
      if (typeof result.errorText === 'string' && result.errorText) {
        // Only Page.navigate's own errorText proves the navigation ended in failure (not "no request
        // reached the server"); a lost reply or transport error stays outcome_unknown below. The raw
        // net:: diagnostics are not copied. Recovery is a new explicit navigation, never a replay.
        ctx.sideEffects = false;
        this.invalidate();
        throw error('navigation_failed', 'Navigation failed to load the page. No automatic retry was made; choose an allowed URL for a new explicit navigation.');
      }
      return { status: 'dispatched', pageGeneration: this.generation };
    });
  }

  async screenshot(options: ScreenshotOptions = {}): Promise<ScreenshotResult> {
    return this.run('screenshot', options, async ctx => {
      if (options.ref !== undefined && (typeof options.ref !== 'string' || !options.ref || options.ref.length > 256))
        throw error('invalid_request', 'Invalid screenshot ref');
      if (options.format !== undefined && options.format !== 'png' && options.format !== 'jpeg' ||
        options.quality !== undefined && (options.format !== 'jpeg' || !Number.isInteger(options.quality) || options.quality < 0 || options.quality > 100))
        throw error('invalid_request', 'Invalid screenshot encoding');
      await this.initialize(ctx);
      await this.checkCurrentUrl(ctx);
      const viewport = await this.viewport(ctx);
      let captureRect = { x: 0, y: 0, width: viewport.width, height: viewport.height };
      if (options.ref) captureRect = await this.withRef(ctx, options.ref, async objectId => {
        const result = await this.call(ctx, objectId, INSPECT, ['screenshot']); this.pageResult(result);
        if (!result.rect || !validRect(result.rect)) throw error('not_actionable', 'Element has no visible screenshot rectangle');
        return result.rect;
      });
      const formats = options.format === 'jpeg' ? ['jpeg'] as const : ['png', 'jpeg'] as const;
      for (const format of formats) {
        const result = await this.send(ctx, 'Page.captureScreenshot', { format, fromSurface: true,
          captureBeyondViewport: false, ...(format === 'jpeg' ? { quality: options.format === 'jpeg' ? options.quality ?? 60 : 60 } : {}),
          ...(options.ref ? { clip: { ...captureRect, x: captureRect.x + viewport.pageX, y: captureRect.y + viewport.pageY, scale: 1 } } : {}) }) as Json;
        this.samePage(ctx);
        if (typeof result.data !== 'string' || !result.data) throw error('transport_error', 'Missing screenshot data');
        if (result.data.length <= MAX_SCREENSHOT_BASE64_LENGTH) {
          const dimensions = imageDimensions(result.data, format);
          return { mimeType: format === 'png' ? 'image/png' : 'image/jpeg', data: result.data, pageGeneration: this.generation,
            viewport: { width: viewport.width, height: viewport.height }, captureRect,
            imageScale: { x: dimensions.width / captureRect.width, y: dimensions.height / captureRect.height } };
        }
      }
      throw error('message_too_large', 'Viewport screenshot exceeds the image limit after JPEG compression');
    });
  }

  /**
   * The owner interacted with the page (co-control): every ref from an earlier snapshot is stale,
   * so the next ref action must read again. Page generation is unchanged (no navigation happened).
   */
  expireRefs(): void { this.refs.clear(); }
  /** Immediate, terminal revocation. Host separately detaches debugger / releases its lease. */
  stop(): void {
    this.stopped = true;
    this.invalidate();
    this.active?.controller.abort(error('cancelled', 'Stopped by owner'));
    if (!this.terminalFocusReset)
      this.terminalFocusReset = this.active ? this.resetFocusFor(this.active) : this.resetFocusEmulation();
    // The restoration promise never rejects. stop/dispose remain synchronous and nonblocking.
    void this.terminalFocusReset;
  }
  dispose(): void {
    this.stop();
    this.closed = true;
    for (const unsubscribe of this.unsubscribe.splice(0)) unsubscribe();
  }

  private allocateGeneration(): void {
    if (this.generationFailure) throw this.generationFailure;
    try {
      const next = this.options.nextPageGeneration();
      if (!Number.isSafeInteger(next) || next <= 0 || next <= this.generation)
        throw new Error('Non-monotonic or invalid page generation');
      this.generation = next;
    } catch {
      this.refs.clear();
      this.closed = true;
      this.generationFailure = error('transport_error', 'Host page-generation allocator failed; recreate the guest binding');
      this.active?.controller.abort(this.generationFailure);
      throw this.generationFailure;
    }
  }
  private invalidate(): void {
    this.refs.clear();
    this.dialogPolicy = undefined;
    this.isolatedWorld = undefined;
    // EventEmitter callbacks and stop/dispose must not throw into the host. The terminal failure
    // instead aborts in-flight work and rejects future calls (and pageGeneration reads).
    try { this.allocateGeneration(); } catch { /* allocator has already failed closed */ }
  }
  private onEvent(event: CdpEvent): void {
    const params = event.params as Json | undefined;
    if (event.method === 'Page.javascriptDialogOpening') {
      const policy = this.dialogPolicy; this.dialogPolicy = undefined;
      void this.handleDialog(policy); return;
    }
    if (event.method === 'Page.frameNavigated' && params?.frame && !params.frame.parentId) {
      this.rootFrame = params.frame.id;
      this.currentUrl = params.frame.url;
      this.invalidate();
    } else if ((event.method === 'Page.navigatedWithinDocument' || event.method === 'Page.frameStartedLoading') &&
      params?.frameId === this.rootFrame) {
      if (typeof params.url === 'string') this.currentUrl = params.url;
      this.invalidate();
    } else if (event.method === 'DOM.documentUpdated' || event.method === 'Runtime.executionContextsCleared') {
      this.invalidate();
    } else if (event.method === 'Runtime.executionContextDestroyed') {
      // A world can disappear without a main-frame navigation (e.g. context replacement).
      // Remember destruction racing createIsolatedWorld's acknowledgement as well.
      if (Number.isSafeInteger(params?.executionContextId)) {
        this.worldCreationDestroyedContexts?.add(params!.executionContextId);
        if (params!.executionContextId === this.isolatedWorld?.executionContextId) this.invalidate();
      }
    } else if (event.method === 'Page.frameDetached') {
      for (const [ref, entry] of this.refs) if (entry.frameId === params?.frameId) this.refs.delete(ref);
      if (params?.frameId === this.rootFrame) this.invalidate();
    }
  }

  private async initialize(ctx: Active): Promise<void> {
    if (this.initialized) return;
    await this.send(ctx, 'Page.enable');
    await this.send(ctx, 'DOM.enable');
    await this.send(ctx, 'Runtime.enable');
    // Enabling Runtime can emit the initial execution-context events, before any refs exist.
    ctx.generation = this.generation;
    this.initialized = true;
  }
  private async checkCurrentUrl(ctx: Active): Promise<void> {
    const tree = await this.send(ctx, 'Page.getFrameTree') as Json;
    if (!tree.frameTree?.frame?.id || typeof tree.frameTree.frame.url !== 'string')
      throw error('transport_error', 'Missing main frame');
    if (this.rootFrame && this.rootFrame !== tree.frameTree.frame.id) this.invalidate();
    this.rootFrame = tree.frameTree.frame.id;
    this.currentUrl = tree.frameTree.frame.url;
    // Chromium's main-frame error document after a failed load: say so without reading it or
    // admitting its scheme to the URL policy (authorization already ran in run()).
    if (this.currentUrl === CHROME_ERROR_URL)
      throw error('navigation_failed', 'The page failed to load and Chromium is showing an unreadable error document. Choose an allowed URL for a new explicit navigation; this is not a request to regrant control.');
    await this.permitUrl(ctx, this.currentUrl);
    this.samePage(ctx);
  }
  private async ensureIsolatedWorld(ctx: Active): Promise<IsolatedWorld> {
    this.samePage(ctx);
    const cached = this.isolatedWorld;
    if (cached && cached.generation === this.generation && cached.frameId === this.rootFrame) return cached;
    if (!this.rootFrame) throw error('unsupported_frame', 'Main frame is unavailable');
    const destroyed = this.worldCreationDestroyedContexts = new Set<number>();
    try {
      const result = await this.send(ctx, 'Page.createIsolatedWorld', {
        frameId: this.rootFrame, worldName: `cutex-browser-${this.refNamespace}`,
        // CDP's public parameter is intentionally spelled "Univeral". Do not enable
        // universal access: frame restrictions are not relaxed by this private world.
        grantUniveralAccess: false,
      }) as Json;
      this.samePage(ctx);
      const executionContextId = result.executionContextId;
      if (!Number.isSafeInteger(executionContextId) || executionContextId <= 0)
        throw error('transport_error', 'Isolated execution context was not established');
      if (destroyed.has(executionContextId)) {
        this.invalidate();
        throw error('stale_ref', 'Isolated execution context was destroyed during creation');
      }
      const world = { frameId: this.rootFrame, generation: this.generation, executionContextId };
      this.isolatedWorld = world;
      return world;
    } finally {
      if (this.worldCreationDestroyedContexts === destroyed) this.worldCreationDestroyedContexts = undefined;
    }
  }
  private async withRef<T>(ctx: Active, ref: string, work: (objectId: string) => Promise<T>): Promise<T> {
    const entry = this.refs.get(ref);
    if (!entry || entry.generation !== this.generation || entry.expiresAt <= this.now()) throw error('stale_ref', 'Read a fresh ref');
    if (entry.unsupported) throw error('unsupported_frame', 'Only main-frame elements are supported');
    ctx.refExpiresAt = entry.expiresAt;
    const world = await this.ensureIsolatedWorld(ctx);
    let objectId: string | undefined, windowId: string | undefined;
    try {
      let node: Json;
      try { node = await this.send(ctx, 'DOM.resolveNode', { backendNodeId: entry.backendNodeId, executionContextId: world.executionContextId }) as Json; }
      catch (cause) {
        if (knownError(cause)?.code === 'transport_error' && !this.closed) throw error('stale_ref', 'Referenced DOM node is no longer resolvable');
        throw cause;
      }
      objectId = node.object?.objectId;
      if (!objectId) throw error('stale_ref', 'Referenced node no longer exists');
      const result = await this.send(ctx, 'Runtime.evaluate', { expression: 'window', contextId: world.executionContextId, returnByValue: false }) as Json;
      windowId = result.result?.objectId;
      if (!windowId || result.exceptionDetails) throw error('unsupported_frame', 'Main-frame identity unavailable');
      let identity: Json;
      try { identity = await this.send(ctx, 'Runtime.callFunctionOn', { objectId, functionDeclaration: FRAME_IDENTITY, arguments: [{ objectId: windowId }], returnByValue: true }) as Json; }
      catch (cause) {
        if (knownError(cause)?.code === 'transport_error' && !this.closed) throw error('unsupported_frame', 'Ref belongs to an unsupported frame context');
        throw cause;
      }
      if (identity.exceptionDetails || identity.result?.value !== true) throw error('unsupported_frame', 'Referenced node is not in the main frame');
      return await work(objectId);
    } finally {
      if (objectId) this.cleanupRemote('Runtime.releaseObject', { objectId });
      if (windowId) this.cleanupRemote('Runtime.releaseObject', { objectId: windowId });
    }
  }
  /** Poll the motion receipt after the input was acknowledged. Wheel events are delivered to
   * passive listeners after CDP's acknowledgement (rAF-aligned), so a single immediate read can
   * miss an event that did happen. For scroll, also wait (bounded) for the position to settle so
   * the reported delta is final; a scroll in the requested direction is evidence too. Reads are
   * side-effect free and may cross a same-document navigation (e.g. a scroll-spy URL update). */
  private async motionReceipt(ctx: Active, receiptId: string, scroll: boolean): Promise<Json> {
    ctx.allowNavigation = true;
    let last: string | undefined, stable = 0, reading: Json = {};
    for (let poll = 0; ; poll++) {
      reading = await this.call(ctx, receiptId, 'function() { return this.read(); }');
      const evidence = reading.seen === true || scroll && reading.moved === true;
      const position = typeof reading.position === 'string' ? reading.position : '';
      stable = position === last ? stable + 1 : 0; last = position;
      if (evidence && (!scroll || stable >= MOTION_STABLE_POLLS)) return reading;
      if (poll >= MOTION_MAX_POLLS || ctx.deadline - this.now() <= MOTION_DEADLINE_MARGIN_MS) {
        if (evidence) return reading;
        throw error('outcome_unknown', 'Motion input not observed; never replay');
      }
      await this.wait(ctx, new Promise<void>(resolve => setTimeout(resolve, MOTION_POLL_MS)));
    }
  }
  private async actionFeedback(ctx: Active, kind: ActionFeedback['kind'], position: Json, verify: () => Promise<Json>): Promise<void> {
    if (!this.options.onAction || this.options.canShowAction?.() === false) return;
    const viewport = await this.viewport(ctx);
    if (!Number.isFinite(position.x) || !Number.isFinite(position.y) || position.x < 0 || position.y < 0 || position.x > viewport.width || position.y > viewport.height) return;
    const rect = position.rect && validRect(position.rect) ? { x: position.rect.x, y: position.rect.y, width: position.rect.width, height: position.rect.height } : undefined;
    const feedback: ActionFeedback = { kind, phase: 'move', x: position.x, y: position.y, viewport: { width: viewport.width, height: viewport.height }, ...(rect ? { rect } : {}) };
    const shown = await this.wait(ctx, this.options.onAction(feedback));
    if (shown === false) return;
    const current = await verify(); this.pageResult(current); this.samePage(ctx);
    if (!Number.isFinite(current.x) || !Number.isFinite(current.y) || Math.abs(current.x - position.x) > .5 || Math.abs(current.y - position.y) > .5
      || rect && (!current.rect || Math.abs(current.rect.width - rect.width) > .5 || Math.abs(current.rect.height - rect.height) > .5))
      throw error('not_actionable', 'Target moved during visual feedback; inspect again before acting');
    await this.wait(ctx, this.options.ensureVisible()); this.samePage(ctx);
    await this.wait(ctx, this.options.onAction({ ...feedback, phase: 'dispatch' }));
  }
  private async viewport(ctx: Active): Promise<{ width: number; height: number; x: number; y: number; pageX: number; pageY: number }> {
    const metrics = await this.send(ctx, 'Page.getLayoutMetrics') as Json;
    const view = metrics.cssVisualViewport;
    if (!view || !Number.isFinite(view.clientWidth) || !Number.isFinite(view.clientHeight) || view.clientWidth <= 0 || view.clientHeight <= 0)
      throw error('transport_error', 'CSS viewport metrics unavailable');
    return { width: view.clientWidth, height: view.clientHeight, x: view.clientWidth / 2, y: view.clientHeight / 2,
      pageX: Number.isFinite(view.pageX) ? view.pageX : 0, pageY: Number.isFinite(view.pageY) ? view.pageY : 0 };
  }
  private async waitCondition(ctx: Active, condition: Extract<BrowserAction, { kind: 'wait' }>['condition']): Promise<DispatchResult> {
    ctx.allowNavigation = true;
    if (condition.kind === 'url') await this.permitUrl(ctx, condition.url);
    for (;;) {
      this.check(ctx); ctx.generation = this.generation;
      try {
        await this.checkCurrentUrl(ctx);
        let matched = condition.kind === 'url' && this.currentUrl === condition.url;
        if (condition.kind === 'element') matched = (await this.snapshotFor(ctx, condition.query)).nodes.length > 0;
        if (condition.kind === 'load') {
          const world = await this.ensureIsolatedWorld(ctx);
          const reply = await this.send(ctx, 'Runtime.evaluate', { expression: 'document.readyState', contextId: world.executionContextId, returnByValue: true }) as Json;
          this.samePage(ctx);
          if (reply.exceptionDetails) throw error('transport_error', 'Load state unavailable');
          matched = condition.state === 'load' ? reply.result?.value === 'complete' : ['interactive', 'complete'].includes(reply.result?.value);
        }
        if (matched) return { status: 'dispatched', observed: true, pageGeneration: this.generation };
      } catch (cause) {
        // Read-only condition polling may cross navigation. No action/ref is replayed.
        if (knownError(cause)?.code !== 'stale_ref') throw cause;
      }
      await this.wait(ctx, new Promise<void>(resolve => setTimeout(resolve, 50)));
    }
  }
  private async handleDialog(policy: BrowserCdpExecutor['dialogPolicy']): Promise<void> {
    let decided = false;
    const dismiss = () => { if (!decided) { decided = true; this.cleanupRemote('Page.handleJavaScriptDialog', { accept: false }); } };
    if (!policy) { dismiss(); return; }
    const timer = setTimeout(dismiss, 1000);
    try {
      await this.options.authorize('dialog'); await this.options.ensureVisible(); await this.options.authorize('dialog');
      if (decided) return;
      if (this.closed || this.stopped || policy.generation !== this.generation || policy.expiresAt <= this.now()) { dismiss(); return; }
      // A dialog handled during an action belongs to that action's uncertain-effects fence.
      const ctx = this.active;
      if (ctx) { this.check(ctx); ctx.sideEffects = true; }
      decided = true;
      try { await this.transport.send('Page.handleJavaScriptDialog', { accept: policy.response === 'accept', ...(policy.promptText !== undefined ? { promptText: policy.promptText } : {}) }); }
      catch {
        this.invalidate(); ctx?.controller.abort(error('outcome_unknown', 'Dialog response delivery is unconfirmed; never replay'));
      }
    } catch { dismiss(); }
    finally { clearTimeout(timer); }
  }
  private async permitUrl(ctx: Active, url: string): Promise<void> {
    if (!isBrowserUrl(url)) throw error('permission_denied', 'Target URL syntax or scheme is not allowed');
    if (!await this.wait(ctx, this.options.allowUrl(url))) throw error('permission_denied', 'Target URL is not allowed');
  }
  private samePage(ctx: Active): void {
    if (ctx.generation !== this.generation) throw error('stale_ref', 'Page changed during operation');
  }
  private pageResult(result: Json): void {
    if (result.error === 'stale_ref' || result.error === 'unsupported_frame' || result.error === 'not_actionable')
      throw Object.assign(error(result.error, 'Element precondition failed'),
        typeof result.reason === 'string' ? { reason: result.reason } : result.error === 'not_actionable' ? { reason: 'not_actionable' } : {});
  }
  private async call(ctx: Active, objectId: string, functionDeclaration: string, args: unknown[] = [], sideEffect = false): Promise<Json> {
    const reply = await this.send(ctx, 'Runtime.callFunctionOn', { objectId, functionDeclaration,
      arguments: args.map(value => ({ value })), returnByValue: true }, sideEffect) as Json;
    if (reply.exceptionDetails || !reply.result || typeof reply.result.value !== 'object' || !reply.result.value)
      throw error('not_actionable', 'Page inspection failed');
    return reply.result.value;
  }
  private async dispatchKey(ctx: Active, spec: KeySpec, keyboard?: ExecutorKeyboard): Promise<void> {
    if (keyboard) return this.sendNative(ctx, () => keyboard.key({ ...spec }));
    await this.send(ctx, 'Input.dispatchKeyEvent', { ...spec, type: 'keyDown' }, true);
    const { text: _text, ...up } = spec;
    await this.send(ctx, 'Input.dispatchKeyEvent', { ...up, type: 'keyUp' }, true);
  }
  private async insertText(ctx: Active, text: string, keyboard?: ExecutorKeyboard): Promise<void> {
    if (keyboard) return this.sendNative(ctx, () => keyboard.insertText(text));
    await this.send(ctx, 'Input.insertText', { text }, true);
  }
  /** A side effect through the host's keyboard: the same gates as a CDP side effect (send), then the call. */
  private async sendNative(ctx: Active, dispatch: () => void | Promise<void>): Promise<void> {
    await this.wait(ctx, this.options.authorize(ctx.operation));
    await this.wait(ctx, this.options.ensureVisible());
    await this.wait(ctx, this.options.authorize(ctx.operation));
    this.check(ctx);
    this.samePage(ctx);
    if (ctx.refExpiresAt !== undefined && ctx.refExpiresAt <= this.now())
      throw error('stale_ref', 'Snapshot expired before input dispatch');
    ctx.sideEffects = true;
    try { await this.wait(ctx, Promise.resolve().then(dispatch)); }
    catch (cause) {
      const failure = knownError(cause);
      if (failure) throw failure;
      throw error('transport_error', 'Host keyboard input failed');
    }
  }
  private cleanupRemote(method: string, params: Record<string, unknown>): void {
    try { void Promise.resolve(this.transport.send(method, params)).catch(() => {}); }
    catch { /* A synchronous adapter throw must not skip focus restoration. */ }
  }
  private resetFocusFor(ctx: Active): Promise<boolean> {
    return ctx.focusResetAttempt ??= this.resetFocusEmulation();
  }
  /** Restore only, bypassing all agent gates. Never rejects or starts concurrent reset commands. */
  private resetFocusEmulation(): Promise<boolean> {
    if (this.focusResetFlight) return this.focusResetFlight.wait;
    if (!this.focusEmulationDirty) return Promise.resolve(true);
    let resolveWait!: (success: boolean) => void;
    const wait = new Promise<boolean>(resolve => { resolveWait = resolve; });
    const flight: FocusResetFlight = { wait, pending: true, timedOut: false };
    // Reserve single-flight BEFORE transport.send: adapters may invoke stop synchronously.
    this.focusResetFlight = flight;
    const timer = setTimeout(() => {
      flight.timedOut = true;
      resolveWait(false);
      // Keep the unresolved transport tracked: a late reset must not race a later enable.
    }, FOCUS_RESET_TIMEOUT_MS);
    const settle = (success: boolean) => {
      flight.pending = false;
      clearTimeout(timer);
      if (this.focusResetFlight === flight) {
        this.focusResetFlight = undefined;
        // A timed-out attempt stays dirty even if a late acknowledgement arrives; require a
        // fresh, confirmed repair on the next run after this old transport command settles.
        if (success && !flight.timedOut) this.focusEmulationDirty = false;
      }
      resolveWait(success && !flight.timedOut);
    };
    try {
      const sent = this.transport.send('Emulation.setFocusEmulationEnabled', { enabled: false });
      void Promise.resolve(sent).then(() => settle(true), () => settle(false));
    } catch { settle(false); }
    return wait;
  }
  private async send(ctx: Active, method: string, params: Record<string, unknown> = {}, sideEffect = false): Promise<unknown> {
    await this.wait(ctx, this.options.authorize(ctx.operation));
    if (sideEffect || method === 'Page.captureScreenshot') {
      await this.wait(ctx, this.options.ensureVisible());
      await this.wait(ctx, this.options.authorize(ctx.operation));
    }
    this.check(ctx);
    if (!ctx.allowNavigation) this.samePage(ctx);
    if ((sideEffect || method === 'Page.captureScreenshot') && ctx.refExpiresAt !== undefined && ctx.refExpiresAt <= this.now())
      throw error('stale_ref', 'Snapshot expired before input dispatch');
    if (sideEffect) ctx.sideEffects = true; // Set BEFORE send: rejection can mean a lost acknowledgement.
    if (method === 'Emulation.setFocusEmulationEnabled' && params.enabled === true) {
      ctx.focusEmulationSent = true;
      this.focusEmulationDirty = true; // BEFORE dispatch, including a synchronous throw/lost ack.
    }
    try { return await this.wait(ctx, this.transport.send(method, params)); }
    catch (cause) {
      const failure = knownError(cause);
      if (failure) throw failure;
      if (ctx.operation === 'wait' && ctx.generation !== this.generation)
        throw error('stale_ref', 'Navigation replaced the context while observing a condition');
      throw error('transport_error', `CDP ${method} failed`);
    }
  }
  private check(ctx: Active): void {
    if (this.generationFailure) throw this.generationFailure;
    if (ctx.controller.signal.aborted) throw ctx.controller.signal.reason;
    if (this.closed) throw error('target_closed', 'Executor is closed');
    if (this.stopped) throw error('cancelled', 'Executor was stopped');
    if (this.now() >= ctx.deadline) throw error('deadline_exceeded', 'Command deadline expired');
  }
  private async wait<T>(ctx: Active, value: T | Promise<T>): Promise<T> {
    // A synchronous transport callback can abort the context and return a rejected promise.
    // Observe that promise before check() throws, avoiding an orphaned rejection on stop.
    const pendingValue = Promise.resolve(value);
    void pendingValue.catch(() => {});
    this.check(ctx);
    const signal = ctx.controller.signal;
    let onAbort: () => void = () => {};
    try {
      return await Promise.race([pendingValue, new Promise<never>((_resolve, reject) => {
        onAbort = () => reject(signal.reason);
        signal.addEventListener('abort', onAbort, { once: true });
        if (signal.aborted) onAbort();
      })]);
    } finally { signal.removeEventListener('abort', onAbort); }
  }
  private async run<T>(operation: ExecutorOperation, options: OperationOptions, body: (ctx: Active) => Promise<T>): Promise<T> {
    if (this.generationFailure) throw this.generationFailure;
    if (this.closed) throw error('target_closed', 'Executor is closed');
    if (this.stopped) throw error('cancelled', 'Executor was stopped');
    if (this.active) throw Object.assign(error('busy', 'One command per guest is allowed'), { reason: 'page_command_running' });
    const remaining = (options.deadline ?? (this.now() + (this.options.defaultTimeoutMs ?? 10_000))) - this.now();
    if (!Number.isFinite(remaining) || remaining <= 0) throw error('deadline_exceeded', 'Command deadline expired');
    if (options.signal?.aborted) throw error('cancelled', 'Command cancelled before dispatch');
    const ctx: Active = { operation, controller: new AbortController(), sideEffects: false, generation: this.generation, deadline: this.now() + remaining };
    this.active = ctx;
    const abort = () => ctx.controller.abort(error('cancelled', 'Command cancelled'));
    options.signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => ctx.controller.abort(error('deadline_exceeded', 'Command deadline expired')), Math.min(remaining, 2_147_483_647));
    try {
      // Restoration is serialized ahead of authorization and all ordinary work. Its short wait
      // is independent of this operation's deadline/abort; no agent input occurs during repair.
      if (!await this.resetFocusEmulation())
        throw error('transport_error', 'Focus-emulation cleanup is unresolved; release and detach the debugger');
      this.check(ctx);
      await this.wait(ctx, this.options.authorize(operation));
      const result = await body(ctx);
      this.check(ctx);
      return result;
    } catch (cause) {
      if (ctx.sideEffects) {
        this.invalidate();
        if (cause instanceof ProtocolError && cause.code === 'outcome_unknown') throw cause;
        throw error('outcome_unknown', 'Command may have had side effects; inspect before retrying and never replay automatically');
      }
      const failure = knownError(cause);
      if (failure) throw failure;
      throw error('transport_error', 'Browser operation failed');
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abort);
      if (this.active === ctx) this.active = undefined;
    }
  }
}

type KeySpec = { key: string; code: string; windowsVirtualKeyCode: number; text?: string; modifiers?: number };
/** Chromium's getFullAXTree order is not document order (a page's text nodes come after its
 * elements), so a flat cut-off list loses whole fields. Pre-order walk by childIds; nodes
 * outside the tree keep Chromium's order at the end. Without node ids, keep the input. */
export function documentOrder(nodes: Json[]): Json[] {
  if (!nodes.every(node => node && (typeof node.nodeId === 'string' || typeof node.nodeId === 'number'))) return nodes;
  const byId = new Map<string, Json>(nodes.map(node => [String(node.nodeId), node]));
  const out: Json[] = [], seen = new Set<string>();
  const visit = (root: Json) => {
    const stack = [root];
    while (stack.length) {
      const node = stack.pop()!, id = String(node.nodeId);
      if (seen.has(id)) continue;
      seen.add(id); out.push(node);
      const children = Array.isArray(node.childIds) ? node.childIds : [];
      for (let i = children.length - 1; i >= 0; i--) {
        const child = byId.get(String(children[i]));
        if (child && !seen.has(String(child.nodeId))) stack.push(child);
      }
    }
  };
  for (const node of nodes) if (node.parentId === undefined || !byId.has(String(node.parentId))) visit(node);
  for (const node of nodes) if (!seen.has(String(node.nodeId))) visit(node);
  return out;
}
function matchesQuery(node: Json, query: BrowserFindQuery): boolean {
  const match = (actual: string, expected: string) => query.exact ? actual === expected : actual.toLowerCase().includes(expected.toLowerCase());
  const name = String(node.name?.value ?? '');
  // Never search AX values: password-bearing controls are DOM-redacted separately.
  return 'role' in query ? String(node.role?.value ?? '') === query.role && (query.name === undefined || match(name, query.name)) : match(name, query.text);
}
function validRect(rect: Json): boolean {
  return ['x','y','width','height'].every(key => Number.isFinite(rect[key])) && rect.x >= 0 && rect.y >= 0 && rect.width > 0 && rect.height > 0;
}
function keySpec(key: string): KeySpec {
  const enter = browserEnterModifiers(key);
  if (enter !== undefined && (enter === 0 || enter === 8 || (enter & 6) !== 0))
    return { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', ...(enter && { modifiers: enter }) };
  const keys: Record<string, KeySpec> = {
    Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
    Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
    Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
    ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 },
    ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 },
    ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 },
    ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
  };
  if (!keys[key]) throw error('invalid_request', 'Unsupported key; I1 supports Enter, Tab, Backspace, Escape and arrow keys');
  return keys[key]!;
}

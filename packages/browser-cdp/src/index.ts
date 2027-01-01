import { BROWSER_ERROR_CODES, isBrowserUrl, MAX_FILL_TEXT_CODE_POINTS, MAX_SCREENSHOT_BASE64_LENGTH,
  MAX_SNAPSHOT_BYTES, MAX_SNAPSHOT_NODES, ProtocolError } from '@cutex-desktop/browser-protocol';
import { browserEnterModifiers, parseBrowserAction, parseBrowserFindQuery, DEFAULT_FIND_LIMIT, DEFAULT_SCROLL_AMOUNT, MAX_DIALOG_POLICY_MS } from '@cutex-desktop/browser-protocol';
import type { BrowserErrorCode, BrowserAction, BrowserActionReadback, BrowserFindQuery } from '@cutex-desktop/browser-protocol';
import type { BrowserActionEvidence } from '@cutex-desktop/browser-protocol';
import { ActionEvidence, controlState, permitsControlValue } from './evidence.js';
import { CONTROL_PRIVACY, FIELD_METADATA, READ_APPLIED_CONTROL } from './page-functions.js';
import { ARM_RECEIPT, CHECK_FOCUS, COMMIT_FACTS, FRAME_IDENTITY, INSPECT, SELECT_VALUE, SET_TEMPORAL_VALUE, SCROLL_INTO_VIEW, SELECT_OPTIONS, CHECKED_STATE, ARM_MOTION, EVIDENCE_FIELD_METADATA } from './page-functions.js';
import type { BrowserAccessibilityQuery, BrowserLocatorMatch, BrowserLocatorQuery } from '@cutex-desktop/browser-protocol';
import { verifyLocator, waitForLocator, type LocatorBinding, type LocatorWorld } from './locator.js';
import { imageDimensions } from './image.js';
import { ARM_DIALOG_POINTER, ClickDialog } from './click-dialog.js';
import type { BrowserClickDialog, BrowserClickDialogResult } from '@cutex-desktop/browser-protocol';
import { parseBrowserContentQuery, type BrowserContentQuery } from '@cutex-desktop/browser-protocol';
import { checkContentDocument, contentSource, READ_CONTENT, type ContentSource } from './content.js';
export type { ContentSource } from './content.js';
import { BROWSER_EDIT_KEYS, isBrowserLetter } from '@cutex-desktop/browser-protocol';
import { ARM_DOUBLE_CLICK, editKeySpec, RELEASE_OUTSIDE } from './edit-actions.js';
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
export type ExecutorOperation = 'read' | 'find' | BrowserAction['kind'] | 'navigate' | 'screenshot' | 'setFiles';
/** Optional main-process visual sink. Never contains refs, text, values or page objects. */
export interface ActionFeedback {
  kind: 'click' | 'hover' | 'type' | 'scroll'; phase: 'move' | 'dispatch';
  x: number; y: number; viewport: { width: number; height: number };
  rect?: { x: number; y: number; width: number; height: number };
}
export interface ExecutorOptions {
  /** Guest registry allocator, persistent across executor replacement/LRU reload/regrant. */
  nextPageGeneration(): number;
  /** The document generation already assigned by the host, if this binding is new to an existing page. */
  initialPageGeneration?: number;
  /** Check lease/permission; called before every CDP command, not just at operation entry. */
  authorize(operation: ExecutorOperation): void | Promise<void>;
  /** Pure preflight: host decides H2 visibility without focusing/restoring anything. */
  ensureVisible(): void | Promise<void>;
  /** A host with modal-blocked layout reads can recheck visibility without querying the page. */
  ensureDialogVisible?(): void | Promise<void>;
  /** Fixed host compatibility setup for engines that replace native prompt with a throwing stub. */
  preparePrompt?(): Promise<() => void>;
  /** Give this target a guest-local active focus state immediately before each input. */
  emulateFocusBeforeInput?: boolean;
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
export interface OperationOptions {
  signal?: AbortSignal; deadline?: number; verifyClick?: (target: CommitTarget) => boolean;
  actionEvidence?: boolean;
  onEvidence?: (facts: BrowserActionEvidence) => void;
  checkDialog?: () => void; onDialogReceipt?: (receipt: BrowserClickDialogResult) => void;
  /** Main-only, after registration and capability checks. Never taken from an action. */
  editActions?: boolean;
  checkInput?: () => void;
  /** Main-only identity for one negotiated file selection, from preflight through consent and transfer. */
  fileReservation?: object;
  /** Main-only attribution of an actual input. A failed preflight never calls this hook. */
  onInput?: () => void;
}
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
export interface BrowserSnapshot { pageGeneration: number; snapshotId: number; url: string; nodes: SnapshotNode[]; truncated: boolean; coverage?: { status: 'partial'; reason: 'embedded_frames' };
  match?: BrowserLocatorMatch }
/** Observed effect of a wheel scroll on the container that moved (or would have): CSS px moved
 * and whether it now sits at the edge in the requested direction (e.g. the bottom for `down`). */
export interface ScrollOutcome { dx: number; dy: number; atEdge: boolean }
export interface DispatchResult { status: 'dispatched'; observed?: true; pageGeneration: number; scroll?: ScrollOutcome; readback?: BrowserActionReadback;
  evidence?: BrowserActionEvidence;
  dialog?: BrowserClickDialogResult;
  navigation?: 'started' | 'same_document' | 'committed' }
const TEMPORAL_INPUT_TYPES = new Set(['date', 'time', 'datetime-local', 'month', 'week']);
const editableText = (text: string) => text.replace(/\r\n?/g, '\n');
/** Structural description of the element a click / press would act on. `null` = could not be read. */
export interface CommitTarget {
  backendNodeId?: number;
  ancestors?: CommitTarget[];
  box?: [number, number, number, number];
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
export interface FileInputTarget extends CommitTarget { backendNodeId: number; multiple: boolean }
/** Local only. Desktop main resolves authorized material and supplies its own private copies. */
export interface FileSelection {
  paths: string[];
  verify(target: FileInputTarget): boolean;
}
const FILE_INPUT = `function() {
  if (!this.isConnected) return {error:"stale_ref"};
  if (this.ownerDocument !== document) return {error:"unsupported_frame"};
  if (!(this instanceof HTMLInputElement) || this.type !== "file" || this.matches(":disabled")
    || this.hasAttribute("webkitdirectory")) return {error:"not_actionable"};
  return {multiple:this.multiple, count:this.files.length, formOwner:!!this.form, name:this.name.slice(0,120)};
}`;
/** At most this many form controls are inspected per describeCommit. */
export const COMMIT_FORM_CAP = 200;
type Ref = { backendNodeId: number; contentNodeId?: number; generation: number; expiresAt: number; frameId: string; unsupported: boolean; protected?: boolean; locator?: LocatorBinding };
type FileReservation = {
  ref: string; entry: Ref; deadline: number; signal: AbortSignal; target: FileInputTarget;
};
// The key belongs to one command, even if a debugger or grant is replaced.
// A null value is spent or in flight. Never retain the executor or the file paths.
const fileReservations = new WeakMap<object, FileReservation | null>();
export const MAX_FILE_RESERVATION_MS = 225_000;
type Active = { operation: ExecutorOperation; controller: AbortController; sideEffects: boolean; generation: number; deadline: number; refExpiresAt?: number; focusEmulationSent?: boolean; focusResetAttempt?: Promise<boolean>; allowNavigation?: boolean;
  evidence?: ActionEvidence; protected?: boolean;
  locatorRef?: Ref;
  clickDialog?: ClickDialog;
  pointerBinding?: { name: string; executionContextId: number };
  releasePointer?: () => void;
  clickReceived?: boolean;
  checkInput?: () => void; releaseInput?: () => void; releasingOutside?: boolean;
  onInput?: () => void;
  navigation?: DispatchResult['navigation']; onClickNavigation?: () => void };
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
  private dialogSequence = 0;
  private readonly unsubscribe: (() => void)[];
  private readonly now: () => number;

  constructor(private readonly transport: CdpTransport, private readonly options: ExecutorOptions) {
    this.now = options.now ?? Date.now;
    // No time/counter/Math.random fallback: capability refs need an independent crypto namespace.
    try {
      this.refNamespace = Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),
        byte => byte.toString(16).padStart(2, '0')).join('');
    } catch { throw error('transport_error', 'Cryptographic ref namespace is unavailable'); }
    const initialGeneration = options.initialPageGeneration;
    if (initialGeneration !== undefined && Number.isSafeInteger(initialGeneration) && initialGeneration > 0) this.generation = initialGeneration;
    else this.allocateGeneration();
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
  /** Independent observation: no AX rebuild and no change to existing refs or their expiry. */
  async readContent(query: BrowserContentQuery, options: OperationOptions = {}): Promise<ContentSource> {
    const { format, within, scope, heading, cursor } = parseBrowserContentQuery(query);
    return this.run('read', options, async ctx => {
      await this.initialize(ctx);
      await this.checkCurrentUrl(ctx);
      checkContentDocument(this.currentUrl);
      const inspect = async (objectId?: string) => {
        const target = objectId ? { objectId } : { executionContextId: (await this.ensureIsolatedWorld(ctx)).executionContextId };
        const reply = await this.send(ctx, 'Runtime.callFunctionOn', {
          ...target, functionDeclaration: READ_CONTENT, returnByValue: true,
          arguments: [format, within ? 'within' : scope ?? 'main', heading ?? null].map(value => ({ value })),
        }) as Json;
        this.samePage(ctx);
        if (reply.exceptionDetails || !reply.result?.value || typeof reply.result.value !== 'object')
          throw error('transport_error', 'Could not inspect visible content');
        return reply.result.value;
      };
      const value = within ? await this.withRef(ctx, within, inspect, 'content') : await inspect();
      this.samePage(ctx);
      if (ctx.refExpiresAt !== undefined && ctx.refExpiresAt <= this.now()) throw error('stale_ref', 'Content ref expired');
      return contentSource(value, this.generation, ++this.snapshot, cursor !== undefined);
    });
  }
  async find(query: BrowserFindQuery, options: OperationOptions = {}): Promise<BrowserSnapshot> {
    const parsed = parseBrowserFindQuery(query);
    if ('locator' in parsed) {
      const fixed = structuredClone(parsed);
      return this.run('find', options, ctx => this.findLocator(ctx, fixed));
    }
    return this.run('find', options, ctx => this.snapshotFor(ctx, parsed));
  }
  private async locatorWorld(ctx: Active): Promise<LocatorWorld> {
    const { frameId, executionContextId } = await this.ensureIsolatedWorld(ctx);
    return { frameId, executionContextId, group: `locator-${this.refNamespace}`,
      includeState: ctx.operation === 'find' && !!ctx.evidence,
      send: (method, params, scroll) => this.send(ctx, method, params, scroll) as Promise<Json>,
      release: objectGroup => this.cleanupRemote('Runtime.releaseObjectGroup', { objectGroup }) };
  }
  private async findLocator(ctx: Active, query: BrowserLocatorQuery): Promise<BrowserSnapshot> {
    this.refs.clear();
    const snapshotId = ++this.snapshot, start = this.now();
    // A scoped timeout interrupts even a stalled CDP call. Leave time to check the lease,
    // serialize the last observation and return it before the relay's absolute deadline.
    const deadline = Math.min(ctx.deadline - 50, start + (query.timeoutMs ?? (query.state ? 2000 : 8000)));
    const scope = { ...ctx, deadline, controller: new AbortController() };
    const abort = () => scope.controller.abort(ctx.controller.signal.reason);
    ctx.controller.signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => scope.controller.abort(error('deadline_exceeded', 'Locator timed out')), Math.max(0, deadline - this.now()));
    try {
      await this.initialize(scope);
      ctx.generation = scope.generation;
      await this.checkCurrentUrl(scope);
      const { match, nodes, frames, binding } = await waitForLocator(() => this.locatorWorld(scope), query,
        start, deadline, this.now, ms => this.wait(ctx, new Promise<void>(resolve => setTimeout(resolve, ms))));
      await this.wait(ctx, this.options.authorize('find'));
      this.samePage(ctx);
      const snapshot: BrowserSnapshot = { pageGeneration: this.generation, snapshotId, url: this.currentUrl, match,
        nodes: nodes.map((node, i) => ({ ...node, ref: `${this.refNamespace}-g${this.generation}s${snapshotId}n${i}` })),
        // Locator coverage is independent of a display name shortened after matching.
        truncated: match.reason === 'limit',
        ...(frames && { coverage: { status: 'partial', reason: 'embedded_frames' } }) };
      if (serializedBytes(snapshot) > MAX_SNAPSHOT_BYTES) throw error('message_too_large', 'Locator exceeded snapshot budget');
      if (binding) this.refs.set(snapshot.nodes[0]!.ref, { ...binding, generation: this.generation,
        expiresAt: this.now() + (this.options.snapshotTtlMs ?? 30_000), frameId: this.rootFrame, unsupported: false });
      return snapshot;
    } finally {
      clearTimeout(timer);
      ctx.controller.signal.removeEventListener('abort', abort);
    }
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
  private async inspectControl(ctx: Active, backendNodeId: number, fragment = false): Promise<Json> {
    const world = await this.ensureIsolatedWorld(ctx);
    const node = await this.send(ctx, 'DOM.resolveNode', { backendNodeId, executionContextId: world.executionContextId }) as Json;
    const objectId = node.object?.objectId;
    if (!objectId) return {};
    try {
      const args = fragment ? [!!ctx.evidence, true] : ctx.evidence ? [true] : [];
      const check = await this.call(ctx, objectId, CONTROL_PRIVACY, args);
      this.samePage(ctx);
      return check;
    } finally { this.cleanupRemote('Runtime.releaseObject', { objectId }); }
  }
  private async snapshotFor(ctx: Active, query?: BrowserAccessibilityQuery): Promise<BrowserSnapshot> {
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
        nodes, truncated: false,
        ...(result.nodes.some((node: Json) => /iframe/i.test(String(node.role?.value ?? '')) || typeof node.frameId === 'string' && node.frameId !== this.rootFrame)
          ? { coverage: { status: 'partial', reason: 'embedded_frames' } as const } : {}) };
      // Reserve the longer boolean spelling (false) and the full serialized metadata, including URL.
      let byteLength = serializedBytes(snapshot);
      if (byteLength > MAX_SNAPSHOT_BYTES) throw error('message_too_large', 'Snapshot metadata exceeds the output budget');
      let inspected = 0, images = 0, stateChecks = 0;
      // AX names describe the node itself. Group names must not suppress public prose
      // or mark unrelated fields private. Semantic ancestry is checked in the DOM.
      const hidden = new Set<string>();
      const editable = new Set<string>(), separate = new Set<string>();
      const ordered = documentOrder(result.nodes);
      const containsField = editorFieldAncestors(ordered);
      const fieldPattern = ctx.evidence ? EVIDENCE_FIELD_METADATA : FIELD_METADATA;
      // Nearest element of each AX node (itself, or its closest element ancestor) and that
      // element's accessible name: a text ref acts on its element, and a link's own label
      // text is not repeated after it.
      const element = new Map<string, { backendNodeId: number; name: string }>();
      for (const original of ordered) {
        let node = original;
        const parent = node.parentId === undefined ? undefined : element.get(String(node.parentId));
        const axRole = String(node.role?.value ?? '');
        if (node.parentId !== undefined && hidden.has(String(node.parentId))) {
          // A rich editor can repeat its value in nested link/heading names as well as text.
          if (node.nodeId !== undefined) hidden.add(String(node.nodeId));
          continue;
        }
        const text = axRole === 'StaticText' || axRole === 'InlineTextBox' || axRole === 'LineBreak';
        const hasValue = node.value?.value !== undefined;
        const properties = Array.isArray(node.properties) ? node.properties : [];
        // Chromium propagates editable:richtext to paragraphs and StaticText, which
        // normally have no AX value. Their host, not every paragraph, owns the check.
        const inheritsEdit = node.parentId !== undefined && editable.has(String(node.parentId));
        const editableNode = properties.some((p: Json) => p?.name === 'editable' && [true, 'plaintext', 'richtext'].includes(p.value?.value));
        const editor = /^(textbox|searchbox)$/i.test(axRole) || editableNode && !inheritsEdit && !text;
        if (node.nodeId !== undefined && (editor || editableNode)) editable.add(String(node.nodeId));
        const fragment = node.parentId !== undefined && separate.has(String(node.parentId));
        const verifyTree = fragment || editor && (editableNode || node.childIds?.length > 0);
        const isControl = hasValue || editor || /^(checkbox|radio|switch|listbox|spinbutton|combobox)$/i.test(axRole);
        const name = String(node.name?.value ?? '');
        let protect = /password/i.test(axRole) || node.protected === true ||
          properties.some((p: Json) => p?.name === 'protected' && p.value?.value === true) ||
          isControl && fieldPattern.test(name);
        // An AX leaf without an editor check must not authorize stray descendants
        // in a partial tree whose parentId and childIds disagree.
        if (node.nodeId !== undefined && (protect || editor && !verifyTree || (hasValue || verifyTree) &&
          (node.ignored || !Number.isInteger(node.backendDOMNodeId)))) hidden.add(String(node.nodeId));
        if (fragment && (protect || node.ignored)) continue;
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
        const match = !query || matchesQuery(node, query);
        // Also check ancestors of text hits. Chromium can repeat editable values as AX text.
        if (!verifyTree && !match && (!hasValue || !node.childIds?.length)) continue;
        // A read lists what a person sees: nameless wrappers and a link's repeated label say
        // nothing and only spend the budget (their text stays, in document order).
        const label = String(node.name?.value ?? '').trim();
        const wrapper = node.role?.value === 'generic' || node.role?.value === 'none';
        const omit = !query && !hasValue && (!label && (text || wrapper)
          || text && parent && parent.name.trim() === label);
        if (omit && !verifyTree) continue;
        if (nodes.length >= (query?.limit ?? (query ? DEFAULT_FIND_LIMIT : MAX_SNAPSHOT_NODES))) { snapshot.truncated = true; break; }
        // AX roles do not establish privacy: <input list> is a combobox, number
        // inputs are spinbuttons, and custom controls may report other roles.
        // Every value needs the same bounded, fail-closed DOM check.
        const state = ctx.evidence ? controlState(node.properties) : {};
        if (hasValue || verifyTree || ctx.evidence && /^(checkbox|radio|textbox|searchbox|combobox|spinbutton|switch|listbox|button)$/i.test(axRole)) {
          let safe = false, split = false;
          if (hasValue ? inspected++ < 256 : stateChecks++ < 64) {
            try {
              if (hasValue) {
                const described = await this.send(ctx, 'DOM.describeNode', { backendNodeId: node.backendDOMNodeId, depth: 0 }) as Json;
                this.samePage(ctx);
                safe = permitsControlValue(described.node, !!ctx.evidence);
              }
              // describeNode cannot see data-sensitive on a host or assigned slot.
              // Legacy reads also need this proof before releasing a candidate value.
              if (ctx.evidence || verifyTree || !protect && node.parentId !== undefined && safe) {
                const control = await this.inspectControl(ctx, node.backendDOMNodeId, fragment && !isControl);
                safe = (!hasValue || safe) && control.safe === true &&
                  (control.separate === undefined || typeof control.separate === 'boolean');
                split = control.separate === true || verifyTree && containsField.has(String(node.nodeId));
                if (ctx.evidence && typeof control.disabled === 'boolean') state.disabled ??= control.disabled;
                if (ctx.evidence && typeof control.editable === 'boolean') state.editable = control.editable && !state.disabled;
              }
            } catch (cause) {
              safe = false;
              // DOM disappearance/protocol errors redact. Cancellation, revocation, timeout,
              // navigation and detach are operation failures, not privacy fallbacks.
              if (!['transport_error', 'not_actionable'].includes(knownError(cause)?.code ?? '') || this.closed) throw cause;
              this.check(ctx); this.samePage(ctx);
            }
          }
          if (protect || !safe || split) {
            const isolateChildren = split && !protect && safe;
            protect = true;
            if (node.nodeId !== undefined && (hasValue || verifyTree))
              (isolateChildren ? separate : hidden).add(String(node.nodeId));
            // Even a link's name or URL can contain text from a private descendant.
            if (fragment) continue;
            // A custom control can also echo the protected value in its AX name.
            // Filter that name before projecting the node or accepting a text hit.
            const value = String(node.value?.value ?? '');
            const fromContents = Array.isArray(node.name?.sources) &&
              node.name.sources.some((source: Json) => source?.type === 'contents' && !source.superseded);
            const echo = value !== '' && name.includes(value) ||
              verifyTree && (fromContents || split && name !== '' && value.includes(name));
            node = { ...node, value: undefined, ...(echo && { name: { value: '' } }) };
            if (echo && query && !matchesQuery(node, query)) continue;
          }
        }
        if (omit || !match) continue;
        const frameId = typeof node.frameId === 'string' ? node.frameId : this.rootFrame;
        const role = String(node.role?.value ?? '');
        const ref = `${this.refNamespace}-g${this.generation}s${snapshotId}n${nodes.length}`;
        const outputNode = snapshotNode(ref, node);
        Object.assign(outputNode, state);
        const addition = serializedBytes(outputNode) + (nodes.length ? 1 : 0);
        if (byteLength + addition > MAX_SNAPSHOT_BYTES) { snapshot.truncated = true; break; }
        byteLength += addition;
        if (outputNode.truncated) snapshot.truncated = true;
        this.refs.set(ref, {
          // Text is not an element: its ref acts on (and shoots) the element that holds it.
          backendNodeId: text && parent ? parent.backendNodeId : node.backendDOMNodeId, generation: this.generation,
          // A local read of StaticText must never expand to siblings in its click target.
          ...(text && { contentNodeId: node.backendDOMNodeId }),
          expiresAt: this.now() + (this.options.snapshotTtlMs ?? 30_000), frameId,
          unsupported: frameId !== this.rootFrame || /iframe/i.test(role), protected: protect || fragment && text,
        });
        nodes.push(outputNode);
      }
      return snapshot;
  }

  async action(action: BrowserAction, options: OperationOptions = {}): Promise<DispatchResult> {
    const input = parseBrowserAction(action);
    if (input.kind === 'click' || input.kind === 'dblclick' || input.kind === 'fill' || input.kind === 'press')
      return this.actOnRef(input.ref, input.kind, input.kind === 'fill' ? input.text : input.kind === 'press' ? input.key : '', options,
        input.kind === 'click' && input.dialog ? { ...input.dialog } : undefined);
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
          const result = await this.call(ctx, objectId, SELECT_OPTIONS, [input.by, input.values, true, ...(ctx.evidence ? [true] : [])], true); this.pageResult(result);
          const sample = ctx.evidence ? await this.call(ctx, objectId, READ_APPLIED_CONTROL, ['select']) : result;
          const hidden = !!(ctx.protected || position.sensitive || result.sensitive || sample.sensitive);
          const actual = sample.connected !== false && Array.isArray(sample.values) ? sample.values : undefined;
          const verified = actual !== undefined && result.connected !== false && result.sameOptions !== false && Array.isArray(result.expected)
            && JSON.stringify([...actual].sort()) === JSON.stringify([...result.expected].sort());
          ctx.evidence?.compare(result.before, actual, hidden, actual === undefined ? undefined : verified);
          if (!verified)
            throw error('outcome_unknown', 'Select state was not observed; never replay');
          if (!hidden) readback = actual;
        } else {
          const position: Json = input.kind === 'scroll' && !input.ref ? await this.viewport(ctx)
            : await this.call(ctx, objectId, INSPECT, [input.kind]);
          this.pageResult(position);
          if (input.kind !== 'check' && input.kind !== 'uncheck' || position.checked !== (input.kind === 'check'))
            await this.actionFeedback(ctx, input.kind === 'hover' ? 'hover' : input.kind === 'scroll' ? 'scroll' : 'click', position,
              () => input.kind === 'scroll' && !input.ref ? this.viewport(ctx) : this.call(ctx, objectId, INSPECT, [input.kind]));
          if (input.kind === 'check' || input.kind === 'uncheck') {
            const desired = input.kind === 'check';
            readback = await this.setChecked(ctx, objectId, position, desired);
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
              if (reading.seen === true) ctx.evidence?.record('trustedEvent');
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

  async act(ref: string, action: 'click' | 'dblclick' | 'fill' | 'press', value = '', options: OperationOptions = {}): Promise<DispatchResult> {
    return this.actOnRef(ref, action, value, options);
  }

  private async actOnRef(ref: string, action: 'click' | 'dblclick' | 'fill' | 'press', value: string, options: OperationOptions,
    dialog?: BrowserClickDialog): Promise<DispatchResult> {
    return this.run(action, options, async ctx => {
      if (!['click', 'dblclick', 'fill', 'press'].includes(action)) throw error('invalid_request', 'Unsupported action');
      const edits = options.editActions === true;
      if (action === 'dblclick' && !edits) throw error('unsupported_operation', 'Double-click requires browser-edit-actions-v1');
      if (typeof value !== 'string' || exceedsCodePointLimit(value, MAX_FILL_TEXT_CODE_POINTS))
        throw error('invalid_request', 'Invalid action value');
      const letter = action === 'press' && edits && isBrowserLetter(value);
      const key = action === 'press' && !letter ? keySpec(value, edits) : undefined;
      const editable = letter || key?.code === 'KeyA' || key?.code === 'Delete';
      const inspectArgs = editable ? [action, 'editable'] : [action];
      const entry = this.refs.get(ref);
      if (!entry || entry.generation !== this.generation || entry.expiresAt <= this.now())
        throw error('stale_ref', 'Read a new snapshot before acting');
      if (entry.unsupported) throw error('unsupported_frame', 'Iframe actions are not implemented');
      if (entry.locator?.fileOnly) throw error('stale_ref', 'This hidden control is only available to file selection');
      ctx.refExpiresAt = entry.expiresAt;
      ctx.protected = entry.protected;
      if (entry.locator) ctx.locatorRef = entry;
      await this.checkCurrentUrl(ctx);
      await this.wait(ctx, this.options.ensureVisible());
      this.samePage(ctx);
      let objectId: string | undefined;
      let receiptId: string | undefined;
      let mainWindowId: string | undefined;
      let keyboard: ExecutorKeyboard | undefined;
      let restorePrompt: (() => void) | undefined;
      let pointerObserver: string | undefined;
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
        // An unexpected prompt must also be observable so it disarms a confirm/alert.
        if (dialog && this.options.preparePrompt) {
          options.checkDialog?.();
          await this.wait(ctx, this.options.authorize('click'));
          await this.wait(ctx, this.options.ensureVisible());
          await this.wait(ctx, this.options.authorize('click'));
          this.check(ctx); this.samePage(ctx); options.checkDialog?.();
          const preparing = this.options.preparePrompt();
          try { restorePrompt = await this.wait(ctx, preparing); }
          catch (cause) { void preparing.then(restore => restore()).catch(() => {}); throw cause; }
        }
        const inspect = async () => {
          const result = await this.call(ctx, objectId!, INSPECT, inspectArgs);
          this.pageResult(result);
          // INSPECT only reports a fill kind for press after checking 'editable'.
          // Fail closed if a ref adapter drops that second argument when adding its own flags.
          if (editable && !result.fillKind)
            throw Object.assign(error('not_actionable', 'Expected a writable editor'), { reason: 'not_editable' });
          return result;
        };
        const position = await inspect();
        this.samePage(ctx);
        const shiftEnter = key?.key === 'Enter' && key.modifiers === 8;
        if (shiftEnter && !position.multiline)
          throw Object.assign(error('not_actionable', 'Shift+Enter requires a multiline editor'), { reason: 'multiline_required' });
        if (action === 'fill' && position.fillKind === 'number') {
          value = value.trim();
          if (value && (!Number.isFinite(Number(value)) || !/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)))
            throw Object.assign(error('invalid_request', 'Numeric fill requires a finite HTML number'), { reason: 'invalid_numeric_value' });
        }
        await this.actionFeedback(ctx, action === 'click' || action === 'dblclick' ? 'click' : 'type', position, inspect);
        if (entry.locator) {
          // Resolve before the final click classification, never between approval
          // verification and dispatch or between a down and its matching up.
          await verifyLocator(await this.locatorWorld(ctx), entry.locator, entry.backendNodeId);
          const current = await inspect();
          if (position.x !== current.x || position.y !== current.y)
            throw error('stale_ref', 'Locator moved before input');
        }
        if (action === 'fill' && TEMPORAL_INPUT_TYPES.has(position.fillKind)) {
          const args = [position.fillKind, value];
          this.pageResult(await this.call(ctx, objectId, SET_TEMPORAL_VALUE, [...args, false]));
          const reading = await this.call(ctx, objectId, SET_TEMPORAL_VALUE, [...args, true, ...(ctx.evidence ? [true] : [])], true);
          this.pageResult(reading);
          const sample = ctx.evidence ? await this.call(ctx, objectId, READ_APPLIED_CONTROL, [position.fillKind]) : reading;
          const hidden = !!(ctx.protected || position.sensitive || reading.sensitive || sample.sensitive);
          const actual = sample.connected === false ? undefined : sample.value;
          const verified = actual === value && reading.reason !== 'temporal_value_rolled_back';
          ctx.evidence?.compare(reading.before, actual, hidden, actual === undefined ? undefined : verified);
          if (reading.reason === 'temporal_value_rolled_back')
            throw error('outcome_unknown', 'Rejected value; the original field value was restored. Observe the page before retrying.');
          if (!verified) throw error('outcome_unknown', 'Temporal control value was not verified');
          return { status: 'dispatched', observed: true, pageGeneration: this.generation,
            ...(!hidden && { readback: actual }) };
        }
        const receipt = await this.send(ctx, 'Runtime.callFunctionOn', {
          objectId, functionDeclaration: action === 'dblclick' ? ARM_DOUBLE_CLICK : ARM_RECEIPT,
          arguments: action === 'dblclick' ? [{ value: position.x }, { value: position.y }]
            : [{ value: letter ? 'letter' : action }, { value: letter ? value : key?.key ?? '' },
              ...(key?.code === 'KeyA' || ctx.evidence ? [{ value: key?.code === 'KeyA' ? key.modifiers : 0 }] : []),
              ...(ctx.evidence ? [{ value: true }] : [])], returnByValue: false,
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
        if (action === 'dblclick') {
          await this.doubleClick(ctx, objectId, receiptId, { x: position.x, y: position.y }, options.verifyClick);
        } else if (action === 'click') {
          if (dialog) {
            const name = 'cutexDialog' + globalThis.crypto.randomUUID().replaceAll('-', '');
            ctx.pointerBinding = { name, executionContextId: world.executionContextId };
            await this.send(ctx, 'Runtime.addBinding', ctx.pointerBinding);
            const observer = await this.send(ctx, 'Runtime.callFunctionOn', {
              objectId, functionDeclaration: ARM_DIALOG_POINTER, returnByValue: false,
              arguments: [name, position.x, position.y].map(value => ({ value })),
            }) as Json;
            pointerObserver = observer.result?.objectId;
            if (!pointerObserver || observer.exceptionDetails) throw error('unsupported_operation', 'Cannot observe dialog trigger');
          }
          if (options.verifyClick) {
            const current = await this.clickTarget(ctx, objectId, { x: position.x, y: position.y });
            if (!options.verifyClick(current)) throw error('not_actionable', 'Click target changed before dispatch');
          }
          try {
            await this.send(ctx, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: position.x, y: position.y,
              button: 'left', buttons: 1, clickCount: 1 }, true, undefined, () => {
              if (dialog) {
                options.checkDialog?.();
                this.check(ctx); this.samePage(ctx);
                // A bound response supersedes any older next-dialog policy at dispatch only.
                ctx.clickDialog = this.bindDialog(ctx, dialog, options);
                this.dialogPolicy = undefined;
                ctx.releasePointer = () => {
                  ctx.releasePointer = undefined;
                  if (!this.closed && ctx.generation === this.generation)
                    this.cleanupRemote('Input.dispatchMouseEvent', { type: 'mouseReleased', x: -1, y: -1,
                      button: 'left', buttons: 0, clickCount: 0 });
                };
              }
            });
            await this.send(ctx, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: position.x, y: position.y,
              button: 'left', buttons: 0, clickCount: 1 }, true, undefined, () => {
              if (dialog) options.checkDialog?.();
              ctx.releasePointer = undefined;
            });
          } finally {
            // Cancellation or a lost press ack must not leave the button down. Never
            // click the target, repeat a sent release, or send input to a successor page.
            ctx.releasePointer?.();
          }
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
          } else {
            const verify = edits ? async () => {
              if (key?.code === 'Space' && options.verifyClick) {
                const current = await this.spaceTarget(ctx, objectId!, entry.backendNodeId);
                if (!options.verifyClick(current)) throw error('not_actionable', 'Space target changed before dispatch');
              }
              await inspect();
              if (!(await this.call(ctx, objectId!, CHECK_FOCUS)).focused)
                throw error('not_actionable', 'Focus changed before input');
            } : undefined;
            if (letter) await this.insertText(ctx, value, keyboard, verify);
            else await this.dispatchKey(ctx, key!, keyboard, verify);
          }
        }
        // Only a completed press + release can reach this point. A navigation
        // before release still fails samePage(), and a lost input ack stays unknown.
        if (action === 'click' || action === 'dblclick') {
          const receipt = await this.clickReceipt(ctx, receiptId);
          if (!ctx.clickDialog) return receipt;
          ctx.clickReceived = true;
          const dialog = await this.wait(ctx, ctx.clickDialog.result);
          return { ...receipt, pageGeneration: this.pageGeneration, ...(ctx.navigation && { navigation: ctx.navigation }), dialog };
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
          if (observed.seen === true) ctx.evidence?.record('trustedEvent');
          await this.wait(ctx, new Promise<void>(resolve => setTimeout(resolve, NATIVE_RECEIPT_POLL_MS)));
          observed = await this.call(ctx, receiptId, 'function() { return this.read(); }');
        }
        if (observed.seen === true) ctx.evidence?.record('trustedEvent');
        const hidden = !!(ctx.protected || position.sensitive || observed.sensitive || position.fillKind === 'password');
        const live = observed.connected !== false && observed.value !== undefined;
        const actual = readback(observed.value);
        // Keep the established contenteditable trailing-newline tolerance for readback.
        // Only an exact value after newline normalization establishes verified:true.
        const exact = isEditingHost && typeof observed.value === 'string' ? editableText(observed.value) : observed.value;
        const verified = action === 'fill' && live && (exact === expected || !matchesFill(actual))
          ? observed.seen === true && exact === expected : undefined;
        if (action === 'fill' || observed.before !== undefined || observed.sensitive)
          ctx.evidence?.compare(observed.before, live ? observed.value : undefined, hidden, verified);
        if (shiftEnter && observed.connected === false)
          throw error('outcome_unknown', 'The editor disappeared after Shift+Enter. Observe before continuing.');
        if (observed.seen !== true || (action === 'fill' && (!matchesFill(actual) || observed.connected === false)))
          throw error('outcome_unknown', 'CDP acknowledged input but the expected page receipt was not observed; do not replay');
        return { status: 'dispatched', observed: true, pageGeneration: this.generation,
          ...(action === 'fill' && typeof actual === 'string' && !hidden && { readback: actual }) };
      } finally {
        // Cleanup is non-blocking: stop/deadline must not wait on a broken transport.
        ctx.clickDialog?.end('trigger_failed');
        const settled = ctx.clickDialog?.settled;
        if (settled) {
          try { options.onDialogReceipt?.(settled); } catch { /* A receipt observer cannot change delivery or cleanup. */ }
        }
        if (ctx.pointerBinding) this.cleanupRemote('Runtime.removeBinding', { name: ctx.pointerBinding.name });
        if (pointerObserver) {
          this.cleanupRemote('Runtime.callFunctionOn', { objectId: pointerObserver, functionDeclaration: 'function() { this.cleanup(); }' });
          this.cleanupRemote('Runtime.releaseObject', { objectId: pointerObserver });
        }
        try { restorePrompt?.(); } catch { /* Always release the isolated input observers as well. */ }
        ctx.releaseInput?.();
        if (receiptId) {
          this.cleanupRemote('Runtime.callFunctionOn', { objectId: receiptId,
            functionDeclaration: ctx.releasingOutside ? 'function() { this.cleanup(true); }' : 'function() { this.cleanup(); }' });
          this.cleanupRemote('Runtime.releaseObject', { objectId: receiptId });
        }
        if (objectId) this.cleanupRemote('Runtime.releaseObject', { objectId });
        if (mainWindowId) this.cleanupRemote('Runtime.releaseObject', { objectId: mainWindowId });
      }
    });
  }

  /**
   * Read-only description of the element a click / press would act on: the hit control for a
   * click or the focused reference for a press. No input, focus or
   * visibility change. Null for other actions. Throws what action() would for an invalid action,
   * unsupported key, stale ref or unsupported frame; unreadable facts are null fields instead.
   */
  async describeCommit(action: BrowserAction, options: OperationOptions = {}): Promise<CommitTarget | null> {
    const input = parseBrowserAction(action);
    if (input.kind !== 'click' && input.kind !== 'dblclick' && input.kind !== 'press') return null;
    if (input.kind === 'dblclick' && !options.editActions) throw error('unsupported_operation', 'Double-click requires browser-edit-actions-v1');
    if (input.kind === 'press') validatePressKey(input.key, options.editActions);
    return this.run('read', options, async ctx => {
      const entry = this.refs.get(input.ref);
      if (!entry || entry.generation !== this.generation || entry.expiresAt <= this.now())
        throw error('stale_ref', 'Read a new snapshot before acting');
      if (entry.unsupported) throw error('unsupported_frame', 'Iframe actions are not implemented');
      await this.checkCurrentUrl(ctx);
      return this.withRef(ctx, input.ref, objectId => input.kind !== 'press' ? this.clickTarget(ctx, objectId, undefined, input.kind === 'dblclick')
        : input.key === 'Space' ? this.spaceTarget(ctx, objectId, entry.backendNodeId)
        : this.describeNode(ctx, objectId, entry.backendNodeId));
    });
  }

  private async spaceTarget(ctx: Active, objectId: string, backendNodeId: number): Promise<CommitTarget> {
    return { ...await this.describeNode(ctx, objectId, backendNodeId, true), backendNodeId };
  }

  private async doubleClick(ctx: Active, objectId: string, receiptId: string, point: { x: number; y: number },
    verify?: OperationOptions['verifyClick']): Promise<void> {
    let firstTarget: string | undefined;
    for (const clickCount of [1, 2]) {
      const check = async () => {
        // A first click can change the locator without changing the hit node's
        // geometry or accessible name. Never rebind or repeat the first pair.
        if (clickCount === 2 && ctx.locatorRef?.locator)
          await verifyLocator(await this.locatorWorld(ctx), ctx.locatorRef.locator, ctx.locatorRef.backendNodeId);
        const current = await this.clickTarget(ctx, objectId, point);
        if (!current.tag || verify && !verify(current))
          throw error('not_actionable', 'Double-click target is unavailable or changed');
        const facts = JSON.stringify(current);
        if (clickCount === 1) firstTarget = facts;
        else if (facts !== firstTarget || !(await this.call(ctx, receiptId, 'function() { return this.read(); }')).first)
          throw error('outcome_unknown', 'First click unconfirmed or target changed; second click withheld');
      };
      const mouse = { ...point, button: 'left', clickCount };
      await this.send(ctx, 'Input.dispatchMouseEvent', { ...mouse, type: 'mousePressed', buttons: 1 }, true, check);
      await this.send(ctx, 'Input.dispatchMouseEvent', { ...mouse, type: 'mouseReleased', buttons: 0 }, true);
      if (clickCount === 1) this.samePage(ctx);
    }
  }

  private async clickTarget(ctx: Active, refId: string, expected?: { x: number; y: number }, doubleClick = ctx.operation === 'dblclick'): Promise<CommitTarget> {
    const result = await this.send(ctx, 'Runtime.callFunctionOn', {
      objectId: refId, functionDeclaration: INSPECT, returnByValue: false,
      arguments: [{ value: 'commit' }, { value: expected ?? null }, ...(ctx.locatorRef ? [{ value: true }] : [])],
    }) as Json;
    const objectId = result.result?.objectId;
    if (!objectId || result.exceptionDetails) {
      throw error('not_actionable', 'Cannot identify click target');
    }
    try {
      if (result.result.subtype !== 'node') {
        this.pageResult(await this.call(ctx, objectId, 'function() { return this; }'));
        throw error('not_actionable', 'Click target is unavailable');
      }
      const { node } = await this.send(ctx, 'DOM.describeNode', { objectId, depth: 0 }) as Json;
      if (!Number.isSafeInteger(node?.backendNodeId)) throw error('not_actionable', 'Missing click target');
      const target = await this.describeNode(ctx, objectId, node.backendNodeId, true, doubleClick);
      return { ...target, backendNodeId: node.backendNodeId };
    } finally {
      this.cleanupRemote('Runtime.releaseObject', { objectId });
    }
  }

  private async describeNode(ctx: Active, objectId: string, backendNodeId: number, click = false, doubleClick = false): Promise<CommitTarget> {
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
          const facts = await this.call(ctx, objectId, COMMIT_FACTS, [COMMIT_FORM_CAP, click, ...(doubleClick ? [true] : [])]);
          if (facts.error === 'stale_ref') this.pageResult(facts);
          this.samePage(ctx);
          const text = (value: unknown) => typeof value === 'string' && value ? value.slice(0, 64) : null;
          const flag = (value: unknown) => typeof value === 'boolean' ? value : null;
          target.tag = text(facts.tag); target.type = text(facts.type); domRole = text(facts.domRole);
          if (typeof facts.name === 'string') target.name = facts.name.slice(0, 1024);
          if (click && Array.isArray(facts.ancestors) && facts.ancestors.length) target.ancestors = facts.ancestors;
          if (Array.isArray(facts.box) && facts.box.length === 4 && facts.box.every(Number.isFinite)) target.box = facts.box as CommitTarget['box'];
          target.editable = flag(facts.editable); target.formOwner = flag(facts.formOwner); target.formHasSubmit = flag(facts.formHasSubmit);
          target.formTextFields = Number.isSafeInteger(facts.formTextFields) && facts.formTextFields >= 0 ? facts.formTextFields : null;
        } catch (cause) { tolerate(cause); }
        try {
          const ax = await this.send(ctx, 'Accessibility.getPartialAXTree', { backendNodeId, fetchRelatives: false }) as Json;
          this.samePage(ctx);
          const node = Array.isArray(ax.nodes) ? ax.nodes.find((candidate: Json) => candidate?.backendDOMNodeId === backendNodeId) : undefined;
          if (node && !node.ignored) {
            if (typeof node.role?.value === 'string' && node.role.value) target.role = node.role.value.slice(0, 64);
            if (typeof node.name?.value === 'string' && node.name.value) target.name = node.name.value.slice(0, 1024);
          }
        } catch (cause) { tolerate(cause); }
        target.role ??= domRole;
        return target;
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
    this.active?.clickDialog?.end('cancelled');
    this.active?.releasePointer?.();
    this.active?.releaseInput?.();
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
    this.active?.clickDialog?.end(this.closed || this.stopped ? 'cancelled' : 'navigation');
    this.refs.clear();
    this.dialogPolicy = undefined;
    this.isolatedWorld = undefined;
    // EventEmitter callbacks and stop/dispose must not throw into the host. The terminal failure
    // instead aborts in-flight work and rejects future calls (and pageGeneration reads).
    try { this.allocateGeneration(); } catch { /* allocator has already failed closed */ }
  }
  private async setChecked(ctx: Active, objectId: string, position: Json, desired: boolean): Promise<boolean | undefined> {
    let receiptId: string | undefined;
    try {
      if (ctx.evidence && position.checked !== desired) {
        const armed = await this.send(ctx, 'Runtime.callFunctionOn', { objectId, functionDeclaration: ARM_RECEIPT,
          arguments: [{ value: 'click' }], returnByValue: false }) as Json;
        receiptId = armed.result?.objectId;
        if (!receiptId || armed.exceptionDetails) throw error('not_actionable', 'Could not observe checkbox input');
      }
      // The owner or page may have set the requested state during feedback. Recheck
      // the same target immediately before pressing. Never send a compensating click.
      const current = !ctx.evidence || position.checked === desired ? position :
        await this.call(ctx, objectId, INSPECT, [desired ? 'check' : 'uncheck']);
      this.pageResult(current);
      if (typeof current.checked !== 'boolean' || current.x !== position.x || current.y !== position.y)
        throw error('not_actionable', 'Checkbox changed before dispatch');
      if (current.checked !== desired) {
        await this.send(ctx, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: current.x, y: current.y, button: 'left', buttons: 1, clickCount: 1 }, true);
        await this.send(ctx, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: current.x, y: current.y, button: 'left', buttons: 0, clickCount: 1 }, true);
        if (receiptId && (await this.call(ctx, receiptId, 'function() { return this.read(); }')).seen === true)
          ctx.evidence?.record('trustedEvent');
      }
      const reading = await this.call(ctx, objectId, CHECKED_STATE, ctx.evidence ? [true] : []);
      const hidden = !!(ctx.protected || position.sensitive || current.sensitive || reading.sensitive);
      const after = ctx.evidence && reading.indeterminate ? 'mixed' : reading.checked;
      if (typeof reading.checked === 'boolean') ctx.evidence?.compare(current.indeterminate ? 'mixed' : current.checked, after, hidden, after === desired);
      if (after !== desired) throw error('outcome_unknown', 'Checkbox state not observed; never replay');
      return hidden ? undefined : reading.checked;
    } finally {
      if (receiptId) {
        this.cleanupRemote('Runtime.callFunctionOn', { objectId: receiptId, functionDeclaration: 'function() { this.cleanup(); }' });
        this.cleanupRemote('Runtime.releaseObject', { objectId: receiptId });
      }
    }
  }
  private async clickReceipt(ctx: Active, receiptId: string): Promise<DispatchResult> {
    // A new document may destroy the isolated world's listener before we can
    // read it. Keep navigation evidence in the executor, outside that world.
    const changed = () => ({ status: 'dispatched' as const, pageGeneration: this.pageGeneration, navigation: ctx.navigation });
    if (ctx.navigation) return changed();
    const navigation = new Promise<undefined>(resolve => { ctx.onClickNavigation = () => resolve(undefined); });
    try {
      const receipt = await Promise.race([this.call(ctx, receiptId, 'function() { return this.read(); }'), navigation]);
      if (ctx.navigation) return changed();
      if (receipt?.before === 'mixed' || typeof receipt?.before === 'boolean' || receipt?.sensitive)
        ctx.evidence?.compare(receipt.before, receipt.connected === false ? undefined : receipt.value, !!(ctx.protected || receipt.sensitive));
      if (receipt?.seen !== true) throw error('outcome_unknown', 'Click was not observed; never replay automatically');
      ctx.evidence?.record('trustedEvent');
      return { status: 'dispatched', observed: true, pageGeneration: this.pageGeneration };
    } finally { ctx.onClickNavigation = undefined; }
  }
  private onEvent(event: CdpEvent): void {
    const params = event.params as Json | undefined;
    if (event.method === 'Runtime.bindingCalled') {
      const binding = this.active?.pointerBinding;
      if (binding && params?.name === binding.name && params?.executionContextId === binding.executionContextId)
        this.active?.clickDialog?.pointer(params?.payload === 'down');
      return;
    }
    if (event.method === 'Page.javascriptDialogOpening') {
      const sequence = ++this.dialogSequence;
      if (this.active?.clickDialog?.opening(params ?? {})) return;
      const policy = this.dialogPolicy; this.dialogPolicy = undefined;
      void this.handleDialog(policy, sequence); return;
    }
    if (event.method === 'Page.javascriptDialogClosed') {
      ++this.dialogSequence;
      this.active?.clickDialog?.closing(params ?? {}); return;
    }
    if (event.method === 'Page.frameNavigated' && params?.frame && !params.frame.parentId) {
      if (this.active?.sideEffects) this.active.evidence?.navigate('committed');
      if (this.active?.operation === 'click' || this.active?.operation === 'dblclick') {
        this.active.navigation = 'committed';
        this.active.onClickNavigation?.();
      }
      this.rootFrame = params.frame.id;
      this.currentUrl = params.frame.url;
      this.invalidate();
    } else if ((event.method === 'Page.navigatedWithinDocument' || event.method === 'Page.frameStartedLoading') &&
      params?.frameId === this.rootFrame) {
      if (this.active?.sideEffects) this.active.evidence?.navigate(event.method === 'Page.navigatedWithinDocument' ? 'same_document' : 'started');
      if (this.active?.operation === 'click' || this.active?.operation === 'dblclick') {
        this.active.navigation = event.method === 'Page.navigatedWithinDocument' ? 'same_document' : 'started';
        this.active.onClickNavigation?.();
      }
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
  /** Select on the exact main-frame object. A change listener may upload synchronously. */
  async fileInput(ref: string, selection?: FileSelection, options: OperationOptions = {}): Promise<FileInputTarget> {
    const { fileReservation: key, signal, deadline } = options;
    if (key === undefined) return this.fileInputFor(ref, selection, options);
    if (!key || typeof key !== 'object') throw error('invalid_request', 'Invalid file reservation');
    const prior = fileReservations.get(key);
    // Consume before any await. Only a successful description may return this
    // reservation to the caller. A selection, even an uncertain one, is final.
    fileReservations.set(key, null);
    if (!signal || deadline === undefined || !Number.isFinite(deadline) || deadline - this.now() > MAX_FILE_RESERVATION_MS)
      throw error('invalid_request', 'File selection requires a bounded command');
    if (signal.aborted) throw error('cancelled', 'File selection cancelled');
    if (deadline <= this.now()) throw error('deadline_exceeded', 'File selection expired');
    const entry = this.refs.get(ref);
    if (!entry || prior === null || (!prior && selection) ||
        (prior && (prior.entry !== entry || prior.ref !== ref || prior.signal !== signal || prior.deadline !== deadline)))
      throw error('stale_ref', 'File reservation is not current');
    const target = await this.fileInputFor(ref, selection, options, prior);
    if (!selection) {
      if (signal.aborted) throw error('cancelled', 'File selection cancelled');
      if (deadline <= this.now()) throw error('deadline_exceeded', 'File selection expired');
      if (this.refs.get(ref) !== entry || entry.generation !== this.generation || !prior && entry.expiresAt <= this.now())
        throw error('stale_ref', 'File control expired during inspection');
      fileReservations.set(key, prior ?? { ref, entry, signal, deadline, target: { ...target } });
    }
    return target;
  }
  private async fileInputFor(ref: string, selection: FileSelection | undefined, options: OperationOptions, prior?: FileReservation): Promise<FileInputTarget> {
    return this.run(selection ? 'setFiles' : 'read', options, async ctx => {
      if (prior) ctx.deadline = Math.min(ctx.deadline, prior.deadline);
      await this.checkCurrentUrl(ctx);
      return this.withRef(ctx, ref, async objectId => {
        const facts = await this.call(ctx, objectId, FILE_INPUT);
        this.pageResult(facts);
        const entry = this.refs.get(ref);
        if (!entry || typeof facts.multiple !== 'boolean') throw error('stale_ref', 'File control unavailable');
        const target: FileInputTarget = { backendNodeId: entry.backendNodeId, tag: 'input', type: 'file',
          role: null, name: facts.name || null, editable: false, formOwner: facts.formOwner,
          formHasSubmit: null, formTextFields: null, multiple: facts.multiple };
        if (prior && (prior.target.backendNodeId !== target.backendNodeId || prior.target.name !== target.name
            || prior.target.formOwner !== target.formOwner || prior.target.multiple !== target.multiple))
          throw error('stale_ref', 'File control changed during transfer');
        if (selection) {
          if (!selection.paths.length || selection.paths.length > 8 || !target.multiple && selection.paths.length > 1)
            throw error('invalid_request', 'Unsupported number of files');
          const paths = [...selection.paths];
          // Both host hooks run synchronously and can invalidate this command.
          const stillCurrent = () => {
            this.check(ctx);
            if (this.refs.get(ref) !== entry || (prior?.deadline ?? entry.expiresAt) <= this.now())
              throw error('stale_ref', 'File control expired before selection');
          };
          const onInput = ctx.onInput;
          if (onInput) ctx.onInput = () => { onInput(); stillCurrent(); };
          await this.send(ctx, 'DOM.setFileInputFiles', { objectId, files: paths }, true, undefined, undefined, async () => {
            if (ctx.locatorRef?.locator) await verifyLocator(await this.locatorWorld(ctx), ctx.locatorRef.locator, entry.backendNodeId);
            // Presentation can yield while an input is disabled, detached or repurposed.
            const current = await this.call(ctx, objectId, FILE_INPUT);
            this.pageResult(current);
            return () => {
              stillCurrent();
              if (current.multiple !== facts.multiple || current.name !== facts.name || current.formOwner !== facts.formOwner ||
                  !selection.verify(target)) throw error('permission_denied', 'File selection is no longer authorized');
              stillCurrent();
            };
          });
          const selected = await this.call(ctx, objectId, FILE_INPUT);
          if (selected.count !== paths.length) throw error('outcome_unknown', 'The file control changed after selection');
          // A change handler may replace the FileList with an equal-length list.
          // Compare the exact staged files in main. Never send paths to a page or a receipt.
          for (const [index, path] of paths.entries()) {
            const file = await this.send(ctx, 'Runtime.callFunctionOn', { objectId,
              functionDeclaration: 'function(index) { return this.files?.item(index); }',
              arguments: [{ value: index }], returnByValue: false }) as Json;
            const id = file.result?.objectId;
            if (!id || file.exceptionDetails) throw error('outcome_unknown', 'File selection could not be verified');
            try {
              const info = await this.send(ctx, 'DOM.getFileInfo', { objectId: id }) as Json;
              if (info.path !== path) throw error('outcome_unknown', 'File selection was replaced');
            } finally { this.cleanupRemote('Runtime.releaseObject', { objectId: id }); }
          }
        }
        return target;
      }, 'file', prior);
    });
  }
  private async withRef<T>(ctx: Active, ref: string, work: (objectId: string) => Promise<T>, mode?: 'content' | 'file', file?: FileReservation): Promise<T> {
    const entry = this.refs.get(ref);
    // Only fileInputFor can supply this extension. Never change entry.expiresAt:
    // ordinary actions, screenshots and other commands keep the original TTL.
    if (!entry || entry.generation !== this.generation || (file ? file.entry !== entry || file.ref !== ref : entry.expiresAt <= this.now()))
      throw error('stale_ref', 'Read a fresh ref');
    if (entry.unsupported) throw error('unsupported_frame', 'Only main-frame elements are supported');
    if (entry.locator?.fileOnly && mode !== 'file') throw error('stale_ref', 'This hidden control is only available to file selection');
    ctx.refExpiresAt = file?.deadline ?? entry.expiresAt;
    ctx.protected = entry.protected;
    if (entry.locator) {
      ctx.locatorRef = entry;
      await verifyLocator(await this.locatorWorld(ctx), entry.locator, entry.backendNodeId);
    }
    const world = await this.ensureIsolatedWorld(ctx);
    let objectId: string | undefined, windowId: string | undefined;
    try {
      let node: Json;
      const backendNodeId = mode === 'content' ? entry.contentNodeId ?? entry.backendNodeId : entry.backendNodeId;
      try { node = await this.send(ctx, 'DOM.resolveNode', { backendNodeId, executionContextId: world.executionContextId }) as Json; }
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
    if (ctx.locatorRef?.locator && !['click', 'dblclick', 'fill', 'press'].includes(ctx.operation))
      await verifyLocator(await this.locatorWorld(ctx), ctx.locatorRef.locator, ctx.locatorRef.backendNodeId);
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
  private bindDialog(ctx: Active, dialog: BrowserClickDialog, options: OperationOptions): ClickDialog {
    return new ClickDialog(dialog, {
      frameId: this.rootFrame, url: this.currentUrl, signal: ctx.controller.signal, deadline: ctx.deadline, now: this.now,
      authorize: async () => {
        await this.options.authorize('dialog');
        if (this.options.ensureDialogVisible) await this.options.ensureDialogVisible();
        else await this.options.ensureVisible();
        await this.options.authorize('dialog');
      },
      check: () => {
        this.check(ctx); this.samePage(ctx);
        if (this.active !== ctx) throw error('cancelled', 'Inactive click');
        options.checkDialog?.();
      },
      respond: params => this.transport.send('Page.handleJavaScriptDialog', params),
      blocked: () => {
        if (this.active === ctx && !ctx.clickReceived)
          ctx.controller.abort(error('outcome_unknown', 'The dialog may still block input; do not replay the click'));
      },
    });
  }
  private async handleDialog(policy: BrowserCdpExecutor['dialogPolicy'], sequence: number): Promise<void> {
    let decided = false;
    const dismiss = () => { if (!decided && sequence === this.dialogSequence) { decided = true; this.cleanupRemote('Page.handleJavaScriptDialog', { accept: false }); } };
    if (!policy) { dismiss(); return; }
    const timer = setTimeout(dismiss, 1000);
    try {
      await this.options.authorize('dialog'); await this.options.ensureVisible(); await this.options.authorize('dialog');
      if (decided || sequence !== this.dialogSequence) return;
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
    if (ctx.evidence && functionDeclaration === INSPECT && ['fill','select','check','uncheck'].includes(String(args[0])))
      args = [args[0], { actionEvidence: true }, ...args.slice(2)];
    if (ctx.locatorRef && functionDeclaration === INSPECT) args = [args[0], args[1] ?? null, true];
    const reply = await this.send(ctx, 'Runtime.callFunctionOn', { objectId, functionDeclaration,
      arguments: args.map(value => ({ value })), returnByValue: true }, sideEffect) as Json;
    if (reply.exceptionDetails || !reply.result || typeof reply.result.value !== 'object' || !reply.result.value)
      throw error('not_actionable', 'Page inspection failed');
    return reply.result.value;
  }
  private async dispatchKey(ctx: Active, spec: KeySpec, keyboard?: ExecutorKeyboard, verify?: () => Promise<void>): Promise<void> {
    if (keyboard) return this.sendNative(ctx, () => keyboard.key({ ...spec }), verify);
    await this.send(ctx, 'Input.dispatchKeyEvent', { ...spec, type: 'keyDown' }, true, verify);
    const { text: _text, ...up } = spec;
    await this.send(ctx, 'Input.dispatchKeyEvent', { ...up, type: 'keyUp' }, true);
  }
  private async insertText(ctx: Active, text: string, keyboard?: ExecutorKeyboard, verify?: () => Promise<void>): Promise<void> {
    if (keyboard) return this.sendNative(ctx, () => keyboard.insertText(text), verify);
    await this.send(ctx, 'Input.insertText', { text }, true, verify);
  }
  /** A side effect through the host's keyboard: the same gates as a CDP side effect (send), then the call. */
  private async sendNative(ctx: Active, dispatch: () => void | Promise<void>, verify?: () => Promise<void>): Promise<void> {
    if (this.options.emulateFocusBeforeInput) await this.send(ctx, 'Emulation.setFocusEmulationEnabled', { enabled: true });
    await this.wait(ctx, this.options.authorize(ctx.operation));
    await this.wait(ctx, this.options.ensureVisible());
    if (verify) await verify();
    await this.wait(ctx, this.options.authorize(ctx.operation));
    ctx.checkInput?.();
    this.check(ctx);
    this.samePage(ctx);
    if (ctx.refExpiresAt !== undefined && ctx.refExpiresAt <= this.now())
      throw error('stale_ref', 'Snapshot expired before input dispatch');
    ctx.onInput?.();
    ctx.sideEffects = true;
    try { await this.wait(ctx, dispatch()); }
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
  private async send(ctx: Active, method: string, params: Record<string, unknown> = {}, sideEffect = false,
    verify?: () => Promise<void>, beforeDispatch?: () => void, inspect?: () => Promise<() => void>): Promise<unknown> {
    if (this.options.emulateFocusBeforeInput && method.startsWith('Input.'))
      await this.send(ctx, 'Emulation.setFocusEmulationEnabled', { enabled: true });
    await this.wait(ctx, this.options.authorize(ctx.operation));
    if (sideEffect || method === 'Page.captureScreenshot') {
      await this.wait(ctx, this.options.ensureVisible());
      if (verify) await verify();
      await this.wait(ctx, this.options.authorize(ctx.operation));
      ctx.checkInput?.();
    }
    const verifyFile = inspect && await inspect();
    this.check(ctx);
    if (!ctx.allowNavigation) this.samePage(ctx);
    if ((sideEffect || method === 'Page.captureScreenshot') && ctx.refExpiresAt !== undefined && ctx.refExpiresAt <= this.now())
      throw error('stale_ref', 'Snapshot expired before input dispatch');
    beforeDispatch?.();
    verifyFile?.();
    if (sideEffect && (method === 'Page.navigate' || method === 'Input.dispatchKeyEvent' || method === 'Input.insertText'
        || method === 'DOM.setFileInputFiles' || method === 'Input.dispatchMouseEvent' && params.type === 'mousePressed'))
      ctx.onInput?.();
    if (sideEffect) ctx.sideEffects = true; // Set BEFORE send: rejection can mean a lost acknowledgement.
    if (method === 'Emulation.setFocusEmulationEnabled' && params.enabled === true) {
      ctx.focusEmulationSent = true;
      this.focusEmulationDirty = true; // BEFORE dispatch, including a synchronous throw/lost ack.
    }
    // Arm only at the actual down dispatch, including synchronous cancellation
    // inside the transport. Disarm BEFORE attempting up: never replay a lost ack.
    if (verify && (params.type === 'mousePressed' || params.type === 'keyDown')) {
      const { text: _text, ...key } = params;
      const release = params.type === 'mousePressed'
        ? { type: 'mouseReleased', x: RELEASE_OUTSIDE, y: RELEASE_OUTSIDE, button: 'left', buttons: 0, clickCount: 0 }
        : { ...key, type: 'keyUp' };
      ctx.releaseInput = () => {
        ctx.releaseInput = undefined;
        ctx.releasingOutside = params.type === 'mousePressed';
        this.cleanupRemote(method, release);
      };
    } else if (params.type === 'mouseReleased' || params.type === 'keyUp') ctx.releaseInput = undefined;
    try {
      const reply = await this.wait(ctx, this.transport.send(method, params));
      // Only explicit button / key acks count. A queued host key or Ctrl+A used to
      // implement a fill says nothing about the requested input's delivery.
      if (method === 'Input.dispatchMouseEvent' || method === 'Input.dispatchKeyEvent' && ctx.operation === 'press') {
        if (params.type === 'mousePressed' || params.type === 'keyDown') ctx.evidence?.record('downAck');
        // For a double-click, one release cannot confirm completion of both pairs.
        if ((params.type === 'mouseReleased' && (ctx.operation !== 'dblclick' || params.clickCount === 2)) || params.type === 'keyUp')
          ctx.evidence?.record('upAck');
      }
      return reply;
    }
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
    const ctx: Active = { operation, controller: new AbortController(), sideEffects: false, generation: this.generation, deadline: this.now() + remaining,
      onInput: options.onInput, checkInput: options.checkInput };
    if (options.actionEvidence) ctx.evidence = new ActionEvidence(options.onEvidence);
    let receipt: object | undefined;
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
      if (ctx.evidence && result && typeof result === 'object' && 'status' in result && result.status === 'dispatched') {
        if ('observed' in result && result.observed === true) ctx.evidence.record('observed');
        receipt = result;
      }
      return result;
    } catch (cause) {
      if (ctx.sideEffects) {
        this.invalidate();
        const failure = cause instanceof ProtocolError && cause.code === 'outcome_unknown' ? cause
          : error('outcome_unknown', 'Command may have had side effects; inspect before retrying and never replay automatically');
        receipt = failure;
        throw failure;
      }
      const failure = knownError(cause);
      if (failure) throw failure;
      throw error('transport_error', 'Browser operation failed');
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abort);
      // Preserve the operation's result. A failed reset stays dirty and is repaired before the next run can dispatch.
      // stop/dispose share this bounded cleanup even after cancellation or revocation.
      if (ctx.focusEmulationSent) await this.resetFocusFor(ctx);
      if (this.active === ctx) this.active = undefined;
      // Chromium can deliver navigatedWithinDocument during the guest focus reset.
      // Finalize both views of an acknowledged click from the same event stream.
      if (ctx.evidence && receipt) {
        if (ctx.navigation && 'navigation' in receipt && 'pageGeneration' in receipt) {
          receipt.navigation = ctx.navigation;
          receipt.pageGeneration = this.generation;
        }
        ctx.evidence.attach(receipt);
      }
    }
  }
}

type KeySpec = { key: string; code: string; windowsVirtualKeyCode: number; text?: string; modifiers?: number };
// The editor's aggregate is captured BEFORE the isolated-world check. A nested
// control can disappear between the two. Honor boundaries from either observation.
function editorFieldAncestors(ordered: Json[]): Set<string> {
  const parents = new Set<string>();
  for (let i = ordered.length - 1; i >= 0; i--) {
    const node = ordered[i]!;
    if (node.parentId === undefined) continue;
    if (parents.has(String(node.nodeId)) || node.value?.value !== undefined || node.protected === true ||
      /^(textbox|searchbox|password|combobox|spinbutton|listbox)$/i.test(node.role?.value ?? '') ||
      Array.isArray(node.properties) && node.properties.some((p: Json) => p?.name === 'protected' && p.value?.value === true))
      parents.add(String(node.parentId));
  }
  return parents;
}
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
function matchesQuery(node: Json, query: BrowserAccessibilityQuery): boolean {
  const match = (actual: string, expected: string) => query.exact ? actual === expected : actual.toLowerCase().includes(expected.toLowerCase());
  const name = String(node.name?.value ?? '');
  // Never search AX values: password-bearing controls are DOM-redacted separately.
  return 'role' in query ? String(node.role?.value ?? '') === query.role && (query.name === undefined || match(name, query.name)) : match(name, query.text);
}
function validRect(rect: Json): boolean {
  return ['x','y','width','height'].every(key => Number.isFinite(rect[key])) && rect.x >= 0 && rect.y >= 0 && rect.width > 0 && rect.height > 0;
}
/** Check the exact keys accepted by the executor without resolving a target or dispatching input. */
export function validatePressKey(key: string, edits = false): void {
  if (edits && isBrowserLetter(key)) return;
  keySpec(key, edits);
}

function keySpec(key: string, edits = false): KeySpec {
  const edit = edits && editKeySpec(key);
  if (edit) return edit;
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
  if (!Object.hasOwn(keys, key)) {
    const allowed = [...Object.keys(keys), 'Enter/Return (alone, Shift+ or combinations including Ctrl or Meta)'];
    if (edits) allowed.push(...BROWSER_EDIT_KEYS, 'a-z or A-Z (one ASCII letter)');
    throw Object.assign(error('invalid_request', `Unsupported key. Supported keys are ${allowed.join(', ')}.`), { reason: 'unsupported_key' });
  }
  return keys[key]!;
}

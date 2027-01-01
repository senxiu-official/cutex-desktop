/** Provider wire types. Identity fields are assigned by a trusted host, never by the model. */
export const BROWSER_PROTOCOL_VERSION = 1 as const;
export const MAX_MESSAGE_BYTES = 8 * 1024 * 1024;
export const MAX_SCREENSHOT_BASE64_LENGTH = 6 * 1024 * 1024;
export const MAX_SNAPSHOT_NODES = 20_000;
export const MAX_NODE_TEXT_CODE_POINTS = 16_384;
export const MAX_ROLE_CODE_POINTS = 256;
export const MAX_FILL_TEXT_CODE_POINTS = 65_536;
/** UTF-8 JSON budget for BrowserSnapshot; leaves room for the provider/result envelope. */
export const MAX_SNAPSHOT_BYTES = MAX_MESSAGE_BYTES - 64 * 1024;
/** Agent-facing budgets, not replacements for the provider transport limits above. */
export const MAX_MODEL_SNAPSHOT_BYTES = 64 * 1024;
export const MAX_MODEL_SCREENSHOT_DIMENSION = 1600;
export const DEFAULT_FIND_LIMIT = 20;
export const MAX_FIND_RESULTS = 100;
export const MAX_CONTENT_CHARS = 8192;
export type BrowserContentFormat = 'text' | 'code' | 'table' | 'json';
export type BrowserContentQuery = {
  format: BrowserContentFormat; heading?: string; cursor?: string; maxChars?: number;
} & ({ within: string; scope?: never } | { scope?: 'main' | 'document'; within?: never });
export interface BrowserContentPage {
  format: BrowserContentFormat; text: string; offset: number; nextCursor?: string;
}
/** Why main did not open the tab a page tried to open after the agent's click. late_page_popup:
 * the page opened it after the click's input window (e.g. from script after a network request);
 * rate_limited: more than one per second; address_not_allowed: the address is not allowed for
 * page navigation; form_post: a form POST into a new tab; invalid_url; unavailable. */
export const BROWSER_POPUP_BLOCK_REASONS = ['late_page_popup', 'rate_limited', 'address_not_allowed', 'form_post', 'invalid_url', 'unavailable'] as const;
export type BrowserPopupBlockReason = typeof BROWSER_POPUP_BLOCK_REASONS[number];
export const MAX_FIND_TEXT_CODE_POINTS = 1024;
export const DEFAULT_SCROLL_AMOUNT = 500;
export const MAX_SCROLL_AMOUNT = 4096;
export const MAX_SELECT_VALUES = 100;
export const MAX_SELECT_TEXT_CODE_POINTS = MAX_NODE_TEXT_CODE_POINTS;
export const MAX_DIALOG_TEXT_CODE_POINTS = 4096;
/** Next-dialog response is one-shot and expires no later than this, revocation or navigation. */
export const MAX_DIALOG_POLICY_MS = 5000;

export type BrowserProviderId = 'inApp' | 'extension';
/** Accessibility query only. No CSS, XPath, regular expressions or page script. */
export type BrowserAccessibilityQuery = (
  | { role: string; name?: string; text?: never }
  | { text: string; role?: never; name?: never }
) & { exact?: boolean; limit?: number };
export type BrowserLocatorStep = (
  | { by: 'role'; name?: string }
  | { by: 'text' | 'label' | 'placeholder' | 'css'; name?: never }
) & { value: string; exact?: boolean; hasText?: string; nth?: number };
export interface BrowserLocatorQuery {
  locator: BrowserLocatorStep[];
  state?: 'attached' | 'detached' | 'visible' | 'hidden' | 'enabled' | 'actionable';
  timeoutMs?: number;
  strict?: boolean;
}
export interface BrowserLocatorMatch {
  count: number; matched: boolean; elapsedMs: number;
  reason?: 'not_found' | 'ambiguous' | 'hidden' | 'disabled' | 'covered' | 'unstable' | 'outside_viewport' | 'limit';
  visible?: boolean; enabled?: boolean; text?: string;
  blocker?: { role: string; name: string };
}
export type BrowserFindQuery = BrowserAccessibilityQuery | BrowserLocatorQuery;
export type BrowserWaitCondition =
  | { kind: 'url'; url: string }
  | { kind: 'load'; state: 'domcontentloaded' | 'load' }
  | { kind: 'element'; query: BrowserAccessibilityQuery };
export type BrowserClickDialog = { message?: string; timeoutMs?: number } & (
  | { type: 'prompt'; response: 'accept'; text?: string }
  | { type: 'alert' | 'confirm'; response: 'accept'; text?: never }
  | { type: 'alert' | 'confirm' | 'prompt'; response: 'dismiss'; text?: never }
);
/** The desktop acknowledges CDP handling only. The script host adds the triggering request id. */
export interface BrowserClickDialogResult {
  dialogId?: string;
  actualType?: BrowserClickDialog['type'] | 'beforeunload';
  matched: boolean;
  handled: boolean;
  responseApplied: boolean;
  expired: boolean;
  reason?: 'not_opened' | 'mismatch' | 'expired' | 'navigation' | 'cancelled' | 'response_failed' | 'trigger_failed';
}
export type BrowserAction =
  | { kind: 'click'; ref: string; dialog?: BrowserClickDialog }
  | { kind: 'dblclick'; ref: string }
  | { kind: 'fill'; ref: string; text: string }
  | { kind: 'press'; ref: string; key: string }
  | { kind: 'scroll'; direction: 'up' | 'down' | 'left' | 'right'; amount?: number; ref?: string }
  | { kind: 'scrollIntoView'; ref: string }
  | { kind: 'select'; ref: string; by: 'value' | 'label'; values: string[] }
  | { kind: 'check'; ref: string }
  | { kind: 'uncheck'; ref: string }
  | { kind: 'hover'; ref: string }
  | { kind: 'wait'; condition: BrowserWaitCondition }
  | { kind: 'back' }
  | { kind: 'forward' }
  | { kind: 'reload' }
  /** Arm the next dialog, not a persistent policy and not acknowledgement of an accepted dialog. */
  | { kind: 'dialog'; response: 'accept'; promptText?: string }
  | { kind: 'dialog'; response: 'dismiss'; promptText?: never };
export type BrowserTabOperation =
  | { kind: 'tab.snapshot'; content?: BrowserContentQuery }
  | { kind: 'tab.find'; query: BrowserFindQuery }
  | { kind: 'tab.act'; action: BrowserAction }
  | { kind: 'tab.actBatch'; actions: BrowserAction[]; snapshot?: boolean }
  | { kind: 'tab.navigate'; url: string }
  | { kind: 'tab.screenshot'; ref?: string; format?: 'png'; quality?: never }
  | { kind: 'tab.screenshot'; ref?: string; format: 'jpeg'; quality?: number }
  | { kind: 'tab.release' };
/** In-app relay only. The host resolves authorized references and pins the bytes.
 * Neither provider frames nor page script can supply a desktop path. */
export interface BrowserTaskFile { fileRef: string; name: string; bytes: number; sha256: string }
export const TASK_DOWNLOAD_FAILURES = ['cancelled', 'interrupted', 'transfer_failed', 'permission_denied', 'lease_revoked',
  'deadline_exceeded', 'too_large', 'storage_unavailable', 'invalid_file'] as const;
export type BrowserTaskFileOperation =
  | { kind: 'tab.files'; mode: 'set'; ref: string; files: BrowserTaskFile[]; checkOnly?: boolean }
  | { kind: 'tab.files'; mode: 'downloads' }
  | { kind: 'tab.files'; mode: 'cancelDownload'; downloadId: string };
export type BrowserTaskDownload = { downloadId: string; name: string; receivedBytes: number } & (
  | { state: 'pending' | 'transferring' }
  | { state: 'cancelled' | 'failed'; reason?: typeof TASK_DOWNLOAD_FAILURES[number] }
  | { state: 'completed'; file: BrowserTaskFile });
export type BrowserTaskFileResult =
  | { kind: 'tab.files'; mode: 'set'; multiple: boolean; count: number; selected: boolean }
  | { kind: 'tab.files'; mode: 'downloads' | 'cancelDownload'; downloads: BrowserTaskDownload[] };
export type BrowserOperation = BrowserTabOperation | BrowserTaskFileOperation
  | { kind: 'tabs.list' }
  /** identity (browser-identities-v1): "own" (default) | "once" | an owner identity id or exact name. */
  | { kind: 'tabs.open'; url: string; identity?: string; visible?: boolean }
  /** Reserved owner-origin selection: reports a chosen tab, never grants control. */
  | { kind: 'tabs.claim' }
  /** Direct claim (browser-identities-v1, relay): main picks an owner tab in an identity open to the caller. */
  | { kind: 'tabs.claim'; reason: string; urlHint?: string }
  /** The identities the caller may use (browser-identities-v1, relay). */
  | { kind: 'identities.list' };

export const MAX_ACTION_BATCH = 20;
export const MAX_BATCH_FILL_BYTES = 256 * 1024;
export type BrowserActionReadback = string | boolean | string[];
export const MAX_EVIDENCE_TEXT = 512;
export const MAX_EVIDENCE_ARRAY_BYTES = 2048;
/** Missing evidence is unknown. Input acknowledgements and page observations are independent. */
export interface BrowserActionEvidence {
  downAck?: true;
  upAck?: true;
  trustedEvent?: true;
  observed?: true;
  before?: BrowserActionReadback;
  after?: BrowserActionReadback;
  changed?: boolean;
  verified?: boolean;
  redacted?: true;
  navigation?: 'started' | 'same_document' | 'committed';
}
export type BrowserBatchStep = { status: 'done'; value?: BrowserActionReadback; evidence?: BrowserActionEvidence; dialog?: BrowserClickDialogResult }
  | { status: 'failed'; code: string; kind?: BrowserAction['kind']; ref?: string; evidence?: BrowserActionEvidence; dialog?: BrowserClickDialogResult }
  | { status: 'not_run' };

export function browserEnterModifiers(raw: string): number | undefined {
  const parts = raw.split('+').map(part => part.trim().toLowerCase());
  if (!['enter', 'return'].includes(parts.pop() ?? '')) return undefined;
  let modifiers = 0;
  for (const part of parts) {
    if (['alt', 'option', 'opt'].includes(part)) modifiers |= 1;
    else if (['ctrl', 'control'].includes(part)) modifiers |= 2;
    else if (['meta', 'cmd', 'command', 'super', 'win', 'os'].includes(part)) modifiers |= 4;
    else if (part === 'shift') modifiers |= 8;
    else return undefined;
  }
  return modifiers;
}

/** Exact additions to press. Legacy Enter aliases do not apply to these keys. */
export const BROWSER_EDIT_KEYS = ['Home', 'End', 'Delete', 'PageUp', 'PageDown', 'Space', 'Ctrl+A', 'Meta+A'] as const;
export function isBrowserLetter(key: string): boolean {
  return key.length === 1 && /^[A-Za-z]$/.test(key);
}
export function isBrowserEditAction(action: BrowserAction): boolean {
  return action.kind === 'dblclick' || action.kind === 'press'
    && (isBrowserLetter(action.key) || BROWSER_EDIT_KEYS.some(key => key === action.key));
}

export function endsBrowserActionBatch(action: BrowserAction): boolean {
  const enter = action.kind === 'press' ? browserEnterModifiers(action.key) : undefined;
  return action.kind === 'click' || action.kind === 'back' || action.kind === 'forward' || action.kind === 'reload'
    || action.kind === 'dblclick' || action.kind === 'press' && action.key === 'Space'
    || action.kind === 'dialog' && action.response === 'accept'
    || action.kind === 'wait' && action.condition.kind === 'url'
    || enter !== undefined && (enter === 0 || (enter & 6) !== 0);
}

export const BROWSER_ERROR_CODES = [
  'invalid_request', 'message_too_large', 'version_mismatch', 'permission_denied',
  'browser_unavailable', 'navigation_failed', 'tab_busy', 'busy', 'lease_expired', 'stale_ref',
  'stale_connection', 'debugger_detached', 'unsupported_frame', 'unsupported_operation',
  'deadline_exceeded', 'outcome_unknown', 'target_hidden', 'target_closed',
  'not_actionable', 'cancelled', 'transport_error', 'request_id_conflict',
] as const;
export type BrowserErrorCode = typeof BROWSER_ERROR_CODES[number];
export interface BrowserError { code: BrowserErrorCode; message: string }

export interface BrowserRequestContext {
  protocolVersion: 1;
  type: 'request';
  requestId: string;
  hostId: string;
  deviceId: string;
  cutexSessionId: string;
  turnId?: string;
  providerId: BrowserProviderId;
  connectionGeneration: number;
  /** Canonical UTC ISO timestamp, including milliseconds. */
  deadline: string;
}
export interface BrowserTarget {
  /** Main-owned opaque handle. Never Electron's numeric webContents id. */
  guestId: string;
  leaseId: string;
  pageGeneration: number;
  /** Reserved opaque extension compatibility handle, not a browser's numeric tab id. */
  tabRef?: string;
}
export type BrowserTabRequest = BrowserRequestContext & BrowserTarget & { operation: BrowserTabOperation };
export type BrowserRequest = BrowserTabRequest
  | (BrowserRequestContext & { operation: { kind: 'tabs.list' } | { kind: 'tabs.open'; url: string } })
  | (BrowserRequestContext & { guestId: string; tabRef?: string; operation: { kind: 'tabs.claim' } });
export type BrowserCommandEnvelope = BrowserRequest;

export interface BrowserPageNode {
  ref: string; role: string; name: string; value?: string;
  checked?: boolean | 'mixed';
  disabled?: boolean;
  editable?: boolean;
  selected?: boolean;
  expanded?: boolean;
  level?: number;
  /** Present only when a role/name/value was shortened to satisfy a protocol limit. */
  truncated?: true;
  /** A link's target or an image's source (display-redacted; browser-page-links-v1 hosts only). */
  url?: string;
}
export interface BrowserSnapshot {
  pageGeneration: number;
  snapshotId: number;
  url: string;
  nodes: BrowserPageNode[];
  /** Locator finds report incomplete candidate coverage here. AX snapshots and
   * legacy finds also set this for shortened role/name/value fields. */
  truncated: boolean;
  coverage?: { status: 'partial'; reason: 'embedded_frames' };
}
/** The browser identity a tab runs in (browser-identities-v1 hosts only). */
export type BrowserTabIdentity = { kind: 'owner'; name: string } | { kind: 'own' | 'once' };
export interface BrowserTabSummary { guestId: string; url: string; title: string; pageGeneration: number; tabRef?: string; identity?: BrowserTabIdentity }
/** One identity a caller may use: its own, a one-time one, or an owner identity whose access allows it. */
export interface BrowserIdentityEntry { id: string; kind: 'owner' | 'own' | 'once'; name: string; confirmSends: boolean; signedInSites?: string[] }
export interface BrowserScreenshotMetadata {
  /** CSS layout viewport, independent of the host card's displayed size. */
  viewport: { width: number; height: number };
  /** Captured rectangle in CSS viewport coordinates, not document or screen coordinates. */
  captureRect: { x: number; y: number; width: number; height: number };
  /** Actual output image pixels per CSS pixel in captureRect, after any image resizing. */
  imageScale: { x: number; y: number };
  /** Host card fit scale. This is not devicePixelRatio or imageScale. */
  displayScale: number;
}
export interface BrowserScreenshotPayload {
  mimeType: 'image/png' | 'image/jpeg'; data: string; width: number; height: number; pageGeneration: number;
}
/** Legacy I1 results omit the entire metadata group; I2c producers must supply it in full. */
export type BrowserScreenshotResult = BrowserScreenshotPayload & (BrowserScreenshotMetadata | {
  viewport?: never; captureRect?: never; imageScale?: never; displayScale?: never;
});
export type BrowserOperationResult = BrowserTaskFileResult
  | ({ kind: 'tab.snapshot'; content?: BrowserContentPage } & BrowserSnapshot)
  | ({ kind: 'tab.find'; match?: BrowserLocatorMatch } & BrowserSnapshot)
  /** `scroll` (wheel scroll only, sent only to a host advertising browser-scroll-outcome): CSS px
   * the scrolled container moved and whether it is at the edge in the requested direction. */
  | { kind: 'tab.actBatch'; steps: BrowserBatchStep[]; page?: { pageGeneration: number; url: string };
      stopReason?: 'navigation_started'; snapshot?: { kind: 'tab.snapshot' } & BrowserSnapshot }
  | { kind: 'tab.act'; pageGeneration: number; scroll?: { dx: number; dy: number; atEdge: boolean };
    evidence?: BrowserActionEvidence;
    /** Main-frame change during an acknowledged click. Does not attest to business success. */
    navigation?: 'started' | 'same_document' | 'committed';
    dialog?: BrowserClickDialogResult;
    /** The click opened a new tab (main grants it under the opener lease), or main blocked the
     * page's attempt to open one (browser-page-links-v1). */
    newTab?: true | { blocked: BrowserPopupBlockReason } }
  | { kind: 'tab.navigate'; pageGeneration: number; url: string }
  | ({ kind: 'tab.screenshot' } & BrowserScreenshotResult)
  | { kind: 'tab.release' }
  | { kind: 'tabs.list'; tabs: BrowserTabSummary[] }
  /** Selection/creation acknowledgement only. Cutex, not a provider, issues leaseId. */
  | { kind: 'tabs.open'; tab: BrowserTabSummary; loadState?: 'loading' | 'loaded' }
  | { kind: 'tabs.claim'; tab: BrowserTabSummary }
  | { kind: 'identities.list'; identities: BrowserIdentityEntry[] };

export interface BrowserMessageRoute {
  protocolVersion: 1;
  hostId: string;
  deviceId: string;
  providerId: BrowserProviderId;
  connectionGeneration: number;
}
export type BrowserResult = BrowserMessageRoute & { type: 'result'; requestId: string } & (
  | { status: 'succeeded'; result: Exclude<BrowserOperationResult, BrowserTaskFileResult> }
  | { status: 'failed'; error: { code: Exclude<BrowserErrorCode, 'cancelled' | 'outcome_unknown'>; message: string } }
  | { status: 'cancelled'; error: { code: 'cancelled'; message: string } }
  | { status: 'outcome_unknown'; error: { code: 'outcome_unknown'; message: string } }
);
export type BrowserHello = BrowserMessageRoute & {
  type: 'hello';
  instanceId: string;
  /** Opaque endpoint identity, not a URL to connect to automatically. */
  endpoint: string;
} & ({ providerId: 'inApp' } | { providerId: 'extension'; extensionOrigin: string });
export interface BrowserHelloAck extends BrowserMessageRoute {
  type: 'hello.ack'; instanceId: string; endpoint: string; maxMessageBytes: number;
}
export interface BrowserCancel extends BrowserMessageRoute {
  type: 'cancel'; requestId: string; cutexSessionId: string; reason: 'user_stop' | 'deadline' | 'lease_revoked';
}
export interface BrowserHeartbeat extends BrowserMessageRoute { type: 'heartbeat'; nonce: string }
export interface BrowserEvent extends BrowserMessageRoute {
  type: 'event';
  /** Monotonic sequence within this provider connection; not HostBinding.epoch. */
  eventSeq: number;
  guestId: string;
  pageGeneration: number;
  event: 'navigated' | 'released' | 'crashed' | 'closed' | 'debugger_detached';
}
export type BrowserMessage = BrowserRequest | BrowserResult | BrowserHello | BrowserHelloAck | BrowserCancel | BrowserHeartbeat | BrowserEvent;

export type BrowserRequestState = 'accepted' | 'dispatched' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'outcome_unknown';
export type BrowserRequestEvent = 'dispatch' | 'start' | 'succeed' | 'fail' | 'cancel' | 'disconnect' | 'deadline';

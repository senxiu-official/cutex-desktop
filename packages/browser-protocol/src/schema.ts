import {
  MAX_DIALOG_POLICY_MS,
  MAX_CONTENT_CHARS,
  BROWSER_ERROR_CODES, MAX_MESSAGE_BYTES, MAX_SCREENSHOT_BASE64_LENGTH, MAX_SNAPSHOT_NODES, TASK_DOWNLOAD_FAILURES,
  MAX_NODE_TEXT_CODE_POINTS, MAX_ROLE_CODE_POINTS, MAX_FILL_TEXT_CODE_POINTS,
  MAX_FIND_RESULTS, MAX_FIND_TEXT_CODE_POINTS, MAX_SCROLL_AMOUNT, MAX_SELECT_VALUES,
  MAX_SELECT_TEXT_CODE_POINTS, MAX_DIALOG_TEXT_CODE_POINTS, BROWSER_POPUP_BLOCK_REASONS, MAX_ACTION_BATCH,
  MAX_EVIDENCE_TEXT,
} from './types';

/** Deliberately small JSON Schema vocabulary; mirrored in schema/browser-v1.schema.json. */
export interface Schema {
  $schema?: string; $id?: string; title?: string;
  type?: 'object' | 'array' | 'string' | 'integer' | 'number' | 'boolean';
  properties?: Record<string, Schema>; required?: string[]; additionalProperties?: false;
  items?: Schema; minItems?: number; maxItems?: number; uniqueItems?: boolean;
  minLength?: number; maxLength?: number; pattern?: string; format?: 'date-time' | 'browser-url' | 'base64';
  minimum?: number; exclusiveMinimum?: number; maximum?: number; const?: string | number | boolean; enum?: readonly (string | number | boolean)[];
  oneOf?: Schema[];
}
const object = (properties: Record<string, Schema>, optional: string[] = []): Schema => ({
  type: 'object', properties, required: Object.keys(properties).filter(key => !optional.includes(key)), additionalProperties: false,
});
const text = (maxLength: number, minLength = 0): Schema => ({ type: 'string', minLength, maxLength });
const identifier: Schema = { ...text(256, 1), pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]*$' };
const literal = (value: string | number | boolean): Schema => ({ const: value });
const integer = (minimum = 0, maximum = Number.MAX_SAFE_INTEGER): Schema => ({ type: 'integer', minimum, maximum });
const finite = (minimum: number, maximum: number): Schema => ({ type: 'number', minimum, maximum });
const positive = (maximum: number): Schema => ({ type: 'number', exclusiveMinimum: 0, maximum });
const url: Schema = { ...text(8192, 1), format: 'browser-url', pattern: '^(https?://[^\\s]+|about:blank)$' };
const generation = integer(1);
const requestRoute = {
  protocolVersion: literal(1), hostId: identifier, deviceId: identifier,
  providerId: { enum: ['inApp', 'extension'] } as Schema, connectionGeneration: generation,
};
const requestContext = {
  ...requestRoute, type: literal('request'), requestId: identifier, cutexSessionId: identifier,
  turnId: identifier, deadline: { ...text(24, 24), format: 'date-time', pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$' } as Schema,
};
const target = { guestId: identifier, leaseId: identifier, pageGeneration: generation, tabRef: identifier };
const dialogOptions = { message: text(MAX_DIALOG_TEXT_CODE_POINTS), timeoutMs: integer(1, MAX_DIALOG_POLICY_MS) };
const clickDialog: Schema = { oneOf: [
  object({ type: literal('prompt'), response: literal('accept'), text: text(MAX_DIALOG_TEXT_CODE_POINTS),
    ...dialogOptions }, ['text', 'message', 'timeoutMs']),
  object({ type: { enum: ['alert', 'confirm'] }, response: literal('accept'), ...dialogOptions }, ['message', 'timeoutMs']),
  object({ type: { enum: ['alert', 'confirm', 'prompt'] }, response: literal('dismiss'), ...dialogOptions }, ['message', 'timeoutMs']),
] };
const clickDialogResult = object({
  dialogId: { ...text(128, 1), pattern: '^[A-Za-z0-9._:-]+$' },
  actualType: { enum: ['alert', 'confirm', 'prompt', 'beforeunload'] },
  matched: { type: 'boolean' }, handled: { type: 'boolean' }, responseApplied: { type: 'boolean' }, expired: { type: 'boolean' },
  reason: { enum: ['not_opened', 'mismatch', 'expired', 'navigation', 'cancelled', 'response_failed', 'trigger_failed'] },
}, ['dialogId', 'actualType', 'reason']);
const click = object({ kind: literal('click'), ref: identifier, dialog: clickDialog }, ['dialog']);
const fill = object({ kind: literal('fill'), ref: identifier, text: text(MAX_FILL_TEXT_CODE_POINTS) });
const press = object({ kind: literal('press'), ref: identifier, key: { ...text(64, 1), pattern: '^[^\\x00-\\x1f\\x7f]+$' } });
const findOptions = { exact: { type: 'boolean' } as Schema, limit: integer(1, MAX_FIND_RESULTS) };
const accessibilityQueries = [
  object({ role: text(MAX_ROLE_CODE_POINTS, 1), name: text(MAX_FIND_TEXT_CODE_POINTS, 1), ...findOptions }, ['name', 'exact', 'limit']),
  object({ text: text(MAX_FIND_TEXT_CODE_POINTS, 1), ...findOptions }, ['exact', 'limit']),
];
// No escapes, selector lists, pseudo classes, URL/value tests or arbitrary attribute probes.
// Whitespace separates compounds only. Each is tested independently within the current scope.
const cssIdentifier = '-?[a-zA-Z_][a-zA-Z0-9_-]*';
const cssAttribute = String.raw`\[(?:id|class|type|name|role|placeholder|title|alt|for|disabled|checked|selected|readonly|required|multiple|aria-(?:label|checked|expanded|selected|disabled|hidden)|data-(?:test|testid|test-id|cy|qa|id))(?:=(?:"[^"\\\x00-\x1f\x7f]*"|'[^'\\\x00-\x1f\x7f]*'|${cssIdentifier}))?\]`;
const cssModifier = `(?:[.#]${cssIdentifier}|${cssAttribute})`;
const cssCompound = `(?:${cssIdentifier}${cssModifier}{0,8}|${cssModifier}{1,8})`;
const css = { ...text(MAX_FIND_TEXT_CODE_POINTS, 1), pattern: `^${cssCompound}(?: +${cssCompound}){0,7}$` };
const stepOptions = { exact: { type: 'boolean' } as Schema, hasText: text(MAX_FIND_TEXT_CODE_POINTS, 1), nth: integer(-1, 9999) };
const stepOptional = Object.keys(stepOptions);
const locatorStep: Schema = { oneOf: [
  object({ by: literal('role'), value: text(MAX_ROLE_CODE_POINTS, 1), name: text(MAX_FIND_TEXT_CODE_POINTS, 1), ...stepOptions }, ['name', ...stepOptional]),
  object({ by: { enum: ['text', 'label', 'placeholder'] }, value: text(MAX_FIND_TEXT_CODE_POINTS, 1), ...stepOptions }, stepOptional),
  object({ by: literal('css'), value: css, ...stepOptions }, stepOptional),
] };
export const browserFindQuerySchema: Schema = { oneOf: [
  ...accessibilityQueries,
  object({ locator: { type: 'array', items: locatorStep, minItems: 1, maxItems: 8 },
    state: { enum: ['attached', 'detached', 'visible', 'hidden', 'enabled', 'actionable'] },
    timeoutMs: integer(1, 8000), strict: { type: 'boolean' } }, ['state', 'timeoutMs', 'strict']),
] };
export const browserWaitConditionSchema: Schema = { oneOf: [
  object({ kind: literal('url'), url }),
  object({ kind: literal('load'), state: { enum: ['domcontentloaded', 'load'] } }),
  object({ kind: literal('element'), query: { oneOf: accessibilityQueries } }),
] };
export const browserActionSchema: Schema = { oneOf: [click, fill, press,
  object({ kind: literal('dblclick'), ref: identifier }),
  object({ kind: literal('scroll'), direction: { enum: ['up', 'down', 'left', 'right'] }, amount: integer(1, MAX_SCROLL_AMOUNT), ref: identifier }, ['amount', 'ref']),
  ...(['scrollIntoView', 'check', 'uncheck', 'hover'] as const).map(kind => object({ kind: literal(kind), ref: identifier })),
  object({ kind: literal('select'), ref: identifier, by: { enum: ['value', 'label'] },
    values: { type: 'array', minItems: 1, maxItems: MAX_SELECT_VALUES, uniqueItems: true, items: text(MAX_SELECT_TEXT_CODE_POINTS) } }),
  object({ kind: literal('wait'), condition: browserWaitConditionSchema }),
  ...(['back', 'forward', 'reload'] as const).map(kind => object({ kind: literal(kind) })),
  object({ kind: literal('dialog'), response: literal('accept'), promptText: text(MAX_DIALOG_TEXT_CODE_POINTS) }, ['promptText']),
  object({ kind: literal('dialog'), response: literal('dismiss') }),
] };
const contentFormat: Schema = { enum: ['text', 'code', 'table', 'json'] };
const contentCursor: Schema = { ...text(128, 1), pattern: '^[A-Za-z0-9._:-]+$' };
const contentOptions = { format: contentFormat, heading: text(256, 1), cursor: contentCursor, maxChars: integer(256, MAX_CONTENT_CHARS) };
export const browserContentQuerySchema: Schema = { oneOf: [
  object({ ...contentOptions, within: identifier }, ['heading', 'cursor', 'maxChars']),
  object({ ...contentOptions, scope: { enum: ['main', 'document'] } }, ['heading', 'cursor', 'maxChars', 'scope']),
] };
const tabOperations: Schema[] = [
  object({ kind: literal('tab.snapshot'), content: browserContentQuerySchema }, ['content']),
  object({ kind: literal('tab.find'), query: browserFindQuerySchema }),
  object({ kind: literal('tab.act'), action: browserActionSchema }),
  object({ kind: literal('tab.actBatch'), actions: { type: 'array', items: browserActionSchema, minItems: 1, maxItems: MAX_ACTION_BATCH },
    snapshot: { type: 'boolean' } }, ['snapshot']),
  object({ kind: literal('tab.navigate'), url }),
  object({ kind: literal('tab.screenshot'), ref: identifier, format: literal('png') }, ['ref', 'format']),
  object({ kind: literal('tab.screenshot'), ref: identifier, format: literal('jpeg'), quality: integer(0, 100) }, ['ref', 'quality']),
  object({ kind: literal('tab.release') }),
];
const list = object({ kind: literal('tabs.list') });
// browser-identities-v1 (relay only, negotiated connections): `identity` names the browser identity of the new tab
// ("own" default | "once" | an owner identity id or exact name); main resolves it and checks the identity's access.
const plain = (maxLength: number): Schema => ({ ...text(maxLength, 1), pattern: '^[^\\u0000-\\u001f\\u007f]+$' });
const open = object({ kind: literal('tabs.open'), url, identity: plain(64), visible: { type: 'boolean' } }, ['identity', 'visible']);
const claim = object({ kind: literal('tabs.claim') });
// Direct claim (browser-identities-v1): main picks an owner tab in an identity open to the caller and grants it.
const claimDirect = object({ kind: literal('tabs.claim'), reason: plain(1000), urlHint: url }, ['urlHint']);
const identitiesList = object({ kind: literal('identities.list') });
// File commands are private to the negotiated relay and never added to provider requests.
const taskFileKind = literal('tab.files');
const taskFileName = { ...text(200, 1), pattern: '^(?!\\s)(?!.*[.\\s]$)[^\\x00-\\x1f\\x7f-\\x9f\\u202a-\\u202e\\u2066-\\u2069/\\\\:<>|"?*]+$' };
const taskDownloadId = { ...text(32, 32), pattern: '^[a-f0-9]{32}$' };
const taskFile = object({
  fileRef: { ...text(160, 1), pattern: '^cutex:(file/[A-Za-z0-9][A-Za-z0-9._-]{0,127}|artifact/af-[a-f0-9]{32}@[1-9][0-9]{0,15})$' },
  name: taskFileName, bytes: integer(0, 1024 ** 3), sha256: { ...text(64, 64), pattern: '^[0-9a-f]{64}$' },
});
const taskFileOperations = [
  object({ kind: taskFileKind, mode: literal('set'), ref: identifier, checkOnly: { type: 'boolean' },
    files: { type: 'array', minItems: 1, maxItems: 8, uniqueItems: true, items: taskFile } }, ['checkOnly']),
  object({ kind: taskFileKind, mode: literal('downloads') }),
  object({ kind: taskFileKind, mode: literal('cancelDownload'), downloadId: taskDownloadId }),
];
const taskDownload = { downloadId: taskDownloadId, name: taskFileName, receivedBytes: integer() };
const taskFileResults = [
  object({ kind: taskFileKind, mode: literal('set'), count: integer(1, 8), multiple: { type: 'boolean' }, selected: { type: 'boolean' } }),
  object({ kind: taskFileKind, mode: { enum: ['downloads', 'cancelDownload'] },
    downloads: { type: 'array', maxItems: 32, items: { oneOf: [
      object({ ...taskDownload, state: { enum: ['pending', 'transferring'] } }),
      object({ ...taskDownload, state: { enum: ['cancelled', 'failed'] }, reason: { enum: TASK_DOWNLOAD_FAILURES } }, ['reason']),
      object({ ...taskDownload, state: literal('completed'), file: taskFile }),
    ] } } }),
];
export const browserOperationSchema: Schema = { oneOf: [...tabOperations, list, open, claim, claimDirect, identitiesList, ...taskFileOperations] };
export const browserRequestSchema: Schema = { oneOf: [
  object({ ...requestContext, ...target, operation: { oneOf: tabOperations } }, ['turnId', 'tabRef']),
  object({ ...requestContext, operation: { oneOf: [list, open] } }, ['turnId']),
  object({ ...requestContext, guestId: identifier, tabRef: identifier, operation: claim }, ['turnId', 'tabRef']),
] };
const boolean: Schema = { type: 'boolean' };
const controlState = { checked: { enum: [true, false, 'mixed'] }, disabled: boolean, editable: boolean,
  selected: boolean, expanded: boolean, level: integer(1, 64) };
// url: a link's target / an image's source (browser-page-links-v1 hosts only).
const pageNode = object({ ref: identifier, role: text(MAX_ROLE_CODE_POINTS), name: text(MAX_NODE_TEXT_CODE_POINTS),
  value: text(MAX_NODE_TEXT_CODE_POINTS), truncated: literal(true), url, ...controlState },
  ['value', 'truncated', 'url', ...Object.keys(controlState)]);
export const evidenceArray: Schema = { type: 'array', maxItems: MAX_SELECT_VALUES, items: text(MAX_EVIDENCE_TEXT) };
const evidenceValue = { oneOf: [text(MAX_EVIDENCE_TEXT), boolean, evidenceArray] };
const receipt = { downAck: literal(true), upAck: literal(true), trustedEvent: literal(true), observed: literal(true),
  navigation: { enum: ['started', 'same_document', 'committed'] }, verified: boolean };
export const browserActionEvidenceSchema: Schema = { oneOf: [
  object({ ...receipt, before: evidenceValue, after: evidenceValue, changed: boolean },
    [...Object.keys(receipt), 'before', 'after', 'changed']),
  object({ ...receipt, redacted: literal(true) }, Object.keys(receipt)),
] };
const evidence = browserActionEvidenceSchema;
// identity: browser-identities-v1 hosts only.
const tabIdentity: Schema = { oneOf: [object({ kind: literal('owner'), name: text(40, 1) }), object({ kind: { enum: ['own', 'once'] } })] };
const tabSummary = object({ guestId: identifier, url, title: text(4096), pageGeneration: generation, tabRef: identifier, identity: tabIdentity }, ['tabRef', 'identity']);
const identityEntry = object({ id: identifier, kind: { enum: ['owner', 'own', 'once'] }, name: text(40, 1), confirmSends: { type: 'boolean' },
  signedInSites: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 253, pattern: '^\\.?[A-Za-z0-9.-]+$' }, maxItems: 50 } }, ['signedInSites']);
const snapshotFields = { pageGeneration: generation, snapshotId: generation, url,
  coverage: object({ status: literal('partial'), reason: literal('embedded_frames') }),
  nodes: { type: 'array', items: pageNode, maxItems: MAX_SNAPSHOT_NODES } as Schema, truncated: { type: 'boolean' } as Schema };
const screenshotFields = { kind: literal('tab.screenshot'), pageGeneration: generation, mimeType: { enum: ['image/png', 'image/jpeg'] } as Schema,
  data: { ...text(MAX_SCREENSHOT_BASE64_LENGTH, 4), pattern: '^[A-Za-z0-9+/]*={0,2}$', format: 'base64' } as Schema,
  width: integer(1, 32768), height: integer(1, 32768) };
const screenshotMetadataFields = {
  viewport: object({ width: positive(32768), height: positive(32768) }),
  captureRect: object({ x: finite(0, 32768), y: finite(0, 32768), width: positive(32768), height: positive(32768) }),
  imageScale: object({ x: positive(32768), y: positive(32768) }),
  displayScale: positive(1),
};
export const browserScreenshotMetadataSchema: Schema = object(screenshotMetadataFields);
const locatorMatch = object({
  count: integer(), matched: { type: 'boolean' }, elapsedMs: integer(),
  reason: { enum: ['not_found', 'ambiguous', 'hidden', 'disabled', 'covered', 'unstable', 'outside_viewport', 'limit'] },
  visible: { type: 'boolean' }, enabled: { type: 'boolean' }, text: text(4096),
  blocker: object({ role: text(MAX_ROLE_CODE_POINTS, 1), name: text(128) }),
}, ['reason', 'visible', 'enabled', 'text', 'blocker']);
const results: Schema[] = [
  object({ kind: literal('tab.snapshot'), ...snapshotFields }, ['coverage']),
  ...[true, false].map(more => object({
    kind: literal('tab.snapshot'), ...snapshotFields, nodes: { type: 'array', maxItems: 0 }, truncated: literal(more),
    content: object({ format: contentFormat, text: text(MAX_CONTENT_CHARS, more ? 1 : 0), offset: integer(),
      ...(more && { nextCursor: contentCursor }) }),
  }, ['coverage'])),
  object({ kind: literal('tab.find'), ...snapshotFields, nodes: { type: 'array', items: pageNode, maxItems: MAX_FIND_RESULTS },
    match: locatorMatch }, ['coverage', 'match']),
  // newTab (browser-page-links-v1 hosts only): the click opened a new tab, or main blocked the
  // page's attempt to open one (a fixed reason, never page data).
  object({ kind: literal('tab.act'), pageGeneration: generation, scroll: object({
    dx: integer(-Number.MAX_SAFE_INTEGER), dy: integer(-Number.MAX_SAFE_INTEGER), atEdge: { type: 'boolean' } }),
    navigation: { enum: ['started', 'same_document', 'committed'] },
    evidence, dialog: clickDialogResult,
    newTab: { oneOf: [literal(true), object({ blocked: { enum: [...BROWSER_POPUP_BLOCK_REASONS] } })] } }, ['scroll', 'newTab', 'navigation', 'evidence', 'dialog']),
  object({ kind: literal('tab.actBatch'), page: object({ pageGeneration: generation, url }), stopReason: literal('navigation_started'),
    snapshot: object({ kind: literal('tab.snapshot'), ...snapshotFields }, ['coverage']),
    steps: { type: 'array', minItems: 1, maxItems: MAX_ACTION_BATCH, items: { oneOf: [
      object({ status: literal('done'), evidence, dialog: clickDialogResult, value: { oneOf: [text(512), { type: 'boolean' }, { type: 'array', maxItems: 100, items: text(2048) }] } }, ['value', 'evidence', 'dialog']),
      object({ status: literal('not_run') }),
      object({ status: literal('failed'), evidence, dialog: clickDialogResult, code: { ...text(64, 1), pattern: '^[a-z][a-z0-9_]*$' }, kind: identifier, ref: identifier }, ['kind', 'ref', 'evidence', 'dialog']),
    ] } } }, ['page', 'stopReason', 'snapshot']),
  object({ kind: literal('tab.navigate'), pageGeneration: generation, url }),
  object(screenshotFields),
  object({ ...screenshotFields, ...screenshotMetadataFields }),
  object({ kind: literal('tab.release') }),
  object({ kind: literal('tabs.list'), tabs: { type: 'array', items: tabSummary, maxItems: 256 } }),
  // loadState: staged open (cutex design 059); sent only to hosts with browser-open-stages-v1.
  object({ kind: literal('tabs.open'), tab: tabSummary, loadState: { enum: ['loading', 'loaded'] } }, ['loadState']),
  object({ kind: literal('tabs.claim'), tab: tabSummary }),
  object({ kind: literal('identities.list'), identities: { type: 'array', items: identityEntry, maxItems: 66 } }),
];
export const browserOperationResultSchema: Schema = { oneOf: [...results, ...taskFileResults] };
export const browserResultSchema: Schema = { oneOf: [
  object({ ...requestRoute, type: literal('result'), requestId: identifier, status: literal('succeeded'), result: { oneOf: results } }),
  ...(['failed', 'cancelled', 'outcome_unknown'] as const).map(status => object({
    ...requestRoute, type: literal('result'), requestId: identifier, status: literal(status),
    error: object({ code: status === 'failed' ? { enum: BROWSER_ERROR_CODES.filter(code => !['cancelled', 'outcome_unknown'].includes(code)) }
      : literal(status), message: text(2048, 1) }),
  })),
] };
const endpoint = { ...text(256, 1), pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]*$' };
export const browserHelloSchema: Schema = { oneOf: [
  object({ ...requestRoute, type: literal('hello'), providerId: literal('inApp'), instanceId: identifier, endpoint }),
  object({ ...requestRoute, type: literal('hello'), providerId: literal('extension'), instanceId: identifier, endpoint,
    extensionOrigin: { ...text(64, 1), pattern: '^chrome-extension://[a-p]{32}/$' } }),
] };
export const browserMessageSchema: Schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://cutex.invalid/schema/browser-provider-v1.json',
  title: 'Cutex browser provider protocol v1 (frozen 2026-10-11)',
  oneOf: [browserRequestSchema, browserResultSchema, browserHelloSchema,
    object({ ...requestRoute, type: literal('hello.ack'), instanceId: identifier, endpoint, maxMessageBytes: integer(1, MAX_MESSAGE_BYTES) }),
    object({ ...requestRoute, type: literal('cancel'), requestId: identifier, cutexSessionId: identifier, reason: { enum: ['user_stop', 'deadline', 'lease_revoked'] } }),
    object({ ...requestRoute, type: literal('heartbeat'), nonce: identifier }),
    object({ ...requestRoute, type: literal('event'), eventSeq: generation, guestId: identifier, pageGeneration: generation,
      event: { enum: ['navigated', 'released', 'crashed', 'closed', 'debugger_detached'] } }),
  ],
};

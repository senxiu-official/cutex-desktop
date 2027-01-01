import { MAX_EVIDENCE_ARRAY_BYTES, MAX_EVIDENCE_TEXT, MAX_SELECT_VALUES } from '@cutex-desktop/browser-protocol';
import type { BrowserActionEvidence, BrowserActionReadback, BrowserPageNode } from '@cutex-desktop/browser-protocol';
import { exceedsCodePointLimit } from './limits.js';
import { EVIDENCE_FIELD_METADATA, FIELD_METADATA, PAYMENT_FIELD_NAME, SENSITIVE_AUTOCOMPLETE } from './page-functions.js';

/** Never infer permission to publish an AX value from a role alone. */
export function permitsControlValue(node: { nodeName?: unknown; attributes?: unknown } | undefined, evidence = false): boolean {
  const attributes = node?.attributes;
  if (!Array.isArray(attributes) || attributes.length % 2) return false;
  const attrs = new Map<string, string>();
  for (let i = 0; i < attributes.length; i += 2) {
    const key = attributes[i], value = attributes[i + 1];
    if (typeof key !== 'string' || typeof value !== 'string') return false;
    attrs.set(key.toLowerCase(), value.toLowerCase());
  }
  const name = String(node?.nodeName ?? '').toUpperCase();
  const pattern = evidence ? EVIDENCE_FIELD_METADATA : FIELD_METADATA;
  const keys = ['autocomplete','id','name','aria-label','placeholder'];
  if (evidence) keys.push('title','class','data-testid');
  return (['INPUT', 'TEXTAREA', 'SELECT'].includes(name) || attrs.has('contenteditable'))
    && attrs.get('type') !== 'password' && !attrs.has('data-sensitive')
    && !SENSITIVE_AUTOCOMPLETE.test(attrs.get('autocomplete') ?? '')
    && !['id','name'].some(key => PAYMENT_FIELD_NAME.test(attrs.get(key) ?? ''))
    && !keys.some(key => (attrs.get(key)?.length ?? 0) > 4096 || pattern.test(attrs.get(key) ?? ''));
}

/** Chromium uses tristate tokens for checked and plaintext / richtext for editable. */
export function controlState(properties: unknown): Partial<BrowserPageNode> {
  const state: Partial<BrowserPageNode> = {};
  if (!Array.isArray(properties)) return state;
  let readOnly = false;
  for (const property of properties) {
    const value: unknown = property?.value?.value;
    switch (property?.name) {
      case 'checked':
        if (value === 'mixed' || typeof value === 'boolean') state.checked = value;
        else if (value === 'true' || value === 'false') state.checked = value === 'true';
        break;
      case 'disabled': case 'selected': case 'expanded':
        if (typeof value === 'boolean') state[property.name as 'disabled' | 'selected' | 'expanded'] = value;
        break;
      case 'editable':
        if (typeof value === 'boolean') state.editable = value;
        else if (value === 'plaintext' || value === 'richtext') state.editable = true;
        break;
      case 'readonly': readOnly = value === true; break;
      case 'level':
        if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 64) state.level = value;
    }
  }
  if (readOnly || state.disabled && state.editable) state.editable = false;
  return state;
}

const encoder = new TextEncoder();
function fits(value: BrowserActionReadback): boolean {
  if (typeof value === 'boolean') return true;
  if (typeof value === 'string') return !exceedsCodePointLimit(value, MAX_EVIDENCE_TEXT);
  if (!Array.isArray(value) || value.length > MAX_SELECT_VALUES) return false;
  let bytes = 0;
  for (const item of value) {
    if (typeof item !== 'string' || exceedsCodePointLimit(item, MAX_EVIDENCE_TEXT)
      || (bytes += encoder.encode(item).byteLength) > MAX_EVIDENCE_ARRAY_BYTES) return false;
  }
  return true;
}

/** One operation only. A partial acknowledgement can outlive the old document. Keep raw
 * values out of the interrupt path and publish a comparison only after both privacy checks. */
export class ActionEvidence {
  private readonly facts: BrowserActionEvidence = {};
  constructor(private readonly progress?: (facts: BrowserActionEvidence) => void) {}
  private report(): void {
    const { before, after, changed, ...facts } = this.facts;
    this.progress?.(facts);
  }
  record(fact: 'downAck' | 'upAck' | 'trustedEvent' | 'observed'): void {
    if (this.facts[fact]) return;
    this.facts[fact] = true;
    this.report();
  }
  navigate(navigation: NonNullable<BrowserActionEvidence['navigation']>): void {
    this.facts.navigation = navigation;
    this.report();
  }
  compare(before: BrowserActionReadback | undefined, after: BrowserActionReadback | undefined,
    sensitive: boolean, verified?: boolean): void {
    if (after !== undefined) this.facts.observed = true;
    if (verified !== undefined) this.facts.verified = verified;
    if (sensitive || before !== undefined && !fits(before) || after !== undefined && !fits(after)) {
      this.facts.redacted = true;
      this.report();
      return;
    }
    if (after === undefined) return;
    this.report();
    this.facts.after = after;
    if (before !== undefined) {
      this.facts.before = before;
      this.facts.changed = JSON.stringify(before) !== JSON.stringify(after);
    }
  }
  attach<T extends object>(target: T): T {
    if (Object.keys(this.facts).length) Object.assign(target, { evidence: { ...this.facts } });
    return target;
  }
}

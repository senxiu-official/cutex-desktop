import { describe, expect, it } from 'vitest';
import { decodeBrowserMessage, encodeBrowserMessage, parseBrowserActionEvidence, parseBrowserOperation,
  parseBrowserOperationResult, ProtocolError, type BrowserOperationResult } from '../src';

const snapshot = (fields: object) => ({ kind: 'tab.snapshot' as const, snapshotId: 1, pageGeneration: 1,
  url: 'about:blank', nodes: [{ ref: 'a', name: '', role: 'checkbox', ...fields }], truncated: false });
const act = (evidence: unknown) => ({ kind: 'tab.act', pageGeneration: 1, evidence });
const batch = (evidence: unknown) => ({ kind: 'tab.actBatch', steps: [{ status: 'done', evidence },
  { status: 'failed', code: 'outcome_unknown', evidence }, { status: 'not_run' }] });
const message = (result: BrowserOperationResult) => {
  if (result.kind === 'tab.files') throw Error('Relay-only receipt in a provider frame');
  return { protocolVersion: 1, type: 'result', hostId: 'h', deviceId: 'd',
    requestId: 'r', providerId: 'inApp', connectionGeneration: 1, status: 'succeeded', result } as const;
};

describe('browser-action-evidence-v1 wire', () => {
  it.each([true, false, 'mixed'])('preserves checked=%s, explicit false and missing states', checked => {
    const page = snapshot({ checked, disabled: false, editable: false, expanded: false, selected: true, level: 64 });
    for (const result of [page, { ...page, kind: 'tab.find' }, { ...batch({}), snapshot: page }, snapshot({})]) {
      const envelope = message(parseBrowserOperationResult(result));
      expect(decodeBrowserMessage(encodeBrowserMessage(envelope))).toEqual(envelope);
    }
  });
  it.each([{ checked: 'true' }, { disabled: 0 }, { editable: null }, { expanded: 'false' }, { selected: 1 },
    { level: 0 }, { level: 65 }, { level: 2.5 }, { enabled: true }])('rejects node %j', fields => {
    expect(() => parseBrowserOperationResult(snapshot(fields))).toThrow(ProtocolError);
  });
  const full = '😀'.repeat(512);
  it.each([{ before: '', after: full }, { before: false, after: true, changed: true, verified: false },
    { before: [], after: Array(100).fill('') }, { before: [full], after: ['中'.repeat(512), 'a'.repeat(512)] },
    { redacted: true, observed: true }, { downAck: true, upAck: true, navigation: 'same_document' }])(
    'round trips exact boundaries %#', evidence => {
      for (const result of [act(evidence), batch(evidence)]) {
        const envelope = message(parseBrowserOperationResult(result));
        expect(decodeBrowserMessage(encodeBrowserMessage(envelope))).toEqual(envelope);
      }
    });
  it.each([{ downAck: false }, { upAck: 1 }, { observed: false }, { trustedEvent: false }, { verified: 1 },
    { redacted: false }, { redacted: true, before: '' }, { redacted: true, after: false }, { redacted: true, changed: false },
    { navigation: 'loaded' }, { after: 1 }, { before: null }, { before: [false] }, { extra: true }, { after: full + 'x' },
    { before: [full, 'a'] }, { after: ['a'.repeat(513)] }, { after: Array(101).fill('') }, { before: Array(1) }])(
    'rejects malformed or over-budget evidence %#', evidence => {
      expect(() => parseBrowserActionEvidence(evidence)).toThrow(ProtocolError);
      for (const result of [act(evidence), batch(evidence)]) {
        expect(() => parseBrowserOperationResult(result)).toThrow(ProtocolError);
        expect(() => encodeBrowserMessage(message(result as BrowserOperationResult))).toThrow(ProtocolError);
      }
    });
  it('never accepts input evidence, a fabricated not_run receipt, or accessor values', () => {
    expect(() => parseBrowserOperation({ kind: 'tab.act', action: { kind: 'check', ref: 'a', evidence: {} } })).toThrow();
    expect(() => parseBrowserOperationResult({ kind: 'tab.actBatch', steps: [{ status: 'not_run', evidence: {} }] })).toThrow();
    let calls = 0;
    expect(() => parseBrowserActionEvidence({ get before() { calls++; return 'x'; } })).toThrow();
    expect(calls).toBe(0);
  });
});

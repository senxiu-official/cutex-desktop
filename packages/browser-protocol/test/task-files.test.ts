import { describe, expect, it } from 'vitest';
import {
  hasSideEffects, parseBrowserMessage, parseBrowserOperation, parseBrowserOperationResult, transitionRequest,
} from '../src';

const file = { fileRef: 'cutex:file/f1', name: '计划.docx', bytes: 8, sha256: 'a'.repeat(64) };
const artifact = 'cutex:artifact/af-' + 'b'.repeat(32) + '@';
const set = { kind: 'tab.files', mode: 'set', ref: 'file-ref', files: [file] } as const;
const download = { downloadId: 'c'.repeat(32), name: file.name, receivedBytes: file.bytes };
const list = { kind: 'tab.files', mode: 'downloads' } as const;
const cancel = { kind: 'tab.files', mode: 'cancelDownload', downloadId: download.downloadId } as const;

describe('private browser file relay', () => {
  it('accepts pinned metadata and equal names without requiring a path', () => {
    const op = { ...set, files: [file, { ...file, fileRef: artifact + '1' }] };
    expect(parseBrowserOperation(op)).toEqual(op);
    for (const input of [set, { ...set, checkOnly: true }, list, cancel]) {
      const op = parseBrowserOperation(input);
      expect(hasSideEffects(op)).toBe(input === set || input === cancel);
      expect(transitionRequest('running', 'disconnect', op)).toBe(hasSideEffects(op) ? 'outcome_unknown' : 'failed');
    }
  });
  it.each([
    { ...set, path: 'D:/data' }, { ...list, guestId: 'other' }, { ...cancel, downloadId: '..' },
    { ...set, files: [] }, { ...set, files: [file, file] },
    { ...set, files: Array.from({ length: 9 }, (_, i) => ({ ...file, fileRef: 'cutex:file/f' + i })) },
    ...[{ path: '/tmp/data' }, { fileRef: '../x' }, { fileRef: artifact + 'latest' }, { fileRef: artifact + '01' },
      { fileRef: 'cutex:file/../x' }, { name: 'a/b' }, { name: 'a\\b' }, { name: 'z\u202ex' }, { name: '..' },
      { name: 'x:ads' }, { name: 'a'.repeat(201) }, { name: 'data.' }, { bytes: -1 }, { bytes: 2 ** 30 + 1 },
      { sha256: 'A'.repeat(64) }].map(change => ({ ...set, files: [{ ...file, ...change }] })),
  ])('rejects non-relay or unbounded input %#', input => expect(() => parseBrowserOperation(input)).toThrow());
  it('keeps file commands and file receipts out of the extension wire', () => {
    const route = { protocolVersion: 1, requestId: 'r1', hostId: 'host-1', deviceId: 'device-1',
      providerId: 'inApp', connectionGeneration: 1 };
    const request = { ...route, type: 'request', cutexSessionId: 'session-1', turnId: 'turn-1', guestId: 'guest-1',
      leaseId: 'lease-1', pageGeneration: 1, deadline: '2026-10-10T12:00:00.000Z' };
    const success = { ...route, type: 'result', status: 'succeeded' };
    for (const frame of [request, success]) {
      const key = frame === request ? 'operation' : 'result';
      expect(() => parseBrowserMessage({ ...frame, [key]: { kind: 'tab.release' } })).not.toThrow();
      expect(() => parseBrowserMessage({ ...frame, [key]: frame === request ? set : { ...list, downloads: [] } })).toThrow();
    }
  });
  it('only completed downloads carry a reference and failures have fixed reasons', () => {
    const parse = (value: object) => parseBrowserOperationResult({ ...list, downloads: [{ ...download, ...value }] });
    expect(parse({ state: 'completed', file })).toBeDefined();
    expect(parse({ state: 'failed', reason: 'permission_denied' })).toBeDefined();
    expect(() => parse({ state: 'failed', reason: 'opaque_service_error' })).toThrow();
    expect(() => parse({ state: 'cancelled', file })).toThrow();
    expect(() => parse({ state: 'pending', file })).toThrow();
    expect(() => parse({ state: 'completed' })).toThrow();
    expect(() => parse({ state: 'transferring', path: 'data' })).toThrow();
  });
});

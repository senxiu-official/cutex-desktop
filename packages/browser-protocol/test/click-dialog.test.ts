import { describe, expect, it } from 'vitest';
import { MAX_DIALOG_TEXT_CODE_POINTS, parseBrowserAction, parseBrowserOperation, parseBrowserOperationResult } from '../src';

const limit = '🙂'.repeat(MAX_DIALOG_TEXT_CODE_POINTS);
const prompt = { type: 'prompt', response: 'accept' };
const click = (dialog: unknown) => ({ kind: 'click', ref: 'ref', dialog });
const receipt = { matched: true, handled: true, responseApplied: true, expired: false };
const result = (dialog: unknown) => ({ kind: 'tab.act', pageGeneration: 1, dialog });
const batch = (dialog: unknown) => ({ kind: 'tab.actBatch', steps: [{ status: 'done', dialog }] });
const invalid = (fn: () => unknown) => expect(fn).toThrow(expect.objectContaining({ code: 'invalid_request' }));

describe('browser-click-dialog-v1', () => {
  it.each([
    { ...prompt, message: limit, text: limit, timeoutMs: 5000 },
    { ...prompt, text: '', message: '', timeoutMs: 1 },
    { type: 'confirm', response: 'accept' }, { type: 'alert', response: 'dismiss' },
    { type: 'alert', response: 'accept' }, { type: 'confirm', response: 'dismiss' },
    { type: 'prompt', response: 'dismiss' },
  ])('accepts $type / $response (#$#) on a single and batch click', dialog => {
    const action = click(dialog);
    const operation = { kind: 'tab.actBatch', actions: [action] };
    expect(parseBrowserAction(action)).toEqual(action);
    expect(parseBrowserOperation(operation)).toEqual(operation);
  });
  it.each([
    null, undefined, [], {}, { type: 'prompt' }, { response: 'accept' }, { ...prompt, type: 'beforeunload' },
    { ...prompt, response: 'reject' }, { ...prompt, promptText: '' }, { ...prompt, dialogId: 'id' },
    { ...prompt, type: 'confirm', text: '' }, { ...prompt, type: 'alert', text: 'secret' },
    { ...prompt, response: 'dismiss', text: '' }, { ...prompt, text: limit + 'x' }, { ...prompt, message: limit + 'x' },
    { ...prompt, message: 1 }, { ...prompt, text: null }, { ...prompt, script: 'x' },
    ...[0, -1, 1.5, 5001, 1e9, NaN, Infinity, '5', null].map(timeoutMs => ({ ...prompt, timeoutMs })),
  ])('rejects invalid policy #%# before dispatch', dialog => {
    invalid(() => parseBrowserAction(click(dialog)));
    invalid(() => parseBrowserOperation({ kind: 'tab.actBatch', actions: [click(dialog)] }));
  });
  it('keeps the old preset and other actions disjoint', () => {
    invalid(() => parseBrowserAction({ kind: 'dialog', response: 'accept', text: 'x' }));
    invalid(() => parseBrowserAction({ ...click(prompt), kind: 'hover' }));
    invalid(() => parseBrowserAction({ ...click(prompt), kind: 'fill', text: 'x' }));
    expect(parseBrowserAction({ kind: 'dialog', response: 'accept', promptText: 'x' })).not.toHaveProperty('dialog');
  });
  it.each([':', '.', '-', '_', 'aZ09.:-_'.repeat(16)])('allows opaque id %s', dialogId => {
    const dialog = { ...receipt, dialogId, actualType: 'prompt' };
    expect(parseBrowserOperationResult(result(dialog))).toEqual(result(dialog));
    expect(parseBrowserOperationResult(batch(dialog))).toEqual(batch(dialog));
  });
  it.each([
    {}, null, { ...receipt, matched: 'true' }, { ...receipt, responseApplied: null },
    { ...receipt, expired: 1 }, { ...receipt, handled: undefined }, { ...receipt, actualType: 'other' },
    { ...receipt, reason: 'ok' }, { ...receipt, message: 'secret' }, { ...receipt, text: 'x' },
    { ...receipt, triggerRequestId: 'x' }, { ...receipt, promptText: 'x' },
    ...['', 'a'.repeat(129), 'x/y', 'a b', 'x\n', '我', 2].map(dialogId => ({ ...receipt, dialogId })),
  ])('rejects malformed receipt #%# on both paths', dialog => {
    invalid(() => parseBrowserOperationResult(result(dialog)));
    invalid(() => parseBrowserOperationResult(batch(dialog)));
  });
  it('allows safe failure evidence but never on an unexecuted step', () => {
    const dialog = { matched: false, handled: true, responseApplied: false, expired: false, actualType: 'beforeunload', reason: 'mismatch' };
    const step = { status: 'failed', code: 'outcome_unknown', dialog };
    expect(parseBrowserOperationResult({ kind: 'tab.actBatch', steps: [step] })).toHaveProperty('steps.0.dialog', dialog);
    invalid(() => parseBrowserOperationResult({ kind: 'tab.actBatch', steps: [{ status: 'not_run', dialog }] }));
  });
});

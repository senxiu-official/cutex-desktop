import { MAX_DIALOG_POLICY_MS, MAX_DIALOG_TEXT_CODE_POINTS, ProtocolError, type BrowserClickDialog, type BrowserClickDialogResult } from '@cutex-desktop/browser-protocol';
import { exceedsCodePointLimit } from './limits.js';

type Reason = NonNullable<BrowserClickDialogResult['reason']>;
type Fields = Record<string, unknown>;

/** The sole binding is private to the executor's isolated main-frame world.
 * A trusted down on the checked target must precede a dialog. A different
 * pointer gesture during the wait disarms the click. No page data crosses. */
export const ARM_DIALOG_POINTER = `function(name, x, y) {
  const notify = window[name], node = this, root = node.getRootNode();
  if (typeof notify !== 'function') throw new Error('Missing input observer');
  delete window[name];
  const listener = event => {
    if (!event.isTrusted) return;
    const hit = event.button === 0 && event.pointerType === 'mouse'
      && Math.abs(event.clientX - x) < 1 && Math.abs(event.clientY - y) < 1
      && (event.target === node || node.contains(event.target));
    notify(hit ? 'down' : 'other');
  };
  root.addEventListener('pointerdown', listener, true);
  const cleanup = () => root.removeEventListener('pointerdown', listener, true);
  setTimeout(cleanup, 10000);
  return { cleanup };
}`;

interface Binding {
  frameId: string;
  url: string;
  now(): number;
  deadline: number;
  signal: AbortSignal;
  authorize(): Promise<void>;
  check(): void;
  respond(params: Fields): Promise<unknown>;
  blocked(): void;
}

const ACK_MS = 1000;
const RECEIPT_RESERVE_MS = 250;
const actualType = (value: unknown) =>
  value === 'alert' || value === 'prompt' || value === 'confirm' || value === 'beforeunload' ? value : undefined;

/**
 * One press on one executor. Chromium has no dialog id in handleJavaScriptDialog.
 * Claim the first opening synchronously, fence every async continuation on close,
 * and never retry a response (even a lost ack might have closed the dialog).
 */
export class ClickDialog {
  readonly result: Promise<BrowserClickDialogResult>;
  private resolve!: (value: BrowserClickDialogResult) => void;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly expires: number;
  private readonly limit: number;
  private readonly receipt: BrowserClickDialogResult = {
    matched: false, handled: false, responseApplied: false, expired: false,
  };
  private done = false;
  private pressed = false;
  private sent?: 'accept' | 'dismiss';
  private closed = false;
  private acknowledged = false;
  private openedFrame?: string;
  private promptText?: string;
  private readonly abort = () => this.end('cancelled');

  /** A batch can lose the release ack after the dialog was already confirmed. */
  get settled(): BrowserClickDialogResult | undefined { return this.done ? { ...this.receipt } : undefined; }

  constructor(private readonly expected: BrowserClickDialog, private readonly binding: Binding) {
    this.result = new Promise(resolve => { this.resolve = resolve; });
    const start = binding.now();
    this.limit = binding.deadline - RECEIPT_RESERVE_MS;
    if (this.limit <= start) throw new ProtocolError('deadline_exceeded', 'No time remains to handle a dialog');
    this.expires = Math.min(this.limit, start + (expected.timeoutMs ?? MAX_DIALOG_POLICY_MS));
    binding.signal.addEventListener('abort', this.abort, { once: true });
    this.timer = setTimeout(() => this.end(this.receipt.dialogId ? 'expired' : 'not_opened'), Math.max(0, this.expires - start));
  }

  /** False delegates this separate event to the executor's default dismissal. */
  opening(params: Fields): boolean {
    if (this.done) return false;
    if (this.receipt.dialogId) {
      // A successor before the close notification invalidates any pending decision.
      if (!this.closed) this.finish('response_failed');
      return false;
    }
    this.receipt.dialogId = globalThis.crypto.randomUUID();
    this.openedFrame = typeof params.frameId === 'string' ? params.frameId : undefined;
    const type = actualType(params.type);
    if (type) this.receipt.actualType = type;
    if (!this.pressed) this.end('trigger_failed');
    else if (this.expired()) this.end('expired');
    else if (params.frameId !== this.binding.frameId || typeof params.url !== 'string'
      || params.url.split('#', 1)[0] !== this.binding.url.split('#', 1)[0]
      || type !== this.expected.type || typeof params.message !== 'string'
      || (this.expected.message !== undefined && params.message !== this.expected.message)) this.send('mismatch');
    else {
      this.receipt.matched = true;
      if (type === 'prompt' && this.expected.response === 'accept') {
        // Omitting promptText in Electron sends an empty string even when the
        // page supplied a default. Only use the default of this matched event.
        const text = this.expected.text ?? (params.defaultPrompt === undefined ? '' : params.defaultPrompt);
        if (typeof text !== 'string' || exceedsCodePointLimit(text, MAX_DIALOG_TEXT_CODE_POINTS)) {
          this.send('response_failed');
          return true;
        }
        this.promptText = text;
      }
      void this.decide();
    }
    return true;
  }

  pointer(hit: boolean): void {
    if (this.pressed || !hit) this.end('cancelled');
    else this.pressed = true;
  }

  closing(params: Fields): void {
    if (this.done || !this.receipt.dialogId || this.closed) return;
    this.closed = true;
    if (!this.sent) { this.finish('cancelled'); return; }
    const accepted = this.sent === 'accept';
    if ((this.openedFrame && params.frameId !== this.openedFrame) || params.result !== accepted
      || (accepted && this.promptText !== undefined && params.userInput !== this.promptText)) {
      this.finish('response_failed');
      return;
    }
    this.confirm();
  }

  /** Invalidation can dismiss a still-open dialog, never accept or send another response. */
  end(reason: Reason): void {
    if (this.done || this.sent) return;
    if (reason === 'expired' || reason === 'not_opened') this.receipt.expired = true;
    if (this.receipt.dialogId) this.send(reason);
    else this.finish(reason);
  }

  private expired(): boolean { return this.binding.now() >= this.expires; }
  private async decide(): Promise<void> {
    try {
      await this.binding.authorize();
      if (this.done || this.sent) return;
      this.binding.check();
      if (this.expired()) this.end('expired');
      else this.send();
    } catch { this.end('cancelled'); }
  }
  private send(reason?: Reason): void {
    if (this.done || this.sent || this.closed) return;
    if (reason) this.receipt.reason = reason;
    this.sent = reason ? 'dismiss' : this.expected.response;
    const accept = this.sent === 'accept';
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.finish('response_failed'), Math.max(0, Math.min(ACK_MS, this.limit - this.binding.now())));
    try {
      const sent = this.binding.respond({ accept,
        ...(accept && this.promptText !== undefined && { promptText: this.promptText }) });
      void Promise.resolve(sent).then(() => {
        this.acknowledged = true;
        this.confirm();
      }, () => this.finish('response_failed'));
    } catch { this.finish('response_failed'); }
  }
  private confirm(): void {
    if (this.done || !this.closed || !this.acknowledged) return;
    this.receipt.handled = true;
    this.receipt.responseApplied = !this.receipt.reason;
    this.finish();
  }
  private finish(reason?: Reason): void {
    if (this.done) return;
    this.done = true;
    this.promptText = undefined;
    if (reason) this.receipt.reason = reason;
    clearTimeout(this.timer);
    this.binding.signal.removeEventListener('abort', this.abort);
    this.resolve(this.receipt);
    // A failed response can leave Input.dispatchMouseEvent waiting for a modal
    // that never closed. Stop that wait without sending a second response.
    if (reason === 'response_failed' && this.sent && !this.closed) this.binding.blocked();
  }
}

import type { BrowserNativeDesk } from "../../shared/browserNativeTabs";

/** One bounded long poll per guest. The renderer requests the next frame only after consuming the last reply. */
export class CarrierPreview {
  private wait?: { desk: BrowserNativeDesk; valid(): boolean; edge: number; finish(image: string | null): void };
  private dirty = true;
  constructor(private readonly invalidate: () => void, private readonly discard: () => void) {}

  pull(desk: BrowserNativeDesk, edge: number, refresh: boolean, valid: () => boolean): Promise<string | null> | null {
    if (!edge) {
      if (this.wait?.desk === desk) this.cancel();
      return null;
    }
    if (!valid()) return null;
    this.cancel();
    return new Promise(resolve => {
      const timer = setTimeout(() => this.cancel(), 2000);
      timer.unref?.();
      this.wait = { desk, edge, valid, finish: image => {
        clearTimeout(timer);
        this.wait = undefined;
        resolve(image);
      } };
      // A static page may have completed its last paint while the card was hidden or the renderer was busy.
      if (refresh || this.dirty) {
        this.dirty = false;
        try { this.invalidate(); } catch { this.cancel(); }
      }
    });
  }
  cancel(): void {
    if (!this.wait) return;
    this.wait.finish(null);
    this.discard();
  }
  wanted(): boolean {
    if (this.wait?.valid()) return true;
    this.cancel();
    this.dirty = true;
    return false;
  }
  send(image: string): void {
    if (this.wanted()) this.wait?.finish(image);
  }
  get edge(): number | undefined { return this.wait?.edge; }
}

/** One synchronous JPEG at a time, with a gap for input and other work even after a slow encode.
 * A carrier enqueues its stable emit callback once and retains only its latest paint. */
export class PreviewQueue {
  private readonly ready = new Set<() => void>();
  private timer?: ReturnType<typeof setTimeout>;
  private next = 0;
  add(emit: () => void): void {
    this.ready.add(emit);
    this.schedule();
  }
  remove(emit: () => void): void {
    if (this.ready.delete(emit) && !this.ready.size) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }
  private schedule(): void {
    if (!this.ready.size || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const emit = this.ready.values().next().value;
      if (!emit) return;
      this.ready.delete(emit);
      emit();
      this.next = performance.now() + 40;
      this.schedule();
    }, Math.max(0, this.next - performance.now()));
    this.timer.unref?.();
  }
}

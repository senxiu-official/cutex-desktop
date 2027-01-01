/**
 * Route C (VM finding 2026-12-08): a press on a native page right after the owner's input in the app. The app's click
 * may be opening an overlay over the page; until main has hidden the page for it, a second fast press (a double click)
 * still lands in the page. So main holds the owner's presses on a native page that come soon after app input in the
 * same window, asks the app renderer to confirm its reaction is on screen (one frame), then:
 * - an overlay hid the target page: its held presses are dropped;
 * - nothing opened: they are replayed to the page in order (same coordinates, buttons, click counts).
 * A cap replays them when the renderer does not answer. Presses with no app input just before pass, and so do replays.
 * The release of a press whose down reached the page (directly or replayed) always passes: holding or dropping it would
 * leave the page pressed. Moves wait behind held presses (in order, so a drag keeps its start) and otherwise pass;
 * wheel and keys always pass. Pure state: install.ts wires the Electron events and the replay.
 */
export interface HeldInput { type: string; [key: string]: unknown }
export interface NativeHoldOps<W> {
  now(): number;
  setTimer(run: () => void, ms: number): unknown;
  clearTimer(timer: unknown): void;
  /** This native view is hidden for an app overlay in its window. */
  occluded(window: W, guestId: string): boolean;
  /** Ask the app renderer of `window` to confirm (settled(nonce)) once its reaction to earlier input is drawn. */
  probe(window: W, nonce: number): boolean;
  /** Send a held press to the page again (its before-mouse-event sees it as a replay). */
  replay(guestId: string, input: HeldInput): void;
}
export type NativeHoldDecision = "pass" | "hold";

/** A press within this time after app input in the window is held. */
export const NATIVE_HOLD_ARM_MS = 750;
/** The renderer did not confirm: replay (or drop when occluded) after this long. */
export const NATIVE_HOLD_CAP_MS = 300;
/** At most this many held presses per window (a held burst beyond it is dropped). */
export const NATIVE_HOLD_MAX = 16;
/** At most this many held moves per window behind held presses (further moves are dropped; the next one carries the position). */
export const NATIVE_HOLD_MOVES_MAX = 256;
const PRESSES = new Set(["mouseDown", "mouseUp", "contextMenu"]);

type Held = { guestId: string; input: HeldInput; nonce: number; move?: true };
type WindowState = { armedUntil: number; inputSinceProbe: boolean; nonce: number; probing: boolean; held: Held[]; cap?: unknown };

export class NativeInputHold<W> {
  private readonly windows = new Map<W, WindowState>();
  private nonces = 0;
  private replaying = false;
  /** Measured hold times (ms) of replayed presses, for QA. */
  readonly delays: number[] = [];
  private readonly heldAt = new WeakMap<Held, number>();
  /** guest + button of presses whose down reached the page and whose up has not come yet. */
  private readonly downs = new Set<string>();
  constructor(private readonly ops: NativeHoldOps<W>) {}

  /** The owner pressed a mouse button or a key in the app document of `window`. */
  appInput(window: W): void {
    const state = this.state(window);
    state.armedUntil = this.ops.now() + NATIVE_HOLD_ARM_MS;
    if (state.probing) state.inputSinceProbe = true;
  }
  /** An owner mouse event for a native page shown in `window`: pass it on, or hold it (the caller prevents it). */
  pageMouse(window: W, guestId: string, input: HeldInput): NativeHoldDecision {
    const key = `${guestId} ${String(input.button ?? "left")}`;
    if (this.replaying) {
      if (input.type === "mouseDown") this.downs.add(key);
      else if (input.type === "mouseUp") this.downs.delete(key);
      return "pass";
    }
    const state = this.windows.get(window);
    if (input.type === "mouseMove") {
      // A move waits only behind held presses of this window, so it cannot overtake the down of a drag.
      if (!state || state.held.length === 0) return "pass";
      if (state.held.filter(held => held.move).length < NATIVE_HOLD_MOVES_MAX) state.held.push({ guestId, input: { ...input }, nonce: state.nonce, move: true });
      return "hold";
    }
    if (!PRESSES.has(input.type)) return "pass";
    // The page has this button down: its up goes to the page whatever the app does meanwhile.
    if (input.type === "mouseUp" && this.downs.delete(key)) return "pass";
    const pass = (): NativeHoldDecision => { if (input.type === "mouseDown") this.downs.add(key); return "pass"; };
    if (!state) return pass();
    const armed = state.armedUntil > this.ops.now();
    // Keep order: once something of this window waits, later presses wait behind it.
    if (!armed && state.held.length === 0) return pass();
    if (state.held.filter(held => !held.move).length >= NATIVE_HOLD_MAX) return "hold";
    // A new probe when none runs, or app input came after the running one was sent.
    if (!state.probing || state.inputSinceProbe) {
      state.nonce = ++this.nonces;
      state.inputSinceProbe = false;
      state.probing = this.ops.probe(window, state.nonce);
    }
    const held: Held = { guestId, input: { ...input }, nonce: state.nonce };
    this.heldAt.set(held, this.ops.now());
    state.held.push(held);
    if (state.cap === undefined) state.cap = this.ops.setTimer(() => { state.cap = undefined; state.probing = false; this.release(window, Infinity); }, NATIVE_HOLD_CAP_MS);
    return "hold";
  }
  /** The app renderer drew its reaction to input up to probe `nonce`. */
  settled(window: W, nonce: number): void {
    const state = this.windows.get(window);
    if (!state || !Number.isSafeInteger(nonce) || nonce > state.nonce) return;
    if (nonce === state.nonce) {
      state.probing = false;
      if (!state.inputSinceProbe) state.armedUntil = 0;
    }
    this.release(window, nonce);
  }
  /** Discard input to a newly obscured or moved page. A window-wide teardown can discard the entire queue. */
  occluded(window: W, guestId?: string): void {
    const state = this.windows.get(window);
    if (!state) return;
    if (guestId === undefined) this.drop(state);
    else {
      state.held = state.held.filter(held => held.guestId !== guestId);
      if (state.held.length === 0) this.stopCap(state);
    }
  }
  /** The window is gone (closed, reloaded): nothing held there is replayed. */
  windowGone(window: W): void {
    const state = this.windows.get(window);
    if (!state) return;
    this.drop(state);
    this.windows.delete(window);
  }
  /** Held inputs (QA / tests). */
  held(window: W): number { return this.windows.get(window)?.held.length ?? 0; }
  /** The browser module goes away: stop every cap timer and forget all state (nothing is replayed). */
  dispose(): void {
    for (const state of this.windows.values()) this.drop(state);
    this.windows.clear();
    this.downs.clear();
  }

  private release(window: W, upTo: number): void {
    const state = this.windows.get(window);
    if (!state) return;
    const now = this.ops.now();
    const due = state.held.filter(held => held.nonce <= upTo);
    state.held = state.held.filter(held => held.nonce > upTo);
    if (state.held.length === 0) this.stopCap(state);
    this.replaying = true;
    try {
      for (const held of due) {
        if (this.ops.occluded(window, held.guestId)) continue;
        if (!held.move) this.delays.push(now - (this.heldAt.get(held) ?? now));
        try { this.ops.replay(held.guestId, held.input); } catch { /* The page went away meanwhile. */ }
      }
    } finally { this.replaying = false; }
    if (this.delays.length > 64) this.delays.splice(0, this.delays.length - 64);
  }
  private drop(state: WindowState): void {
    state.held = [];
    this.stopCap(state);
  }
  private stopCap(state: WindowState): void {
    if (state.cap !== undefined) { this.ops.clearTimer(state.cap); state.cap = undefined; }
  }
  private state(window: W): WindowState {
    let state = this.windows.get(window);
    if (!state) this.windows.set(window, state = { armedUntil: 0, inputSinceProbe: false, nonce: 0, probing: false, held: [] });
    return state;
  }
}

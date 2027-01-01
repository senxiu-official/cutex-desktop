// Route C, VM finding 2026-12-08: the owner's press on a native page right after app input waits for the app's
// reaction; dropped when an overlay hid the page, replayed otherwise (main/browser/nativeInputHold.ts).
import { describe, expect, it } from "vitest";
import { NATIVE_HOLD_ARM_MS, NATIVE_HOLD_CAP_MS, NATIVE_HOLD_MAX, NATIVE_HOLD_MOVES_MAX, NativeInputHold } from "../src/main/browser/nativeInputHold";

function setup(options: { probeAnswers?: boolean } = {}) {
  let now = 1000;
  const timers: Array<{ at: number; run(): void; live: boolean }> = [];
  const occluded = new Set<string>();
  const probes: Array<[string, number]> = [];
  const replays: Array<[string, Record<string, unknown>]> = [];
  const hold: NativeInputHold<string> = new NativeInputHold<string>({
    now: () => now,
    setTimer: (run, ms) => { const timer = { at: now + ms, run, live: true }; timers.push(timer); return timer; },
    clearTimer: timer => { (timer as { live: boolean }).live = false; },
    occluded: (window, guestId) => occluded.has(window) || occluded.has(`${window}:${guestId}`),
    probe: (window, nonce) => { probes.push([window, nonce]); return options.probeAnswers ?? true; },
    replay: (guestId, input) => {
      replays.push([guestId, input]);
      // A replay comes back through before-mouse-event: it must pass.
      expect(hold.pageMouse("main", guestId, input as never)).toBe("pass");
    },
  });
  const advance = (ms: number) => { now += ms; for (const timer of timers) if (timer.live && timer.at <= now) { timer.live = false; timer.run(); } };
  const down = (x = 10) => ({ type: "mouseDown", x, y: 20, button: "left", clickCount: 1 });
  const up = (x = 10) => ({ type: "mouseUp", x, y: 20, button: "left", clickCount: 1 });
  const live = () => timers.filter(timer => timer.live).length;
  return { hold, occluded, probes, replays, advance, down, up, live };
}

describe("native page presses right after app input (route C)", () => {
  it("passes presses with no app input just before, and moves, wheel and keys always", () => {
    const { hold, down } = setup();
    expect(hold.pageMouse("main", "g1", down())).toBe("pass");
    hold.appInput("main");
    for (const type of ["mouseMove", "mouseWheel", "mouseEnter", "mouseLeave"]) expect(hold.pageMouse("main", "g1", { type })).toBe("pass");
    // Another window's app input does not hold this one.
    expect(hold.pageMouse("desk", "g2", down())).toBe("pass");
  });
  it("holds a fast second click after an app click and drops it when the app's overlay hid the page (the VM race)", () => {
    const { hold, probes, replays, occluded, down, up } = setup();
    hold.appInput("main"); hold.appInput("main");
    expect(hold.pageMouse("main", "g1", down())).toBe("hold");
    expect(hold.pageMouse("main", "g1", up())).toBe("hold");
    expect(probes).toEqual([["main", 1]]);
    // The overlay's occlusion arrives (main hid the page): the held click is dropped.
    occluded.add("main"); hold.occluded("main");
    hold.settled("main", 1);
    expect(replays).toEqual([]);
    expect(hold.held("main")).toBe(0);
  });
  it("replays held presses in order once the app settled with nothing over the page; then disarms", () => {
    const { hold, replays, down, up, advance } = setup();
    hold.appInput("main");
    hold.pageMouse("main", "g1", down(5)); hold.pageMouse("main", "g1", up(5));
    advance(16);
    hold.settled("main", 1);
    expect(replays.map(([guest, input]) => [guest, input.type, input.x])).toEqual([["g1", "mouseDown", 5], ["g1", "mouseUp", 5]]);
    expect(hold.delays).toEqual([16, 16]);
    // Settled with no newer app input: the next press passes at once.
    expect(hold.pageMouse("main", "g1", down())).toBe("pass");
  });
  it("drops only held input to the covered page, even if the overlay closes before replay", () => {
    const { hold, replays, down, up } = setup();
    hold.appInput("main");
    for (const guest of ["covered", "clear"]) {
      expect(hold.pageMouse("main", guest, down())).toBe("hold");
      expect(hold.pageMouse("main", guest, up())).toBe("hold");
    }
    hold.occluded("main", "covered");
    hold.settled("main", 1);
    expect(replays.map(([guest, input]) => [guest, input.type])).toEqual([["clear", "mouseDown"], ["clear", "mouseUp"]]);
  });
  it("app input after the probe was sent needs a new probe; the older answer releases only what was held before", () => {
    const { hold, probes, replays, down, up } = setup();
    hold.appInput("main");
    hold.pageMouse("main", "g1", down(1)); hold.pageMouse("main", "g1", up(1));
    hold.appInput("main");
    hold.pageMouse("main", "g1", down(2));
    expect(probes.map(([, nonce]) => nonce)).toEqual([1, 2]);
    hold.settled("main", 1);
    expect(replays.map(([, input]) => input.x)).toEqual([1, 1]);
    expect(hold.pageMouse("main", "g1", up(2))).toBe("hold");
    hold.settled("main", 2);
    expect(replays.map(([, input]) => input.x)).toEqual([1, 1, 2, 2]);
  });
  it("replays after the cap when the renderer does not answer, and drops instead when the window is occluded by then", () => {
    const { hold, replays, occluded, down, advance } = setup({ probeAnswers: false });
    hold.appInput("main");
    hold.pageMouse("main", "g1", down());
    advance(NATIVE_HOLD_CAP_MS - 1); expect(replays).toHaveLength(0);
    advance(1); expect(replays).toHaveLength(1);
    hold.appInput("main");
    hold.pageMouse("main", "g1", down());
    occluded.add("main");
    advance(NATIVE_HOLD_CAP_MS);
    expect(replays).toHaveLength(1);
  });
  it("arms for a limited time after app input; ignores stale or unknown answers; forgets a closed window", () => {
    const { hold, replays, down, advance } = setup();
    hold.appInput("main");
    advance(NATIVE_HOLD_ARM_MS);
    expect(hold.pageMouse("main", "g1", down())).toBe("pass");
    hold.appInput("main");
    hold.pageMouse("main", "g1", down());
    hold.settled("main", 99); hold.settled("main", Number.NaN);
    expect(replays).toHaveLength(0);
    hold.windowGone("main");
    hold.settled("main", 1);
    advance(NATIVE_HOLD_CAP_MS);
    expect(replays).toHaveLength(0);
    expect(hold.pageMouse("main", "g1", down())).toBe("pass");
  });
  it("keeps at most a bounded burst", () => {
    const { hold, replays, down } = setup();
    hold.appInput("main");
    for (let i = 0; i < NATIVE_HOLD_MAX + 5; i++) expect(hold.pageMouse("main", "g1", down(i))).toBe("hold");
    hold.settled("main", 1);
    expect(replays).toHaveLength(NATIVE_HOLD_MAX);
  });
  // r49 P3 2: the down went straight to the page, then an app shortcut armed the hold (and opened an overlay). The up must
  // still reach the page, or it stays pressed.
  it("never holds or drops the up of a press whose down reached the page", () => {
    const { hold, occluded, replays, down, up, advance } = setup();
    expect(hold.pageMouse("main", "g1", down())).toBe("pass");
    hold.appInput("main");
    occluded.add("main"); hold.occluded("main");
    expect(hold.pageMouse("main", "g1", up())).toBe("pass");
    // Other buttons and guests keep their own state: an up with no direct down is still held when armed.
    occluded.delete("main");
    expect(hold.pageMouse("main", "g1", { ...up(), button: "right" })).toBe("hold");
    expect(hold.pageMouse("main", "g2", up())).toBe("hold");
    // A replayed down counts as reaching the page: its up passes even under newer app input.
    hold.settled("main", 1);
    hold.appInput("main");
    expect(hold.pageMouse("main", "g1", down(3))).toBe("hold");
    hold.settled("main", 2);
    expect(replays.at(-1)?.[1]).toMatchObject({ type: "mouseDown", x: 3 });
    hold.appInput("main");
    expect(hold.pageMouse("main", "g1", up(3))).toBe("pass");
    advance(NATIVE_HOLD_CAP_MS);
  });
  // r49 P3 1: a drag started right after app input keeps its start: its moves queue behind the held down.
  it("holds moves behind held presses and replays them in order; drops them with the presses", () => {
    const { hold, occluded, replays, down, up, advance } = setup();
    const move = (x: number) => ({ type: "mouseMove", x, y: 20, button: "left" });
    hold.appInput("main");
    expect(hold.pageMouse("main", "g1", down(1))).toBe("hold");
    expect(hold.pageMouse("main", "g1", move(2))).toBe("hold");
    expect(hold.pageMouse("main", "g1", move(3))).toBe("hold");
    expect(hold.pageMouse("main", "g1", up(4))).toBe("hold");
    advance(10);
    hold.settled("main", 1);
    expect(replays.map(([, input]) => [input.type, input.x])).toEqual([["mouseDown", 1], ["mouseMove", 2], ["mouseMove", 3], ["mouseUp", 4]]);
    expect(hold.delays).toEqual([10, 10]);
    // Nothing held: moves pass again.
    expect(hold.pageMouse("main", "g1", move(5))).toBe("pass");
    hold.appInput("main");
    hold.pageMouse("main", "g1", down(6));
    for (let i = 0; i < NATIVE_HOLD_MOVES_MAX + 10; i++) expect(hold.pageMouse("main", "g1", move(i))).toBe("hold");
    expect(hold.held("main")).toBe(1 + NATIVE_HOLD_MOVES_MAX);
    occluded.add("main"); hold.occluded("main");
    expect(hold.held("main")).toBe(0);
    expect(replays).toHaveLength(4);
  });
  // r49 P3 4.
  it("dispose stops every cap timer and replays nothing", () => {
    const { hold, replays, down, advance, live } = setup({ probeAnswers: false });
    hold.appInput("main"); hold.appInput("desk");
    hold.pageMouse("main", "g1", down()); hold.pageMouse("desk", "g2", down());
    expect(live()).toBe(2);
    hold.dispose();
    expect(live()).toBe(0);
    advance(NATIVE_HOLD_CAP_MS);
    expect(replays).toEqual([]);
    expect(hold.held("main") + hold.held("desk")).toBe(0);
  });
});

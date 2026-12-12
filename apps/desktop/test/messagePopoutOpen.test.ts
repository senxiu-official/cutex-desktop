// @vitest-environment jsdom
// 在浮窗中打开 (module message-popout), renderer side (lib/messagePopout): the reuse choice — the open popout shows the
// new message and comes forward (default), or a new window each time; the same message only comes forward; a closed
// popout is forgotten; main's refusal opens nothing.
import { beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ tickets: 0, refuse: false, focused: [] as (string | null)[], opened: [] as string[], listeners: new Map<string, (e: unknown) => void>() }));
vi.mock("../src/renderer/src/bridge", () => ({
  bridge: {
    on: (channel: string, fn: (e: unknown) => void) => fx.listeners.set(channel, fn),
    window: {
      desk: {
        popoutTicket: async () => (fx.refuse ? null : { deskId: `p${(++fx.tickets).toString(16).padStart(12, "0")}`, name: `cutex-desk-t${fx.tickets}` }),
        focus: async (id: string | null) => (fx.focused.push(id), true),
      },
    },
  },
}));
vi.mock("../src/renderer/src/lib/deskWindows", () => ({ prepareDeskDocument: (deskId: string, win: Window) => ({ deskId, win, root: null, dispose: vi.fn() }) }));
vi.mock("../src/renderer/src/lib/deskGuards", () => ({ installDeskGuards: () => () => {} }));
vi.mock("../src/renderer/src/lib/tips", () => ({ installTips: () => () => {} }));

const { openMessagePopout, popoutGone, setPopoutReuse, popoutReuse, usePopouts } = await import("../src/renderer/src/lib/messagePopout");

const msg = (itemId: string) => ({ hostId: "local", sessionId: "s", itemId, role: "agent" as const });

beforeEach(() => {
  for (const p of usePopouts.getState().popouts) popoutGone(p.deskId);
  fx.focused = [];
  fx.opened = [];
  fx.refuse = false;
  vi.spyOn(window, "open").mockImplementation(((_url: string, name: string) => (fx.opened.push(name), { closed: false, close() {} })) as never);
});

describe("openMessagePopout", () => {
  it("reuse (default): one window; the next message replaces its content and it comes forward", async () => {
    expect(popoutReuse()).toBe(true);
    expect(await openMessagePopout(msg("a"))).toBe(true);
    expect(await openMessagePopout(msg("b"))).toBe(true);
    const popouts = usePopouts.getState().popouts;
    expect(fx.opened).toHaveLength(1);
    expect(popouts).toHaveLength(1);
    expect(popouts[0]!.target.itemId).toBe("b");
    expect(popouts[0]!.shown).toBe(1);
    expect(fx.focused).toEqual([popouts[0]!.deskId]);
  });

  it("a new window each time when reuse is off; the same message only comes forward", async () => {
    setPopoutReuse(false);
    await openMessagePopout(msg("a"));
    await openMessagePopout(msg("b"));
    await openMessagePopout(msg("a"));
    expect(fx.opened).toHaveLength(2);
    expect(usePopouts.getState().popouts.map((p) => p.target.itemId)).toEqual(["a", "b"]);
    expect(fx.focused).toEqual([usePopouts.getState().popouts[0]!.deskId]);
    setPopoutReuse(true);
  });

  it("closed by the owner (main's deskWindow event): forgotten, the next opens a new window", async () => {
    await openMessagePopout(msg("a"));
    const id = usePopouts.getState().popouts[0]!.deskId;
    fx.listeners.get("deskWindow")!({ deskId: id, kind: "closed" });
    expect(usePopouts.getState().popouts).toEqual([]);
    await openMessagePopout(msg("b"));
    expect(fx.opened).toHaveLength(2);
  });

  it("main refuses (too many popouts): nothing opens", async () => {
    fx.refuse = true;
    expect(await openMessagePopout(msg("a"))).toBe(false);
    expect(fx.opened).toEqual([]);
  });
});

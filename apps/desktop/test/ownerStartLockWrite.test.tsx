// @vitest-environment jsdom
// 主人启动锁 switch and its writes (review ffcd9a552 P2-1 / P2-2 / P3-3). cutex holds the lock: the switch shows the
// host's session value from the store, or the value asked for while a write is on its way; the write outlives the panel
// (reopening shows it still going and cannot send it twice); every write is read back from the host, so a lost receipt
// of a write that landed is a success and an unreadable outcome says so; a failure after the panel closed is one toast
// naming the agent, in the window (review 0882669d9 P2-2: not a notice only the agent's conversation shows); errors
// never carry into another agent's panel. An unconfirmed outcome stays unknown across panels until a read succeeds
// (review 0882669d9 P2-1).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = { cutexSessionId: string; ownerStartLocked?: boolean };
const fx = vi.hoisted(() => ({
  // What the store holds, and what the host answers when read.
  store: [] as Row[],
  host: [] as Row[],
  readFails: false,
  sessionAction: null as null | ((id: string, method: string, params: Record<string, unknown>, host: string) => Promise<unknown>),
  notes: [] as { text: string; tone?: string; agent?: unknown }[],
  toasts: [] as string[],
  refreshes: 0,
}));
vi.mock("../src/renderer/src/store", async () => {
  const { create } = await import("zustand");
  const useApp = create(() => ({
    rows: [] as Row[],
    sessionAction: (id: string, method: string, params: Record<string, unknown>, host: string) => fx.sessionAction!(id, method, params, host),
    refreshHostSidebar: async () => { fx.refreshes += 1; },
    patchSessionResource: (id: string, _host: string, fields: Partial<Row>) => {
      fx.store = fx.store.map((r) => (r.cutexSessionId === id ? { ...r, ...fields } : r));
      useApp.setState({ rows: fx.store });
    },
    notify: (text: string, tone?: string, agent?: unknown) => void fx.notes.push({ text, tone, agent }),
  }));
  return {
    useApp,
    sidebarOf: (state: { rows: Row[] }) => ({ active: state.rows, retired: [] }),
    hostApi: () => ({ sidebar: async () => { if (fx.readFails) throw new Error("connect ECONNREFUSED 127.0.0.1:1"); return { active: fx.host, retired: [] }; } }),
  };
});
vi.mock("../src/renderer/src/i18n", () => ({
  translate: (key: string, v?: Record<string, unknown>) => (v ? `${key}:${JSON.stringify(v)}` : key),
  useI18n: () => ({ t: (key: string, v?: Record<string, unknown>) => (v ? `${key}:${JSON.stringify(v)}` : key), locale: "zh-CN" }),
}));
// The window toast (lib/shelves; App and every desk mount it, whatever page is shown).
vi.mock("../src/renderer/src/lib/shelves", () => ({ showShelfToast: (text: string) => void fx.toasts.push(text) }));
import { useApp } from "../src/renderer/src/store";
import { OwnerStartLockSwitch } from "../src/renderer/src/components/OwnerStartLockSwitch";
import { resetStartLockWrites } from "../src/renderer/src/lib/ownerStartLock";
import { OWNER_START_LOCK_METHOD } from "../src/shared/ownerStartLock";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const setStore = (rows: Row[]) => { fx.store = rows; act(() => (useApp as unknown as { setState(s: { rows: Row[] }): void }).setState({ rows })); };
/** A write cutex answers when told to. */
function deferred() {
  let release!: (v: unknown) => void, refuse!: (e: unknown) => void;
  const promise = new Promise((res, rej) => { release = res; refuse = rej; });
  return { promise, release, refuse };
}
const draw = (sessionId = "eva", name = "Eva") => act(() => root.render(h(OwnerStartLockSwitch, { key: sessionId, host: "local", sessionId, name })));
const close = () => act(() => root.render(h("div")));
const box = () => host.querySelector<HTMLButtonElement>("[data-testid=agent-info-start-lock]")!;
const checked = () => box().getAttribute("aria-checked");
const errorLine = () => host.querySelector<HTMLElement>("[data-testid=agent-info-start-lock-error]");
const shown = () => host.querySelector<HTMLElement>("[data-agent-info-start-lock]")!.getAttribute("data-agent-info-start-lock");
const settle = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });

beforeEach(() => {
  resetStartLockWrites();
  fx.notes = [];
  fx.toasts = [];
  fx.readFails = false;
  fx.refreshes = 0;
  fx.sessionAction = null;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("启动锁 shows cutex's value", () => {
  it("reads the host again when a panel opens, and follows a change made elsewhere while it is open", () => {
    setStore([{ cutexSessionId: "eva", ownerStartLocked: true }]);
    draw();
    expect(fx.refreshes).toBe(1);
    expect(checked()).toBe("true");
    // Another device unlocked it; the host's sessions were read again.
    setStore([{ cutexSessionId: "eva" }]);
    expect(checked()).toBe("false");
  });

  it("closing and reopening while an unlock is on its way: still going, cannot be sent twice, then cutex's value", async () => {
    setStore([{ cutexSessionId: "eva", ownerStartLocked: true }]);
    fx.host = [{ cutexSessionId: "eva", ownerStartLocked: true }];
    const write = deferred();
    const calls: unknown[] = [];
    fx.sessionAction = (_id, _m, params) => (calls.push(params), write.promise);
    draw();
    await act(async () => box().click());
    expect(checked()).toBe("false");
    expect(box().disabled).toBe(true);
    close();
    draw();
    expect(checked()).toBe("false");
    expect(box().disabled).toBe(true);
    await act(async () => box().click());
    expect(calls).toEqual([{ enabled: false }]);
    fx.host = [{ cutexSessionId: "eva", ownerStartLocked: false }];
    await act(async () => { write.release({ ownerStartLocked: false }); });
    await settle();
    expect(box().disabled).toBe(false);
    expect(checked()).toBe("false");
    expect(fx.store[0]!.ownerStartLocked).toBe(false);
    expect(errorLine()).toBeNull();
  });

  it("a lost receipt of a write that landed is a success (read back), not a failure that flips the box", async () => {
    setStore([{ cutexSessionId: "eva", ownerStartLocked: true }]);
    fx.host = [{ cutexSessionId: "eva", ownerStartLocked: false }];
    fx.sessionAction = async () => { throw new Error("socket hang up ECONNRESET"); };
    draw();
    await act(async () => box().click());
    await settle();
    expect(checked()).toBe("false");
    expect(errorLine()).toBeNull();
    expect(fx.store[0]!.ownerStartLocked).toBe(false);
  });

  it("an outcome that cannot be read back says so instead of guessing", async () => {
    setStore([{ cutexSessionId: "eva", ownerStartLocked: true }]);
    fx.readFails = true;
    fx.sessionAction = async () => { throw new Error("socket hang up ECONNRESET"); };
    draw();
    await act(async () => box().click());
    await settle();
    expect(errorLine()!.textContent).toBe("agent-config.startLock.error.unconfirmed");
    // The store keeps what cutex last said, but the switch does not claim it: no value until a read succeeds.
    expect(fx.store[0]!.ownerStartLocked).toBe(true);
    expect(shown()).toBe("unknown");
    expect(box().getAttribute("role")).toBe("checkbox");
    expect(checked()).toBe("mixed");
    expect(box().getAttribute("aria-describedby")?.split(" ")).toContain(errorLine()!.id);
  });

  it("an unconfirmed outcome stays unknown when the panel is reopened while the host still cannot be read", async () => {
    setStore([{ cutexSessionId: "eva", ownerStartLocked: true }]);
    fx.readFails = true;
    fx.sessionAction = async () => { throw new Error("socket hang up ECONNRESET"); };
    draw();
    await act(async () => box().click());
    await settle();
    close();
    draw();
    await settle();
    expect(errorLine()!.textContent).toBe("agent-config.startLock.error.unconfirmed");
    expect(shown()).toBe("unknown");
    expect(checked()).toBe("mixed");
  });

  it("once the host can be read again, reopening shows cutex's value and the warning goes", async () => {
    setStore([{ cutexSessionId: "eva", ownerStartLocked: true }]);
    fx.readFails = true;
    // The unlock landed; its receipt and the read after it were lost.
    fx.sessionAction = async () => { throw new Error("socket hang up ECONNRESET"); };
    draw();
    await act(async () => box().click());
    await settle();
    close();
    fx.readFails = false;
    fx.host = [{ cutexSessionId: "eva", ownerStartLocked: false }];
    draw();
    await settle();
    expect(errorLine()).toBeNull();
    expect(shown()).toBe("off");
    expect(box().getAttribute("role")).toBe("switch");
    expect(checked()).toBe("false");
    expect(fx.store[0]!.ownerStartLocked).toBe(false);
    // And it stays settled: another reopen shows the same.
    close();
    draw();
    await settle();
    expect(errorLine()).toBeNull();
    expect(shown()).toBe("off");
  });

  it("a refusal shows under it with cutex's raw code, scrolled into view, and the box stays at cutex's value", async () => {
    const scrolled = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrolled;
    setStore([{ cutexSessionId: "eva" }]);
    fx.host = [{ cutexSessionId: "eva" }];
    fx.sessionAction = async () => { throw new Error("start_lock_store_busy: the session store is settling"); };
    draw();
    await act(async () => box().click());
    await settle();
    expect(checked()).toBe("false");
    expect(errorLine()!.textContent).toContain("start_lock_store_busy");
    expect(errorLine()!.getAttribute("role")).toBe("alert");
    expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
    // A later success clears it.
    fx.host = [{ cutexSessionId: "eva", ownerStartLocked: true }];
    fx.sessionAction = async () => ({ ownerStartLocked: true });
    await act(async () => box().click());
    await settle();
    expect(checked()).toBe("true");
    expect(errorLine()).toBeNull();
  });

  it("sends the owner-only update with { enabled }", async () => {
    setStore([{ cutexSessionId: "eva" }]);
    fx.host = [{ cutexSessionId: "eva", ownerStartLocked: true }];
    const sent: unknown[] = [];
    fx.sessionAction = async (id, method, params, h) => (sent.push([id, method, params, h]), { ownerStartLocked: true });
    draw();
    await act(async () => box().click());
    await settle();
    expect(sent).toEqual([["eva", OWNER_START_LOCK_METHOD, { enabled: true }, "local"]]);
  });
});

describe("a failure after the panel closed", () => {
  it("is one toast naming the agent; reopening shows nothing, and no other agent's panel gets it", async () => {
    setStore([{ cutexSessionId: "rei" }, { cutexSessionId: "eva" }]);
    fx.host = [{ cutexSessionId: "rei" }, { cutexSessionId: "eva" }];
    const write = deferred();
    fx.sessionAction = () => write.promise;
    draw("rei", "Rei");
    await act(async () => box().click());
    // 确定 / 取消 / Esc all close the panel the same way.
    close();
    await act(async () => { write.refuse(new Error("cutex_method_denied: only the owner with full access can change this startup setting")); });
    await settle();
    // A window toast, not a notice of Rei's conversation (which shows only there).
    expect(fx.toasts).toEqual([`agent-config.startLock.failedFor:${JSON.stringify({ name: "Rei", reason: "agent-config.startLock.error.denied" })}`]);
    expect(fx.notes).toEqual([]);
    draw("rei", "Rei");
    expect(errorLine()).toBeNull();
    expect(checked()).toBe("false");
    draw("eva", "Eva");
    expect(errorLine()).toBeNull();
    expect(fx.toasts).toHaveLength(1);
  });

  it("an unconfirmed outcome after it closed: one window toast, and the next panel still shows it unknown", async () => {
    setStore([{ cutexSessionId: "rei", ownerStartLocked: true }]);
    fx.readFails = true;
    const write = deferred();
    fx.sessionAction = () => write.promise;
    draw("rei", "Rei");
    await act(async () => box().click());
    close();
    await act(async () => { write.refuse(new Error("socket hang up ECONNRESET")); });
    await settle();
    expect(fx.toasts).toEqual([`agent-config.startLock.failedFor:${JSON.stringify({ name: "Rei", reason: "agent-config.startLock.error.unconfirmed" })}`]);
    expect(fx.notes).toEqual([]);
    draw("rei", "Rei");
    await settle();
    expect(shown()).toBe("unknown");
    expect(errorLine()!.textContent).toBe("agent-config.startLock.error.unconfirmed");
    expect(fx.toasts).toHaveLength(1);
  });

  it("a failure shown in the open panel is not toasted too, and is forgotten once the panel closes", async () => {
    setStore([{ cutexSessionId: "rei" }]);
    fx.host = [{ cutexSessionId: "rei" }];
    fx.sessionAction = async () => { throw new Error("cutex_method_denied: nope"); };
    draw("rei", "Rei");
    await act(async () => box().click());
    await settle();
    expect(errorLine()!.textContent).toBe("agent-config.startLock.error.denied");
    expect(fx.notes).toEqual([]);
    expect(fx.toasts).toEqual([]);
    close();
    draw("rei", "Rei");
    expect(errorLine()).toBeNull();
  });
});

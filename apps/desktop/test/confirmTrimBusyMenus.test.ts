// @vitest-environment jsdom
// Owner 2026-12-05 「二次确认太过分」, split by busy state, for one agent (lib/menus): 停止 (agent menu and the title bar's
// runtime button, both runtimeItem) of an idle agent stops at once and offers 撤销 (start again); a working one keeps the
// click-twice. 归档 (agent menu, `/archive`: archiveAgent) of an idle agent owning no services archives at once and offers
// 撤销 (restore, start again if it was online); busy or owning services keep the dialog (no 撤销: cutex reclaims an
// archived owner's ephemeral services). The bulk list: confirmTrimBusy.test.tsx.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ confirms: [] as boolean[], dialogs: [] as string[], offerUndo: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/lib/undoToast", () => ({ offerUndo: mock.offerUndo, deferWithUndo: vi.fn() }));
vi.mock("../src/renderer/src/lib/contextMenu", async (orig) => ({
  ...(await orig<typeof import("../src/renderer/src/lib/contextMenu")>()),
  confirmDialog: vi.fn(async (message: string) => {
    mock.dialogs.push(message);
    return mock.confirms.shift() ?? false;
  }),
}));

import { runAction } from "../src/renderer/src/lib/contextMenu";
import { useApp } from "../src/renderer/src/store";
import { archiveAgent, runtimeItem } from "../src/renderer/src/lib/menus";

const t = ((key: string, vars?: Record<string, string | number>) => (vars ? `${key}(${Object.values(vars).join(",")})` : key)) as never;

function session(over: { busy?: boolean; status?: "online" | "offline" } = {}) {
  return { cutexSessionId: "a", displayName: "A", lifecycle: "active", revision: 1, runtime: { status: over.status ?? "online", activeTurnId: over.busy ? "turn" : null, runtimeGeneration: 4 } } as never;
}

function seed(resource: unknown, services: unknown[] = [], result: unknown = null) {
  const sessionAction = vi.fn(async () => result);
  useApp.setState({ hosts: { active: "local" } as never, features: new Set() as never, sidebar: { active: [resource], retired: [], hostRows: {} } as never, services: services as never, sessionAction: sessionAction as never });
  return sessionAction;
}
const methods = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.map((c) => (c as unknown[])[1]);

beforeEach(() => {
  mock.confirms = [];
  mock.dialogs = [];
  mock.offerUndo.mockReset();
});

describe("停止 (runtimeItem: agent menu + title bar)", () => {
  it("idle: no click-twice; stops at once and 撤销 starts it again", async () => {
    const s = session();
    const sessionAction = seed(s);
    const item = runtimeItem(s, t, "local")!;
    expect(item.armed).toBeUndefined();
    await runAction(item);
    expect(mock.dialogs).toEqual([]);
    expect(sessionAction).toHaveBeenCalledWith("a", "cutex/runtime/offline", { expectedRuntimeGeneration: 4 }, "local");
    const [text, undo] = mock.offerUndo.mock.calls[0] as [string, () => Promise<unknown>];
    expect(text).toBe("undoToast.stoppedN(1)");
    await undo();
    expect(sessionAction).toHaveBeenLastCalledWith("a", "cutex/runtime/online", { openVisibleTerminal: false }, "local");
  });

  it("working: keeps the click-twice (its turn is interrupted), no 撤销", async () => {
    const s = session({ busy: true });
    const sessionAction = seed(s);
    const item = runtimeItem(s, t, "local")!;
    expect(item.armed).toBe("menu.stopArmedBusy");
    await runAction(item);
    expect(methods(sessionAction)).toEqual(["cutex/runtime/offline"]);
    expect(mock.offerUndo).not.toHaveBeenCalled();
  });

  it("a turn started since it rendered: the dialog says it is working; cancel stops nothing", async () => {
    const item = runtimeItem(session(), t, "local")!;
    const sessionAction = seed(session({ busy: true }));
    await runAction(item);
    expect(mock.dialogs[0]).toContain("confirmTrim.busyN(1)");
    expect(sessionAction).not.toHaveBeenCalled();
    expect(mock.offerUndo).not.toHaveBeenCalled();
  });

  it("a refused stop offers no 撤销", async () => {
    const s = session();
    const sessionAction = seed(s);
    sessionAction.mockRejectedValueOnce(new Error("stale"));
    await runAction(runtimeItem(s, t, "local")!).catch(() => {});
    expect(mock.offerUndo).not.toHaveBeenCalled();
  });
});

describe("归档 (archiveAgent)", () => {
  it("idle online, no services: archives at once; 撤销 restores it and starts it again", async () => {
    const s = session();
    const sessionAction = seed(s);
    expect(await archiveAgent(s, t, "local")).toBe(true);
    expect(mock.dialogs).toEqual([]);
    expect(methods(sessionAction)).toEqual(["cutex/session/retire"]);
    const [text, undo] = mock.offerUndo.mock.calls[0] as [string, () => Promise<unknown>];
    expect(text).toBe("undoToast.archivedN(1)");
    await undo();
    expect(methods(sessionAction)).toEqual(["cutex/session/retire", "cutex/session/restore", "cutex/runtime/online"]);
  });

  it("idle offline: 撤销 only restores", async () => {
    const s = session({ status: "offline" });
    const sessionAction = seed(s);
    await archiveAgent(s, t, "local");
    await (mock.offerUndo.mock.calls[0]![1] as () => Promise<unknown>)();
    expect(methods(sessionAction)).toEqual(["cutex/session/retire", "cutex/session/restore"]);
  });

  it("an empty session cutex deleted instead offers no 撤销", async () => {
    const s = session();
    seed(s, [], { deleted: true });
    await archiveAgent(s, t, "local");
    expect(mock.offerUndo).not.toHaveBeenCalled();
  });

  it("working or owning services: the dialog, and no 撤销 after it", async () => {
    const busy = session({ busy: true });
    seed(busy);
    mock.confirms = [true];
    await archiveAgent(busy, t, "local");
    expect(mock.dialogs[0]).toContain("menu.archiveConfirmBusy(A)");
    expect(mock.offerUndo).not.toHaveBeenCalled();

    const owner = session();
    const sessionAction = seed(owner, [{ slug: "web", displayName: "Web", ownerCutexSessionId: "a" }]);
    mock.confirms = [true];
    await archiveAgent(owner, t, "local");
    expect(mock.dialogs[1]).toContain("menu.archiveOwnsServices");
    expect(methods(sessionAction)).toEqual(["cutex/session/retire"]);
    expect(mock.offerUndo).not.toHaveBeenCalled();
  });
});

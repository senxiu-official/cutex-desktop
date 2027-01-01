// @vitest-environment jsdom
// The main area's 返回 (lib/workspaceEffects goMainBack, the mouse's back button outside a Shelf): the order Alt+← has
// there — a timeline jump's 「回到」 while it is offered, else 返回上一个; nothing to go back to: a short note.
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
const fx = vi.hoisted(() => ({ jumpBack: vi.fn(async () => {}) }));
vi.mock("../src/renderer/src/lib/jump", async (importOriginal) => ({ ...(await importOriginal<object>()), goBack: fx.jumpBack }));

const { goMainBack } = await import("../src/renderer/src/lib/workspaceEffects");
const { useJump } = await import("../src/renderer/src/lib/jump");
const { useApp } = await import("../src/renderer/src/store");

describe("the main area's 返回", () => {
  it("「回到」 first while a jump offers it; else 返回上一个, which says so when there is nothing", () => {
    const notify = vi.fn();
    useApp.setState({ notify } as never);
    useJump.setState({ back: { point: { hostId: "local", sessionId: "a" }, target: { hostId: "local", sessionId: "a" } } } as never);
    goMainBack();
    expect(fx.jumpBack).toHaveBeenCalledTimes(1);
    expect(notify).not.toHaveBeenCalled();

    useJump.setState({ back: null } as never);
    goMainBack();
    expect(fx.jumpBack).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(expect.any(String), "info");
  });
});

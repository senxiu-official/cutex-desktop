// @vitest-environment jsdom
// The terminal's placeholder for `{ create: true, run }` (运行 on a script's preview, owner 2026-12-07): it creates the PTY
// on the binding's host, opens it with the focus, types the confirmed line once (CR at the end), then closes itself.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
const fx = vi.hoisted(() => ({ input: [] as [string, string, string][], created: [] as unknown[][] }));
vi.mock("../src/renderer/src/lib/hostGatingView", () => ({ useModuleHostGate: () => ({ ok: true, waiting: false, missing: [] }) }));
vi.mock("../src/renderer/src/modules/terminal/terminals", () => ({
  adoptTerminals: async () => 0,
  createTerminal: async (...a: unknown[]) => (fx.created.push(a), { terminalId: "pty-7" }),
  refreshList: async () => [],
  scopeOfBinding: () => ({ kind: "session", id: "eva" }),
  terminalApi: (host: string) => ({ terminalInput: async (id: string, data: string) => void fx.input.push([host, id, data]) }),
  useTerminals: Object.assign(() => ({}), { getState: () => ({ lists: {}, exited: {}, gone: {} }) }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("{ create: true, run }", () => {
  it("creates the PTY, opens it focused, types the line once, closes the placeholder", async () => {
    const { TerminalBody } = await import("../src/renderer/src/modules/terminal/TerminalBody");
    const { I18nProvider, startLocaleReady } = await import("../src/renderer/src/i18n");
    await startLocaleReady;
    const open = vi.fn(), close = vi.fn();
    const props = { instance: { id: "t1", kind: "terminal.pty", binding: { kind: "workspace", hostId: "host-a", key: "session:eva" }, state: { pending: "p1", adopt: false, run: "cd -- '/a' && bash '/a/x.sh'" } }, open, close, visible: true } as never;
    const el = document.createElement("div");
    const root = createRoot(el);
    await act(async () => root.render(h(I18nProvider, null, h(TerminalBody, props))));
    await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });
    expect(fx.created).toEqual([["host-a", { kind: "session", id: "eva" }]]);
    expect(open).toHaveBeenCalledWith("terminal.pty", { terminalId: "pty-7" }, { focus: true });
    expect(fx.input).toEqual([["host-a", "pty-7", "cd -- '/a' && bash '/a/x.sh'\r"]]);
    expect(close).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
  }, 30_000);
});

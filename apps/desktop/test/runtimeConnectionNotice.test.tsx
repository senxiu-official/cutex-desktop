// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RuntimeConnectionNotice } from "../src/renderer/src/components/RuntimeConnectionNotice";
import { connectionProblem, type ConnectionProblem } from "../src/renderer/src/lib/runtimeConnection";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("runtime notices and manual starts", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  const start = vi.fn(), refresh = vi.fn();
  beforeEach(() => {
    host = document.createElement("div");
    root = createRoot(host);
    start.mockClear();
    refresh.mockClear();
  });
  afterEach(() => act(() => root.unmount()));
  const render = (reason: ConnectionProblem, offlineSubmit = true, owner = true) =>
    act(() => root.render(h(RuntimeConnectionNotice, {
      reason, runtime: "codex", offlineSubmit, onStart: owner ? start : undefined, onRefresh: refresh,
    })));
  it.each([undefined, "session_offline"])("restores a subtle offline hint and manual Start on %s", connectionReason => {
    const reason = connectionProblem({ runtime: { status: "offline", connectionReason, appServerConnected: false } })!;
    render(reason);
    expect(host.querySelector("p.text-subtle")?.textContent).toContain("conversation.offlineAutoStart");
    expect(host.textContent).not.toMatch(/attention|reconnect|refresh/);
    expect(host.querySelector("button")?.textContent).toBe("menu.start");
    expect(start).not.toHaveBeenCalled();
    act(() => host.querySelector("button")!.click());
    expect(start).toHaveBeenCalledTimes(1);
    render(reason, false);
    expect(host.textContent).toContain("status.offline");
    expect(host.textContent).not.toContain("offlineAutoStart");
  });
  it("offers Start only to the owner when stopped, with no automatic launch", () => {
    render("runtime_stopped");
    expect(host.textContent).toContain("runtime.connection.attention");
    expect(host.textContent).toContain("runtime.connection.refresh");
    expect(host.textContent).toContain("menu.start");
    expect(start).not.toHaveBeenCalled();
    act(() => host.querySelectorAll("button")[1]!.click());
    expect(start).toHaveBeenCalledTimes(1);
    render("runtime_stopped", true, false);
    expect(host.textContent).not.toContain("menu.start");
    render("runtime_closing");
    expect(host.textContent).not.toContain("menu.start");
    render("runtime_disconnected");
    expect(host.textContent).toContain("runtime.connection.reconnect");
  });
});

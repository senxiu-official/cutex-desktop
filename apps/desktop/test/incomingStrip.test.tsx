// @vitest-environment jsdom
// docs/ui status-line §6 (option 1, Lead-2 2026-12-13): the incoming entry is its own line; warning colour only when
// something waits; the hold only while on; hidden while a paused agent's pause row offers 打开回退页 (registry 2.18).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IncomingStrip } from "../src/renderer/src/components/IncomingStrip";

const fx = vi.hoisted(() => ({
  page: null as null | Record<string, unknown>, error: "", paused: false, projectPaused: false,
  say: (key: string) => key,
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: fx.say }), translate: fx.say }));
vi.mock("../src/renderer/src/store", () => ({
  useApp: Object.assign((read: (s: object) => unknown) => read({}), { getState: () => ({ notify: vi.fn() }) }),
  sidebarOf: () => ({ active: [] }),
}));
vi.mock("../src/renderer/src/lib/incomingReview", () => ({
  useIncoming: () => ({ enabled: true, page: fx.page, error: fx.error, senders: [] }), openIncoming: vi.fn(),
}));
vi.mock("../src/renderer/src/lib/incomingModel", () => ({ holdText: () => "B" }));
vi.mock("../src/renderer/src/lib/agentPause", () => ({ useAgentPause: () => (fx.paused ? { phase: "paused" } : null) }));
vi.mock("../src/renderer/src/lib/projectPause", () => ({ useProjectPause: () => (fx.projectPaused ? { phase: "paused" } : null) }));

let root: Root;
let host: HTMLElement;
const strip = () => host.querySelector<HTMLButtonElement>("[data-incoming-status]");
function render(page: Record<string, unknown>) {
  fx.page = { pendingCount: 0, hold: { mode: "off" }, review: null, ...page };
  act(() => root.render(createElement(IncomingStrip, { hostId: "local", sessionId: "a" })));
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.assign(fx, { error: "", paused: false, projectPaused: false });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("incoming strip", () => {
  it("is absent with nothing pending, no hold and no review", () => {
    render({});
    expect(strip()).toBeNull();
  });
  it("pending: warning colour and a count badge; no hold text while the hold is off", () => {
    render({ pendingCount: 3 });
    expect(strip()!.className).toContain("text-warn-text");
    expect(strip()!.querySelector("[data-count-badge]")?.textContent).toBe("3");
    expect(strip()!.textContent).not.toContain("conversation.incoming.hold");
    expect(strip()!.hasAttribute("title")).toBe(false);
  });
  it("identifies the revert range until commit when project pause hides the pause action", () => {
    fx.paused = fx.projectPaused = true;
    for (const phase of ["pausing", "ready", "committing"]) {
      render({ pendingCount: 2, review: { phase } });
      expect(strip()!.textContent).toContain("conversation.incoming.revertRange");
      expect(strip()!.querySelector("[data-count-badge]")).toBeNull();
    }
    render({ pendingCount: 2, review: { phase: "committed" } });
    expect(strip()!.textContent).toContain("conversation.incoming.title");
    expect(strip()!.querySelector("[data-count-badge]")?.textContent).toBe("2");
  });
  it("only a hold on: muted, the hold named, no count", () => {
    render({ hold: { mode: "sender" } });
    expect(strip()!.className).toContain("text-muted");
    expect(strip()!.querySelector("[data-count-badge]")).toBeNull();
    expect(strip()!.textContent).toContain("conversation.incoming.hold · B");
  });
  it("steps aside while a paused agent is in a revert review (the pause row has the entry), not under a project pause", () => {
    fx.paused = true;
    render({ pendingCount: 2, review: { phase: "committed" } });
    expect(strip()).toBeNull();
    fx.projectPaused = true;
    render({ pendingCount: 2, review: { phase: "committed" } });
    expect(strip()).not.toBeNull();
  });
});

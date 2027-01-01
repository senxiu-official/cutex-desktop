// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { BOUNDED_BUS_FEATURE } from "../src/shared/boundedBus";
import { ASKS_FEATURE } from "../src/renderer/src/lib/delegations";
import { CommunicationsPage } from "../src/renderer/src/modules/projects/pages/Communications";
import type { ProjectPageProps } from "../src/renderer/src/modules/projects/pages/types";

const fixture = vi.hoisted(() => ({
  api: { asks: vi.fn(), busMessages: vi.fn() },
  features: new Set<string>(),
  sidebar: {
    active: ["director", "member"].map(id => ({ cutexSessionId: id, displayName: id, lifecycle: "active" })),
    hostRows: { director: { projectId: "p" }, member: { projectId: "p" } },
  },
}));
vi.mock("../src/renderer/src/bridge", () => ({ apiFor: () => fixture.api }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({
  useTargetFeatures: () => fixture.features, useTargetSidebar: () => fixture.sidebar,
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string) => key }) }));
vi.mock("../src/renderer/src/components/Avatar", () => ({ Avatar: () => <i /> }));
vi.mock("../src/renderer/src/components/EntitySelect", () => ({ EntitySelect: () => null }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({ Select: () => null }));

it("renders a first page while a sender is pending, then flips sides on member focus and loads earlier records only on demand", async () => {
  fixture.features = new Set([BOUNDED_BUS_FEATURE, ASKS_FEATURE]);
  const at = new Date().toISOString();
  fixture.api.asks.mockResolvedValue([{
    askId: "task", requester: { kind: "agent", cutexSessionId: "director" }, target: "member",
    title: "Review", createdAt: at, execution: "running", projectId: "p",
    attempt: { state: "running", progress: [{ text: "Checking tests" }] },
  }]);
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  fixture.api.busMessages.mockImplementation(async (id, q) => {
    if (id === "member") await waiting;
    const more = id === "member" && !q.cursor;
    return { cutexSessionId: id, direction: "sent",
      messages: id === "member" ? [{ messageId: q.cursor ?? "now", deliveryKind: "note",
        body: "Note", sentAt: at, toCutexSessionId: "director" }] : [],
      page: { hasMore: more, nextCursor: more ? "older" : null } };
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const row = (id: string) => host.querySelector<HTMLElement>(`[data-communication="${id}"]`)!;
  const onRight = (id: string) => row(id).lastElementChild?.classList.contains("flex-row-reverse");
  try {
    const props = { hostId: "local", projectId: "p", project: { director_cutex_session_id: "director" } } as ProjectPageProps;
    await act(async () => { root.render(<CommunicationsPage {...props} />); });
    expect(host.querySelector("[role=region]")?.getAttribute("aria-busy")).toBe("true");
    expect(onRight("ask:task")).toBe(true);
    expect(row("ask:task").querySelector("time")?.parentElement?.textContent).toContain("director");
    expect(row("ask:task").querySelector('[data-tip*="Checking tests"]')).not.toBeNull();
    // Review 12-19 P2 (a 232 px Shelf scrolled sideways and lost 9 times): inside the page's gutters the row's name,
    // status and time wrap instead of running past the edge, both directions; the name never collapses to nothing, the
    // status is capped by the row, and the busy mark on an avatar stays inside it.
    for (const id of ["ask:task"]) {
      const head = row(id).querySelector<HTMLElement>("[data-comms-row-head]")!;
      expect(head.classList.contains("flex-wrap")).toBe(true);
      expect(head.querySelector("time")).not.toBeNull();
      expect(head.firstElementChild!.classList.contains("min-w-0")).toBe(false);
      expect(head.firstElementChild!.classList.contains("max-w-full")).toBe(true);
      expect(head.querySelector<HTMLElement>("[data-comms-row-status]")!.className).toContain("max-w-[min(7rem,100%)]");
      for (const el of row(id).querySelectorAll<HTMLElement>("[class*=absolute]")) expect(el.className).not.toMatch(/(^|\s)-(right|left)-/);
    }
    await act(async () => { release(); });
    expect(onRight("bus:now")).toBe(false);
    expect(fixture.api.busMessages).toHaveBeenCalledTimes(2);
    await act(async () => { row("bus:now").querySelector("button")!.click(); });
    expect(onRight("ask:task")).toBe(false);
    expect(onRight("bus:now")).toBe(true);
    const older = Array.from(host.querySelectorAll("button")).find(b => b.textContent === "projects.comms.older");
    await act(async () => { older!.click(); });
    expect(row("bus:older")).not.toBeNull();
    expect(fixture.api.busMessages).toHaveBeenCalledTimes(3);
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});

it("shows a delegation line on a note as that delegation's row: its label, title and text, never the raw line", async () => {
  fixture.features = new Set([BOUNDED_BUS_FEATURE, ASKS_FEATURE]);
  const at = new Date().toISOString();
  fixture.api.asks.mockResolvedValue([{
    askId: "delegation-98bbd6f0", requester: { kind: "agent", cutexSessionId: "director" }, target: "member",
    title: "Redraw the figures", createdAt: at, execution: "running", projectId: "p", attempt: { state: "running" },
  }]);
  const bodies: Record<string, string> = {
    rev: "[delegation delegation-98bbd6 · revision v2] from agent director\nOnly the legend.\n(This revises the delegation you are handling.)",
    odd: "[delegation delegation-98bbd6 · handoff-check] from agent director\nPush first.",
  };
  fixture.api.busMessages.mockImplementation(async (id) => ({ cutexSessionId: id, direction: "sent",
    messages: id === "director" ? Object.entries(bodies).map(([messageId, body]) => ({ messageId, deliveryKind: "note", body, sentAt: at, toCutexSessionId: "member" })) : [],
    page: { hasMore: false, nextCursor: null } }));
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const row = (id: string) => host.querySelector<HTMLElement>(`[data-communication="${id}"]`)!;
  try {
    const props = { hostId: "local", projectId: "p", project: { director_cutex_session_id: "director" } } as ProjectPageProps;
    await act(async () => { root.render(<CommunicationsPage {...props} />); });
    await act(async () => {});
    expect(row("bus:rev").querySelector("[data-comms-row-variant]")?.getAttribute("data-comms-row-variant")).toBe("revision");
    expect(row("bus:rev").textContent).toContain("projects.comms.delegation.revision");
    expect(row("bus:rev").textContent).toContain("Redraw the figures · Only the legend.");
    expect(row("bus:odd").querySelector("[data-comms-row-code]")?.textContent).toBe("handoff-check");
    for (const id of ["bus:rev", "bus:odd"]) {
      // The short id in the line resolves to the listed delegation: the jump to it is offered.
      expect(row(id).querySelector('[aria-label="projects.comms.jump"]')).not.toBeNull();
      const toggle = Array.from(row(id).querySelectorAll<HTMLButtonElement>("button[aria-expanded]")).at(-1)!;
      await act(async () => { toggle.click(); });
      expect(row(id).textContent).not.toContain("[delegation");
      expect(row(id).textContent).not.toContain("This revises");
      // The label heads the row (its chip); the expanded line names only who sent it to whom (review 12-30 P3).
      expect(row(id).querySelector(".selectable > .mb-1")?.textContent).toBe("director → member");
    }
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});

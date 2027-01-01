import { describe, expect, it } from "vitest";
import { letterKey, pageFacts } from "../src/renderer/src/lib/altOverlayFacts";
import { emptyLayout, type SideInstance, type SideViewContext } from "../src/renderer/src/lib/sideLayout";
import { lendOverlayCounts, overlayCounts } from "../src/renderer/src/lib/altOverlayCounts";

const ctx: SideViewContext = { hostId: "local", sessionId: "one", workspaceKey: null, available: kind => kind !== "test.disabled" };
function scene() {
  const layout = emptyLayout();
  const instance = (kind: SideInstance["kind"], sessionId = "one"): SideInstance => ({
    kind, binding: { kind: "agent", hostId: "local", sessionId }, state: null, key: null, v: 1, pinned: false, lastActiveAt: 0,
  });
  layout.instances = {
    chat: instance("whatsapp.web"), doc: instance("test.notes"), job: instance("test.jobs"),
    peer: instance("test.notes", "two"), off: instance("test.disabled"),
  };
  layout.pages = [{ id: "a", groups: [], cards: [
    { id: "c", kind: "test.notes", active: "doc", tabs: Object.keys(layout.instances), collapsed: false, size: 1 },
  ] }];
  return layout;
}

describe("keyboard overlay snapshots", () => {
  it("counts visible tabs, pending, unread and running separately, with no extra dot for page news", () => {
    const facts = pageFacts(scene(), "a", ctx, {
      chat: { title: "chat", attention: 6, unread: true },
      doc: { title: "doc", busy: true, attention: 2 },
      job: { title: "jobs", busy: true, unread: true },
      peer: { title: "hidden", attention: 5 },
      off: { title: "unavailable", busy: true },
    }, new Map([["test.jobs", { pending: 0, running: 3 }]]), true);
    expect(facts).toEqual({ tabs: 3, running: 4, pending: 2, unread: 7 });
  });

  it("keeps a lone page dot, ignores dormant instances and does not invent unavailable counts", () => {
    expect(pageFacts(scene(), "a", ctx, {}, new Map(), true)).toEqual({ tabs: 3, pending: 0, running: 0, unread: 1 });
    expect(pageFacts(scene(), "a", { ...ctx, sessionId: "two" }, {}, new Map(), false).tabs).toBe(1);
    expect(pageFacts(scene(), "missing", ctx, {}, new Map(), false).tabs).toBe(0);
  });

  it.each([1, 26, 27, 52, 81])("provides distinct keys with no ambiguous prefix for %i targets", total => {
    const keys = Array.from({ length: total }, (_, i) => letterKey(i, total));
    expect(keys[0]).toBe("A");
    for (const key of keys) expect(keys.filter(k => k.startsWith(key))).toEqual([key]);
  });

  it("releases optional module caches only when their own activation ends", () => {
    const a = new AbortController(), b = new AbortController();
    lendOverlayCounts(a.signal, "alarms", () => 1);
    lendOverlayCounts(b.signal, "alarms", () => 2);
    a.abort();
    expect(overlayCounts.alarms?.("local", "one")).toBe(2);
    b.abort();
    expect(overlayCounts.alarms).toBeUndefined();
  });
});

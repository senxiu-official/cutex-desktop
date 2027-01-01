// @vitest-environment jsdom
// 时间线条目全览 (owner 2026-12-05, dev/timelineGallery): every timeline entry kind, every timeline.tool and
// timeline.received registration, every core tool row kind and agent tool verb, and every turn state appear in at
// least one case — a new kind or registration fails here until the gallery shows it. Every case renders.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: { openExternal: () => Promise.resolve() }, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => false, useModulePref: (_m: string, _k: string, d: unknown) => [d, () => {}], useModuleStatuses: () => new Map(), usePlacement: () => () => "default" }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { side: { open: () => ({ status: "opened" }) }, refs: {}, ui: { notice: () => {} } }, appModules: () => ({ modules: [], subscribe: () => () => {}, placements: () => new Map(), placement: () => undefined }) }));
vi.mock("../src/renderer/src/lib/sideServices", () => ({ sideShowsHost: () => true, sideOpen: vi.fn() }));

const { GALLERY_CASES, galleryTimeline } = await import("../src/renderer/src/dev/timelineGallery/cases");
const { caseIds } = await import("../src/renderer/src/dev/timelineGallery/types");
const { ENTRY_KINDS, STANDARD_TOOL_KINDS, WEB_TOOL_KINDS, TURN_STATES } = await import("../src/renderer/src/dev/timelineGallery/coverage");
const { orderedEntries } = await import("../src/renderer/src/lib/timeline");
const { standardToolRow } = await import("../src/renderer/src/lib/standardToolRows");
const { webToolRow } = await import("../src/renderer/src/lib/webToolRows");
const { agentToolVerbs, taskToolRow } = await import("../src/renderer/src/lib/taskRows");
const { MODULES } = await import("../src/renderer/src/modules/registry");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Which = "agent" | "pa";
const views = GALLERY_CASES.flatMap((c) => (["agent", "pa"] as Which[]).filter((w) => !c.only || c.only === w).map((w) => {
  const ids = caseIds(c.id, "local", w);
  const timeline = galleryTimeline(c, ids);
  return { c, w, ids, timeline, entries: orderedEntries(timeline) };
}));
const entries = views.flatMap((v) => v.entries);
const toolItems = entries.flatMap((e) => (e.kind === "tool" ? [e.item] : []));

/** The host's order (plugin-host module-host: order, then module order, then registration order). */
function registrations<K extends "timeline.tool" | "timeline.received">(slot: K) {
  const rows = MODULES.flatMap((m, moduleOrder) => ((m.contributes as Record<string, unknown[] | undefined>)[slot] ?? []).map((item, sequence) => ({ module: m.id, item: item as { id: string; order?: number; match?: (i: unknown) => boolean; schemas?: string[] }, moduleOrder, sequence })));
  return rows.sort((a, b) => (a.item.order ?? 0) - (b.item.order ?? 0) || a.moduleOrder - b.moduleOrder || a.sequence - b.sequence);
}

describe("the gallery's cases", () => {
  it("have unique ids and a full heading", () => {
    const ids = GALLERY_CASES.map((c) => c.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of GALLERY_CASES) {
      expect(c.id, c.id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
      expect(c.kind && c.state && c.renderer, c.id).toBeTruthy();
    }
  });

  it("show every timeline entry kind", () => {
    const seen = new Set(entries.map((e) => e.kind));
    expect(Object.keys(ENTRY_KINDS).filter((k) => !seen.has(k as never))).toEqual([]);
  });

  it("draw every timeline.tool registration (the first matching renderer, as the host picks it)", () => {
    const regs = registrations("timeline.tool");
    const hit = new Set<string>();
    for (const item of toolItems) {
      const first = regs.find((r) => { try { return !!r.item.match?.(item); } catch { return false; } });
      if (first) hit.add(first.item.id);
    }
    expect(regs.map((r) => r.item.id).filter((id) => !hit.has(id))).toEqual([]);
  });

  it("receive every timeline.received schema", () => {
    const schemas = new Set(entries.flatMap((e) => (e.kind === "received" && e.message.schema ? [e.message.schema] : [])));
    const missing = registrations("timeline.received").flatMap((r) => (r.item.schemas ?? []).filter((s) => !schemas.has(s)).map((s) => `${r.item.id}: ${s}`));
    expect(missing).toEqual([]);
  });

  it("show every core tool row kind and every agent tool verb", () => {
    const standard = new Set(toolItems.flatMap((i) => { const m = standardToolRow(i); return m ? [m.kind] : []; }));
    expect(Object.keys(STANDARD_TOOL_KINDS).filter((k) => !standard.has(k as never))).toEqual([]);
    const web = new Set(toolItems.flatMap((i) => { const m = webToolRow(i); return m ? [m.kind] : []; }));
    expect(Object.keys(WEB_TOOL_KINDS).filter((k) => !web.has(k as never))).toEqual([]);
    const tools = new Set(toolItems.flatMap((i) => (i.type === "mcpToolCall" && i.server === "cutex" ? [String(i.tool)] : [])));
    const verbs = agentToolVerbs();
    const verbSeen = new Set([...tools].flatMap((t) => (verbs[t] ? [verbs[t]] : [])));
    expect([...new Set(Object.values(verbs))].filter((v) => !verbSeen.has(v))).toEqual([]);
    // every task row model the gallery's cutex calls make (no call that should be a task row falls through)
    expect(toolItems.filter((i) => i.type === "mcpToolCall" && i.server === "cutex" && verbs[String(i.tool)] && !taskToolRow(i)).map((i) => i.id)).toEqual([]);
  });

  it("show every turn state", () => {
    const states = new Set(views.flatMap((v) => v.timeline.turns.map((t) => t.status)));
    expect(TURN_STATES.filter((s) => !states.has(s))).toEqual([]);
  });

  it("show each conversation: ordinary agents and personal assistants both have cases", () => {
    expect(views.some((v) => v.w === "agent")).toBe(true);
    expect(views.some((v) => v.w === "pa")).toBe(true);
  });
});

describe("every case renders", () => {
  it("in the real TimelineBody without throwing", async () => {
    const { TimelineBody } = await import("../src/renderer/src/components/Timeline");
    const { usePa } = await import("../src/renderer/src/lib/personalAssistantStore");
    usePa.setState({ byHost: { local: { assistants: GALLERY_CASES.map((c) => ({ id: `pa-${c.id}`, sessionId: `gp-${c.id}` })) } as never } });
    const failed: string[] = [];
    for (const v of views) {
      const node = document.createElement("div");
      document.body.append(node);
      const root = createRoot(node);
      try {
        await v.c.seed?.(v.ids);
        await act(async () => root.render(h(TimelineBody, { timeline: v.timeline, version: 1, sessionId: v.ids.sessionId, nameOf: (id: string) => id })));
        if (!node.textContent?.trim() && !node.querySelector("img,svg")) failed.push(`${v.c.id}/${v.w}: empty`);
      } catch (e) {
        failed.push(`${v.c.id}/${v.w}: ${String(e).slice(0, 200)}`);
      } finally {
        await act(async () => root.unmount());
        node.remove();
      }
    }
    expect(failed).toEqual([]);
  }, 300_000);
});

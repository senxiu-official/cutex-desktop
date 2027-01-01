// @vitest-environment jsdom
// Display issues the timeline gallery found (gallery review 2026-12-05, delegation 0f3b9a): a context compaction shows
// a light divider; imageView reads 看了图片 + the file name with a thumbnail; an owner message with a skill carries a
// skill tag; a failed Claude tool with no safety block keeps its own row (the safety module passes it on); a web
// search with no query yet reads 正在搜索网页…; a bookmarked turn in a narrow layout shows its mark inline. And the
// cutex agent rows that need an approval are drawn by conversation.agentTools on purpose (071a54e8c).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key), locale: "en" }) }));
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => false, useModulePref: (_m: string, _k: string, d: unknown) => [d, () => {}], useModuleStatuses: () => new Map(), usePlacement: () => () => "default" }));

import type { EventEnvelope } from "@cutex-desktop/protocol";
import { applyEvent, emptyTimeline, entryFromItem, type RawItem } from "../src/renderer/src/lib/timeline";
import { toolDetail, webSearchPending } from "../src/renderer/src/lib/workGroups";
import { itemMedia } from "../src/renderer/src/lib/itemMedia";
import { toolRendererFor, toolRenderersFor } from "../src/renderer/src/lib/timelineRenderers";
import { TimelineViewContext, type TimelineView } from "../src/renderer/src/modules/timelineItemsView";
import type { AppSlotEntry } from "../src/renderer/src/modules/slots";
import { CODEX_FEATURES } from "../src/renderer/src/lib/agentFeatures";
import { CompactionDivider } from "../src/renderer/src/components/CompactionDivider";
import { MessageSkillTags } from "../src/renderer/src/components/MessageSkillTags";

const { MODULES } = await import("../src/renderer/src/modules/registry");
const { ToolOutlet } = await import("../src/renderer/src/modules/TimelineOutlet");
const { BookmarkRibbon } = await import("../src/renderer/src/modules/bookmarks/BookmarkRibbon");
const { useBookmarks } = await import("../src/renderer/src/modules/bookmarks/state");
const { turnRef } = await import("../src/renderer/src/lib/refs");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let node: HTMLElement;
beforeEach(() => {
  node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
});
const render = (el: React.ReactElement) => act(async () => root.render(el));

/** Every module's timeline.tool registration in the host's order, all shown. */
function toolEntries(): AppSlotEntry<"timeline.tool">[] {
  const rows = MODULES.flatMap((m, moduleOrder) => (((m.contributes as Record<string, unknown[] | undefined>)["timeline.tool"] ?? []) as AppSlotEntry<"timeline.tool">["item"][]).map((item, sequence) => ({ moduleId: m.id, item, moduleOrder, sequence })));
  rows.sort((a, b) => (a.item.order ?? 0) - (b.item.order ?? 0) || a.moduleOrder - b.moduleOrder || a.sequence - b.sequence);
  return rows.map((r) => ({ moduleId: r.moduleId, item: r.item, mode: "show" }) as unknown as AppSlotEntry<"timeline.tool">);
}
const dyn = (id: string, tool: string, args: Record<string, unknown>, output: string, status: "completed" | "failed" = "failed"): RawItem =>
  ({ type: "dynamicToolCall", id, namespace: "claude", tool, arguments: args, status, contentItems: [{ type: "inputText", text: output }], success: status === "completed", durationMs: 1000 });

describe("1 · context compaction", () => {
  it("is a compaction notice, not a skipped item; live, it carries the time it was received", () => {
    expect(entryFromItem({ type: "contextCompaction", id: "cc" }, "t1")).toEqual({ kind: "notice", id: "cc", turnId: "t1", compaction: { at: null } });
    const state = emptyTimeline();
    const env = {
      contractVersion: 2, eventId: "e1", cursor: "c1", streamId: "s", sequence: 1, receivedAt: "2026-12-05T01:02:03Z", cutexSessionId: "a", hostId: "local",
      source: "app_server", sensitivity: "owner", correlation: { threadId: "th", turnId: "t1" },
      native: { kind: "notification", message: { method: "item/completed", params: { threadId: "th", turnId: "t1", item: { type: "contextCompaction", id: "cc" } } } },
    } as unknown as EventEnvelope;
    applyEvent(state, env);
    const entry = state.entries.get("cc");
    expect(entry?.kind === "notice" && entry.compaction).toEqual({ at: Date.parse("2026-12-05T01:02:03Z") / 1000 });
  });

  it("draws a light divider with the words, and the time when there is one", async () => {
    await render(h(CompactionDivider, { at: null }));
    const el = node.querySelector("[data-compaction-marker]")!;
    expect(el.getAttribute("role")).toBe("separator");
    expect(el.textContent).toBe("timeline.compacted");
    await render(h(CompactionDivider, { at: Date.parse("2026-12-05T01:02:03Z") / 1000 }));
    expect(node.querySelector("[data-compaction-marker]")!.textContent).toMatch(/timeline\.compacted· 12-05 \d\d:02/);
  });
});

describe("2 · imageView", () => {
  const item: RawItem = { type: "imageView", id: "iv", path: "D:\\work\\demo\\screenshots\\settings.png" };
  it("names the file and shows it as a path image (read through the host's file channel)", () => {
    expect(toolDetail(item)).toBe("settings.png");
    expect(toolDetail({ type: "imageView", id: "iv2", path: "/srv/a/b.jpg" })).toBe("b.jpg");
    expect(itemMedia(item).images).toEqual([{ kind: "path", path: "D:\\work\\demo\\screenshots\\settings.png" }]);
  });
});

describe("3 · an owner message with a skill", () => {
  it("shows a small tag per skill (name, the path as its tooltip)", async () => {
    await render(h(MessageSkillTags, { skills: [{ name: "release-notes", path: "D:/work/.codex/skills/release-notes/SKILL.md" }] }));
    const tag = node.querySelector<HTMLElement>("[data-message-skill='release-notes']")!;
    expect(tag.textContent).toBe("message.skillTagrelease-notes");
    expect(tag.title).toBe("D:/work/.codex/skills/release-notes/SKILL.md");
  });
});

describe("4 · a failed Claude tool without a safety block", () => {
  const read = dyn("rd", "Read", { file_path: "D:/work/demo/config/legacy.toml" }, "File does not exist.");
  const view: TimelineView = { sessionId: "ga", hostId: "local", agent: CODEX_FEATURES, tools: toolEntries(), received: [] };

  it("the safety module matches first, then the tool's own row (the chain the outlet walks)", () => {
    expect(toolRendererFor(read, view.tools)?.item.id).toBe("safety-grants.tool");
    expect(toolRenderersFor(read, view.tools).map((e) => e.item.id)).toEqual(["safety-grants.tool", "conversation.standardTools"]);
  });

  it("renders the 读取 row marked failed, not 「调用工具 claude.Read」", async () => {
    await render(h(TimelineViewContext.Provider, { value: view }, h(ToolOutlet, { item: read, sessionId: "ga" })));
    const row = node.querySelector<HTMLElement>("[data-tool-row]")!;
    expect(row.dataset.toolView).toBe("read");
    expect(row.textContent).not.toContain("tool.mcp");
    expect(row.textContent).toContain("taskrow.outcome.failed");
    expect(node.querySelector("[data-safety-line]")).toBeNull();
  });

  it("WebFetch keeps its web row the same way", async () => {
    const fetch = dyn("wf", "WebFetch", { url: "https://intranet.example.com/wiki" }, "Request failed with status code 403");
    await render(h(TimelineViewContext.Provider, { value: view }, h(ToolOutlet, { item: fetch, sessionId: "ga" })));
    expect(node.querySelector<HTMLElement>("[data-tool-row]")!.dataset.toolView).toBe("webPage");
  });
});

describe("5 · cutex agent tools that wait for the owner", () => {
  it("are drawn by conversation.agentTools before approvals.tool, on purpose: the row follows the live approval itself", () => {
    const ids = toolEntries().map((e) => e.item.id);
    expect(ids.indexOf("conversation.agentTools")).toBeLessThan(ids.indexOf("approvals.tool"));
    // The live state (等待授权 / 已批准 / 已拒绝 / 审批已处理) is covered in liveApproval.test.tsx.
  });
});

describe("6 · a web search with no query yet", () => {
  it("is pending while its turn runs (正在搜索网页…), not an empty 搜索网页 row", () => {
    const started: RawItem = { type: "webSearch", id: "ws", query: "", action: null };
    expect(webSearchPending(started, true)).toBe(true);
    expect(webSearchPending(started, false)).toBe(false);
    expect(webSearchPending({ ...started, query: "electron 33" }, true)).toBe(false);
    expect(webSearchPending({ ...started, action: { type: "openPage", url: "https://example.com" } }, true)).toBe(false);
  });
});

describe("7 · a bookmarked turn in a narrow layout", () => {
  it("shows the mark inline at the turn's end (it used to draw nothing there)", async () => {
    const ref = turnRef({ hostId: "local", sessionId: "ga", turnId: "t1", agentName: "Alden" });
    useBookmarks.setState((s) => ({ document: { ...s.document, records: [{ id: "bm-1", createdAt: "2026-12-05T00:00:00Z", ref }] } }));
    await render(h(BookmarkRibbon, { hostId: "local", sessionId: "ga", turnId: "t1", where: "inline", width: 360 }));
    expect(node.querySelector("[data-bookmark-inline]")?.textContent).toBe("bookmarks.ribbonInline");
    await render(h(BookmarkRibbon, { hostId: "local", sessionId: "ga", turnId: "t2", where: "inline", width: 360 }));
    expect(node.querySelector("[data-bookmark-inline]")).toBeNull();
  });
});

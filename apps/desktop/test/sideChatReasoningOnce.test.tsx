// @vitest-environment jsdom
// A reasoning summary sent again under new item ids shows once (owner 2026-12-20, 侧聊: three 思考 blocks, each repeating
// the one before plus one more part — Planning… / Designing… / Generating…; the Claude adapter gives repeated callbacks
// of one message new ids). Side chats and the main conversation (lib/workGroups) show one block that keeps its first
// id, so a 思考 the owner opened stays open (review of 0a90f5b65); different or short reasoning still shows apart.
import { act, createElement as h, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { mergeRepeatedReasoning } from "../src/renderer/src/lib/reasoning";
import type { TimelineEntry } from "../src/renderer/src/lib/timeline";
import { describe, expect, it, vi } from "vitest";
import type { SideChat, SideEvent } from "../src/shared/sideChat";
import { orderedEntries } from "../src/renderer/src/lib/timeline";
import { segmentEntries } from "../src/renderer/src/lib/workGroups";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/store", () => ({
  useApp: (select: (s: object) => unknown) => select({}),
  viewOf: () => undefined, agentHost: () => "local", sidebarOf: () => undefined, viewHostOf: () => "local", featuresOf: () => new Set(),
}));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string) => key, locale: "en" }),
}));

const { sideEntries, sideTimeline } = await import("../src/renderer/src/modules/side-chat/model");
const { SideEntry } = await import("../src/renderer/src/modules/side-chat/SideChatBody");

const T = "turn-1";
const PLAN = "**Planning manual random sequence generation**";
const DESIGN = "**Designing chunked randomized integer sequence**";
const DRAFT = "**Generating 313-number randomized sequence draft**";
const ANSWER = "Here are 313 numbers in chunks of 20.";

/** One reasoning item streamed as the runtimes send it: started (empty), a part added and its text in two deltas per
 *  summary part, then completed with the parts. */
function reasoningItem(id: string, parts: string[], seq: { n: number }): SideEvent[] {
  const e = (method: string, params: unknown): SideEvent => ({ seq: ++seq.n, method, params });
  const out = [e("item/started", { threadId: "side", turnId: T, item: { type: "reasoning", id, summary: [], content: [] } })];
  parts.forEach((part, summaryIndex) => {
    out.push(e("item/reasoning/summaryPartAdded", { threadId: "side", turnId: T, itemId: id, summaryIndex }));
    const half = Math.ceil(part.length / 2);
    out.push(e("item/reasoning/summaryTextDelta", { threadId: "side", turnId: T, itemId: id, delta: part.slice(0, half), summaryIndex }));
    out.push(e("item/reasoning/summaryTextDelta", { threadId: "side", turnId: T, itemId: id, delta: part.slice(half), summaryIndex }));
  });
  out.push(e("item/completed", { threadId: "side", turnId: T, item: { type: "reasoning", id, summary: parts, content: [] } }));
  return out;
}

/** The owner's side chat: the same reasoning summary updated twice, each update under a new item id, then the answer. */
function repeatedSnapshots(updates: string[][] = [[PLAN, DESIGN], [PLAN, DESIGN], [PLAN, DESIGN, DRAFT]]): SideEvent[] {
  const seq = { n: 1 };
  const e = (method: string, params: unknown): SideEvent => ({ seq: ++seq.n, method, params });
  return [
    e("turn/started", { threadId: "side", turn: { id: T, status: "inProgress", items: [] } }),
    e("item/completed", { threadId: "side", turnId: T, item: { id: "u", type: "userMessage", content: [{ type: "text", text: "Give me 313 random numbers" }] } }),
    ...updates.flatMap((parts, i) => reasoningItem(`rs-${i + 1}`, parts, seq)),
    e("item/started", { threadId: "side", turnId: T, item: { type: "agentMessage", id: "answer", text: "" } }),
    e("item/agentMessage/delta", { threadId: "side", turnId: T, itemId: "answer", delta: ANSWER }),
    e("item/completed", { threadId: "side", turnId: T, item: { type: "agentMessage", id: "answer", text: ANSWER } }),
    e("turn/completed", { threadId: "side", turn: { id: T, status: "completed", items: [] } }),
  ];
}
const chatOf = (events: SideEvent[]): SideChat => ({
  id: "c", sessionId: "s", threadId: "side", anchorTurnId: null, lastTurnId: null, forkedThroughTurnId: null, runtimeGeneration: 1,
  status: "ready", createdAt: "2026-12-20T00:00:00Z", updatedAt: "2026-12-20T00:00:01Z", activeTurnId: null, revision: events.at(-1)?.seq ?? 0,
  events, pendingRequests: [], truncated: false, model: null, effort: null,
} as unknown as SideChat);
const thinkingBlocks = (chat: SideChat) => {
  const html = renderToStaticMarkup(h(Fragment, null, sideEntries(chat).map(entry => h(SideEntry, { key: entry.id, entry }))));
  return (html.match(/side-chat\.reasoning/g) ?? []).length;
};

describe("a reasoning summary updated under new item ids", () => {
  it("the data holds three reasoning items; the side chat shows one 思考 block with every part", () => {
    const chat = chatOf(repeatedSnapshots());
    expect(orderedEntries(sideTimeline(chat)).filter(e => e.kind === "reasoning")).toHaveLength(3);
    const shown = sideEntries(chat).filter(e => e.kind === "reasoning");
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ id: "rs-1", summary: [PLAN, DESIGN, DRAFT], streaming: false });
    expect(thinkingBlocks(chat)).toBe(1);
  });

  // Before the first text there is no block (as the main conversation: reasoning without text is not a step).
  it("mid-stream, every read shows one block: the latest snapshot so far", () => {
    const events = repeatedSnapshots();
    for (let end = 3; end <= events.length; end++) expect({ end, blocks: thinkingBlocks(chatOf(events.slice(0, end))) }).toEqual({ end, blocks: end < 5 ? 0 : 1 });
  });

  it("the main conversation's work group shows it once too", () => {
    const segments = segmentEntries(orderedEntries(sideTimeline(chatOf(repeatedSnapshots()))));
    const steps = segments.flatMap(s => (s.kind === "work" ? s.steps : []));
    expect(steps.filter(s => s.kind === "reasoning").map(s => s.id)).toEqual(["rs-1"]);
    // The work group keeps its id (its open state) through every update.
    const events = repeatedSnapshots();
    const groupIds = new Set<string>();
    for (let end = 6; end <= events.length; end++) {
      const work = segmentEntries(orderedEntries(sideTimeline(chatOf(events.slice(0, end))))).find(s => s.kind === "work");
      if (work) groupIds.add(work.id);
    }
    expect([...groupIds]).toEqual(["work:rs-1"]);
  });

  // Review of 0a90f5b65, finding 2: the block the owner opened must stay open (and the same element) as ids change.
  it("an opened 思考 stays open, the same element, through the repeats, the catch-up and the end of the turn", () => {
    const events = repeatedSnapshots();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const draw = (end: number) => act(() => root.render(h(Fragment, null, sideEntries(chatOf(events.slice(0, end))).map(entry => h(SideEntry, { key: entry.id, entry })))));
    let end = 3;
    for (; !host.querySelector("details"); end++) draw(end);
    const opened = host.querySelector("details")!;
    opened.open = true;
    for (; end <= events.length; end++) {
      draw(end);
      expect({ end, blocks: host.querySelectorAll("details").length, same: host.querySelector("details") === opened, open: opened.open }).toEqual({ end, blocks: 1, same: true, open: true });
    }
    expect(opened.textContent).toContain("Generating 313-number randomized sequence draft");
    act(() => root.unmount());
    host.remove();
  });

  // Review of 0a90f5b65, finding 1: independent items that only share a short prefix are not merged.
  it("independent reasoning that only shares a short prefix stays separate", () => {
    const r = (id: string, summary: string[], content: string[] = [], turnId = "t"): TimelineEntry =>
      ({ kind: "reasoning", id, turnId, summary, content, streaming: false, startedAt: null, completedAt: null });
    const ids = (entries: TimelineEntry[]) => mergeRepeatedReasoning(entries).map(e => e.id);
    expect(ids([r("a", ["Yes"]), r("b", ["Yesterday"])])).toEqual(["a", "b"]);
    expect(ids([r("a", ["Longer"]), r("b", ["Long"])])).toEqual(["a", "b"]);
    expect(ids([r("a", [], ["Task 1"]), r("b", [], ["Task 10"])])).toEqual(["a", "b"]);
    expect(ids([r("a", [], [PLAN, DESIGN]), r("b", [], [PLAN, DESIGN, DRAFT])])).toEqual(["a", "b"]);
    expect(ids([r("a", [PLAN]), r("b", [PLAN, DESIGN])])).toEqual(["a", "b"]);
    expect(ids([r("a", [PLAN, DESIGN]), r("b", [PLAN, `${DESIGN} again`])])).toEqual(["a", "b"]);
    expect(ids([r("a", [PLAN, DESIGN]), { kind: "agent", id: "m", turnId: "t", text: "x", streaming: false }, r("b", [PLAN, DESIGN, DRAFT])])).toEqual(["a", "m", "b"]);
    expect(ids([r("a", [PLAN, DESIGN]), r("b", [PLAN, DESIGN, DRAFT], [], "t2")])).toEqual(["a", "b"]);
    // A long single part that grows is a repeat; the same part when short is not.
    const long = "x".repeat(90);
    expect(ids([r("a", [long]), r("b", [`${long} and more`])])).toEqual(["a"]);
    // A shorter item that completed is re-judged as different thinking and shows.
    expect(ids([r("a", [PLAN, DESIGN]), r("b", [PLAN])])).toEqual(["a", "b"]);
    // The same single short part twice: too short to call a repeat, both show.
    expect(ids([r("a", ["Yes"]), r("b", ["Yes"])])).toEqual(["a", "b"]);
    // A long single part followed by one that only starts like it (not a whole repeat of it) stays apart.
    expect(ids([r("a", [long]), r("b", [long.slice(0, 85)])])).toEqual(["a", "b"]);
  });

  // Taking over 5004facb1 (Director 12-21): a newer item still streaming is held back only while everything it says is
  // already in the block; the moment it says something else it shows as its own block, and nothing is merged into it.
  it("a streaming item is held back only while it repeats the block; once it differs it shows apart", () => {
    const r = (id: string, summary: string[], streaming = false): TimelineEntry =>
      ({ kind: "reasoning", id, turnId: "t", summary, content: [], streaming, startedAt: null, completedAt: null });
    const shown = (entries: TimelineEntry[]) => mergeRepeatedReasoning(entries).map(e => (e.kind === "reasoning" ? [e.id, e.summary.length] : [e.id]));
    expect(shown([r("a", [PLAN, DESIGN]), r("b", [PLAN, DESIGN.slice(0, 12)], true)])).toEqual([["a", 2]]);
    expect(shown([r("a", [PLAN, DESIGN]), r("b", [PLAN, "**Checking"], true)])).toEqual([["a", 2], ["b", 2]]);
    expect(shown([r("a", [PLAN, DESIGN]), r("b", ["**Something else"], true)])).toEqual([["a", 2], ["b", 1]]);
    // Held back, then grown past the block: it replaces the block in place, under the first id.
    expect(shown([r("a", [PLAN, DESIGN]), r("b", [PLAN, DESIGN, "**Gen"], true)])).toEqual([["a", 3]]);
  });

  it("the main conversation: the reasoning step keeps its first id (its key, so an opened row stays open) at every read", () => {
    const events = repeatedSnapshots();
    const stepIds = new Set<string>();
    for (let end = 5; end <= events.length; end++) {
      for (const seg of segmentEntries(orderedEntries(sideTimeline(chatOf(events.slice(0, end)))))) {
        if (seg.kind === "work") for (const step of seg.steps) if (step.kind === "reasoning") stepIds.add(step.id);
      }
    }
    expect([...stepIds]).toEqual(["rs-1"]);
  });

  // Review of 8236d2198, P3-1: the merged entry is the same object while nothing in it changed, so a finished work group
  // (WorkGroup memo compares its steps by reference) is not drawn again on every later stream update.
  it("the merged entry is the same object across reads while its items are, and the work group's step with it", () => {
    const r = (id: string, summary: string[], startedAt: number, completedAt: number): TimelineEntry =>
      ({ kind: "reasoning", id, turnId: "t", summary, content: [], streaming: false, startedAt, completedAt });
    const items: TimelineEntry[] = [r("a", [PLAN, DESIGN], 100, 104), r("b", [PLAN, DESIGN], 104, 106), r("c", [PLAN, DESIGN, DRAFT], 106, 112)];
    const first = mergeRepeatedReasoning(items);
    const answer = (text: string): TimelineEntry => ({ kind: "agent", id: "m", turnId: "t", text, streaming: true });
    const later = mergeRepeatedReasoning([...items, answer("Here")]);
    expect(later[0]).toBe(first[0]);
    const step = (entries: TimelineEntry[]) => segmentEntries(entries).flatMap(seg => (seg.kind === "work" ? seg.steps : []))[0];
    expect(step([...items, answer("Here")])).toBe(step([...items, answer("Here are")]));
    // A new item that grows the block is a new entry (it has more to show).
    const grown = mergeRepeatedReasoning([...items, r("d", [PLAN, DESIGN, DRAFT, "**More**"], 112, 115)]);
    expect(grown).toHaveLength(1);
    expect(grown[0]).not.toBe(first[0]);
  });

  // Review of 8236d2198, nit: the merged block's 思考 · N 秒 is the whole thinking, from the first item's start.
  it("a merged block runs from the first item's start to the latest item's end", () => {
    const r = (id: string, summary: string[], startedAt: number, completedAt: number): TimelineEntry =>
      ({ kind: "reasoning", id, turnId: "t", summary, content: [], streaming: false, startedAt, completedAt });
    const [block] = mergeRepeatedReasoning([r("a", [PLAN, DESIGN], 100, 104), r("b", [PLAN, DESIGN, DRAFT], 106, 112)]);
    expect(block).toMatchObject({ id: "a", startedAt: 100, completedAt: 112, summary: [PLAN, DESIGN, DRAFT] });
  });

  it("different thinking in one turn still shows as separate blocks", () => {
    const chat = chatOf(repeatedSnapshots([[PLAN], [DESIGN], [DRAFT]]));
    expect(sideEntries(chat).filter(e => e.kind === "reasoning").map(e => e.id)).toEqual(["rs-1", "rs-2", "rs-3"]);
    expect(thinkingBlocks(chat)).toBe(3);
  });
});

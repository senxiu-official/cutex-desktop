// 演讲者视图 (docs/design/presenter-view.md): the pure parts (timers, notes, deck, plan, the presenter channel's checks) and
// main's audience connection (attach, origin, reattach after a new document / replaced page, no queued moves).
import { describe, expect, it } from "vitest";
import {
  applyTimer, asPresenterRequest, clock, elapsed, mergeDeck, parsePageSlides, parseSpeakerNotes, returnTarget, slideChanged, stopwatch, timerView,
} from "../src/shared/presenter";
import { AudienceBridge, ATTACH_TIMEOUT_MS, deckPaths, expectedDocument, moveScript, PRESENTER_PROBE_SCRIPT, type AudienceGuest, type AudienceSnapshot } from "../src/main/presenter/audience";

describe("timers (monotonic)", () => {
  it("start, pause, resume, reset", () => {
    let w = applyTimer(stopwatch(), "start", 1000);
    expect(elapsed(w, 4000)).toBe(3000);
    w = applyTimer(w, "pause", 5000);
    expect(elapsed(w, 99_000)).toBe(4000);
    expect(timerView(w, 99_000)).toEqual({ running: false, started: true, elapsedMs: 4000 });
    w = applyTimer(w, "resume", 10_000);
    expect(elapsed(w, 12_500)).toBe(6500);
    expect(applyTimer(w, "start", 13_000)).toBe(w); // already running: no restart
    expect(applyTimer(w, "reset", 13_000)).toEqual(stopwatch());
  });
  it("resume before start does nothing; pause while paused does nothing", () => {
    const w = stopwatch();
    expect(applyTimer(w, "resume", 5)).toBe(w);
    expect(applyTimer(w, "pause", 5)).toBe(w);
  });
  it("a clock that goes backwards never counts negative", () => {
    const w = applyTimer(stopwatch(), "start", 1000);
    expect(elapsed(w, 500)).toBe(0);
  });
  it("a new slide's timer starts from zero, running only when the talk runs", () => {
    expect(slideChanged(true, 50)).toEqual({ started: true, accumulated: 0, since: 50 });
    expect(slideChanged(false, 50)).toEqual(stopwatch());
  });
  it("clock text", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(65.9)).toBe("1:05");
    expect(clock(3725)).toBe("1:02:05");
    expect(clock(-90)).toBe("-1:30");
  });
});

describe("speaker notes and the deck", () => {
  const notesJson = {
    opening: { title: "Opening", section: "Intro", seconds: 60, script: "Hello.", explanation: "", source: "", timing: { start: 0, stop: 60, cue: "smile" } },
    "ifm-01": { title: "IFM", seconds: 120, script: "All of it.", scriptParts: [{ text: "Main part." }, { text: "Only if time allows.", optional: true }, { bogus: 1 }],
      explanation: "Why.", source: "Paper 2024", timing: { start: 60, stop: 180 } },
    "appendix-a": { title: "Appendix A", optional: true, script: "Spare." },
    "": { script: "bad id" },
    broken: "not an object",
  };
  const ids = ["opening", "ifm-01", "new-slide", "appendix-a"];
  const page = parsePageSlides([
    { id: "opening", title: "Opening", section: "Intro", seconds: 60 },
    { id: "ifm-01", title: "IFM", seconds: 120 },
    { id: "new-slide", title: "Added after the notes", seconds: 30 },
    { id: "appendix-a", title: "Appendix A", optional: true },
  ]);

  it("parses records by stable id; ignores bad ids and non-object values", () => {
    const notes = parseSpeakerNotes(notesJson)!;
    expect([...notes.keys()]).toEqual(["opening", "ifm-01", "appendix-a"]);
    expect(notes.get("ifm-01")!.parts).toEqual([{ text: "Main part.", optional: false }, { text: "Only if time allows.", optional: true }]);
    expect(notes.get("opening")!.timing).toEqual({ start: 0, stop: 60, cue: "smile" });
  });
  it("invalid notes: not an object keyed by id", () => {
    expect(parseSpeakerNotes(null)).toBeNull();
    expect(parseSpeakerNotes([{ id: "x" }])).toBeNull();
    expect(parseSpeakerNotes("text")).toBeNull();
  });
  it("timing must be ordered and in range", () => {
    const notes = parseSpeakerNotes({ a: { timing: { start: 50, stop: 10 } }, b: { timing: { start: -1, stop: 3 } }, c: { timing: { start: 0, stop: 1e9 } } })!;
    expect([...notes.values()].map(n => n.timing)).toEqual([null, null, null]);
  });
  it("the page's order and ids win; a slide without notes is still there; appendices stay off the route", () => {
    const deck = mergeDeck(ids, page, parseSpeakerNotes(notesJson));
    expect(deck.slides.map(s => [s.id, s.index, s.hasNotes, s.optional])).toEqual([
      ["opening", 1, true, false], ["ifm-01", 2, true, false], ["new-slide", 3, false, false], ["appendix-a", 4, true, true]]);
    expect(deck.slides[2]!.title).toBe("Added after the notes");
    // Cumulative plan from the notes' timing; the slide without timing has none; appendix none.
    expect(deck.slides.map(s => s.plannedStart)).toEqual([0, 60, null, null]);
    expect(deck.mainSeconds).toBeNull(); // the main route is not fully planned
    expect(deck.mixedRevision).toBe(false);
  });
  it("without timing anywhere, the plan is derived only when every main slide has seconds", () => {
    const full = mergeDeck(["a", "b", "x"], parsePageSlides([{ id: "a", seconds: 60 }, { id: "b", seconds: 90 }, { id: "x", optional: true }]), null);
    expect(full.slides.map(s => [s.plannedStart, s.plannedStop])).toEqual([[0, 60], [60, 150], [null, null]]);
    expect(full.mainSeconds).toBe(150);
    const gap = mergeDeck(["a", "b"], parsePageSlides([{ id: "a", seconds: 60 }, { id: "b" }]), null);
    expect(gap.slides.map(s => s.plannedStart)).toEqual([null, null]);
    expect(gap.mainSeconds).toBeNull();
  });
  it("notes missing entirely: titles from the page, no script", () => {
    const deck = mergeDeck(ids, page, null);
    expect(deck.slides.every(s => !s.hasNotes && s.script === "")).toBe(true);
    expect(deck.slides[1]!.title).toBe("IFM");
  });
  it("notes and page disagreeing on a title or optional flag: probably two revisions", () => {
    const changed = parsePageSlides([{ id: "opening", title: "Welcome" }, { id: "ifm-01", title: "IFM" }]);
    expect(mergeDeck(["opening", "ifm-01"], changed, parseSpeakerNotes(notesJson)).mixedRevision).toBe(true);
  });
});

describe("the presenter channel: only these shapes", () => {
  it("accepts the commands", () => {
    expect(asPresenterRequest({ op: "next" })).toEqual({ op: "next" });
    expect(asPresenterRequest({ op: "goTo", id: "ifm-01" })).toEqual({ op: "goTo", id: "ifm-01" });
    expect(asPresenterRequest({ op: "timer", which: "slide", action: "reset" })).toEqual({ op: "timer", which: "slide", action: "reset" });
    expect(asPresenterRequest({ op: "display", displayId: 2 })).toEqual({ op: "display", displayId: 2 });
  });
  it("refuses extra keys, scripts, bad values", () => {
    for (const bad of [null, [], "next", { op: "next", code: "alert(1)" }, { op: "eval", code: "x" }, { op: "goTo", id: "" }, { op: "goTo", id: "a".repeat(201) },
      { op: "goTo", id: "a\nb" }, { op: "timer", which: "talk", action: "start" }, { op: "timer", which: "slide", action: "rewind" },
      { op: "display", displayId: 1.5 }, { op: "fullscreen", on: "yes" }]) expect(asPresenterRequest(bad)).toBeNull();
  });
});

describe("fixed page scripts", () => {
  it("a slide id is JSON encoded into the move script, never spliced as code", () => {
    const id = `x"); fetch("//evil"); ("`;
    const script = moveScript({ op: "goTo", id });
    expect(script).toContain(`r.goTo(${JSON.stringify(id)}, true)`);
    expect(script).not.toContain(`fetch("//evil")`.replace(/"/g, ""));
    expect(moveScript({ op: "next" })).toContain("r.next()");
    expect(PRESENTER_PROBE_SCRIPT).toContain("Array.isArray(r.ids)");
  });
  it("expected document: same origin and the deck's path or its directory", () => {
    const paths = deckPaths("https://deck.example/talk/index.html#ifm-01");
    expect([...paths].sort()).toEqual(["/talk/", "/talk/index.html"]);
    expect(expectedDocument("https://deck.example/talk/index.html?x=1#y", "https://deck.example", paths)).toBe(true);
    expect(expectedDocument("https://deck.example/talk/", "https://deck.example", paths)).toBe(true);
    expect(expectedDocument("https://evil.example/talk/index.html", "https://deck.example", paths)).toBe(false);
    expect(expectedDocument("https://deck.example/other.html", "https://deck.example", paths)).toBe(false);
    expect(expectedDocument("not a url", "https://deck.example", paths)).toBe(false);
  });
});

// ---------- main's audience connection, against a fake page ----------

const DECK = "https://deck.example/talk/index.html";
interface FakePage { url: string; api: boolean; id: string; ids: string[]; moves: string[]; refuse?: boolean; hang?: boolean }
function fakeGuest(id: number, page: FakePage): AudienceGuest & { destroyed: boolean } {
  const guest = {
    id, destroyed: false,
    isDestroyed: () => guest.destroyed,
    getURL: () => page.url,
    mainFrame: {
      executeJavaScript: async (code: string) => {
        if (page.hang) return new Promise(() => {});
        if (code.startsWith("(() => { try { const r = window.progressReview; if (!r) return null; return ")) {
          page.moves.push(code);
          if (page.refuse) return false;
          const i = page.ids.indexOf(page.id);
          const m = /r\.goTo\(("(?:[^"\\]|\\.)*"), true\)/.exec(code);
          if (m) page.id = JSON.parse(m[1]!) as string;
          else if (code.includes("r.next()")) page.id = page.ids[Math.min(i + 1, page.ids.length - 1)]!;
          else if (code.includes("r.previous()")) page.id = page.ids[Math.max(i - 1, 0)]!;
          return true;
        }
        if (code.includes("REVIEW_SLIDES")) return null;
        return page.api ? { href: page.url, api: true, id: page.id, ids: page.ids } : { href: page.url, api: false };
      },
    },
    executeJavaScriptInIsolatedWorld: async () => ({ text: "{}" }),
  };
  return guest;
}
function setup(page: FakePage) {
  let guest: (AudienceGuest & { destroyed: boolean }) | null = fakeGuest(1, page);
  let now = 0;
  const changes: AudienceSnapshot[] = [];
  const bridge = new AudienceBridge({ guest: () => guest, origin: "https://deck.example", paths: deckPaths(DECK), onChange: s => changes.push(s),
    now: () => now, setTimer: () => null, clearTimer: () => {} });
  return { bridge, changes, page, setGuest: (g: typeof guest) => { guest = g; }, advance: (ms: number) => { now += ms; } };
}
const page = (over: Partial<FakePage> = {}): FakePage => ({ url: DECK, api: true, id: "opening", ids: ["opening", "ifm-01", "end"], moves: [], ...over });

describe("audience connection", () => {
  it("attaches when the page offers the API and a current id", async () => {
    const t = setup(page());
    await t.bridge.poll();
    expect(t.bridge.phase).toBe("attached");
    expect(t.bridge.currentId).toBe("opening");
    expect(t.bridge.ids).toEqual(["opening", "ifm-01", "end"]);
  });
  it("a page without the API stays connecting, then says lost after the bound (and keeps watching)", async () => {
    const t = setup(page({ api: false }));
    await t.bridge.poll();
    expect(t.bridge.phase).toBe("connecting");
    t.advance(ATTACH_TIMEOUT_MS + 1);
    await t.bridge.poll();
    expect(t.bridge.phase).toBe("lost");
    t.page.api = true;
    await t.bridge.poll();
    expect(t.bridge.phase).toBe("attached");
  });
  it("wrong origin or path: no commands", async () => {
    const t = setup(page());
    await t.bridge.poll();
    t.page.url = "https://evil.example/talk/index.html";
    await t.bridge.poll();
    expect(t.bridge.phase).toBe("wrongOrigin");
    expect(await t.bridge.move({ op: "next" })).toEqual({ ok: false, reason: "notAttached" });
    expect(t.page.moves).toEqual([]);
  });
  it("a current id the page does not list is not attached", async () => {
    const t = setup(page({ id: "ghost" }));
    await t.bridge.poll();
    expect(t.bridge.phase).toBe("connecting");
  });
  it("moves run at once when attached; unknown ids are refused here; the page's refusal is reported", async () => {
    const t = setup(page());
    await t.bridge.poll();
    expect(await t.bridge.move({ op: "next" })).toEqual({ ok: true });
    expect(t.page.id).toBe("ifm-01");
    expect(await t.bridge.move({ op: "goTo", id: "nope" })).toEqual({ ok: false, reason: "unknownId" });
    t.page.refuse = true;
    expect(await t.bridge.move({ op: "previous" })).toEqual({ ok: false, reason: "refused" });
  });
  it("a new document drops the old readout; moves made while not attached are not queued or replayed", async () => {
    const t = setup(page());
    await t.bridge.poll();
    t.bridge.documentChanged();
    expect(t.bridge.phase).toBe("connecting");
    expect(t.bridge.ids).toEqual([]);
    expect(await t.bridge.move({ op: "next" })).toEqual({ ok: false, reason: "notAttached" });
    expect(await t.bridge.move({ op: "next" })).toEqual({ ok: false, reason: "notAttached" });
    await t.bridge.poll();
    expect(t.bridge.phase).toBe("attached");
    expect(t.page.moves).toEqual([]); // nothing replayed on reattach
    expect(t.page.id).toBe("opening");
  });
  it("a replaced page (new webContents, same address) is a new document", async () => {
    const t = setup(page());
    await t.bridge.poll();
    const before = t.bridge.documentKey;
    const replacement = page({ id: "end" });
    t.setGuest(fakeGuest(2, replacement));
    await t.bridge.poll();
    expect(t.bridge.documentKey).toBeGreaterThan(before);
    expect(t.bridge.currentId).toBe("end");
    expect(t.changes.some(c => c.phase === "connecting" && c.documentKey > before)).toBe(true);
  });
  it("the page gone: lost", async () => {
    const t = setup(page());
    await t.bridge.poll();
    t.setGuest(null);
    await t.bridge.poll();
    expect(t.bridge.phase).toBe("lost");
  });
  it("a read started before a new document is dropped", async () => {
    const p = page();
    const t = setup(p);
    await t.bridge.poll();
    // A read in flight while the document changes: its answer must not mark the new document attached.
    let release!: () => void;
    const gate = new Promise<void>(r => { release = r; });
    const guest = fakeGuest(1, p);
    const original = guest.mainFrame.executeJavaScript;
    guest.mainFrame.executeJavaScript = async (code: string) => { await gate; return original(code); };
    t.setGuest(guest);
    const reading = t.bridge.poll();
    t.bridge.documentChanged();
    release();
    await reading;
    expect(t.bridge.phase).toBe("connecting");
  });
  it("hash changes stay the same document", async () => {
    const t = setup(page());
    await t.bridge.poll();
    const key = t.bridge.documentKey;
    t.page.url = `${DECK}#ifm-01`;
    t.page.id = "ifm-01";
    await t.bridge.poll();
    expect(t.bridge.documentKey).toBe(key);
    expect(t.bridge.currentId).toBe("ifm-01");
  });
  it("stop: closed, no more moves", async () => {
    const t = setup(page());
    await t.bridge.poll();
    t.bridge.stop();
    expect(t.bridge.phase).toBe("closed");
    expect(await t.bridge.move({ op: "next" })).toEqual({ ok: false, reason: "notAttached" });
  });
});

// Presenter-view README (2026-12-02): B on a main slide opens the appendix list; on an appendix, B / 「返回主讲」 goes back
// to the last main slide (kept across a reload); with none, Discussion.
describe("返回主讲 (the player's B key)", () => {
  const slides = [{ id: "opening", optional: false }, { id: "scp-09", optional: false }, { id: "discussion", optional: false }, { id: "appendix-a", optional: true }];
  it("the last main slide seen, else Discussion, else the last main slide", () => {
    expect(returnTarget(slides, "scp-09")).toBe("scp-09");
    expect(returnTarget(slides, null)).toBe("discussion");
    expect(returnTarget(slides, "appendix-a")).toBe("discussion"); // never an appendix
    expect(returnTarget(slides, "gone")).toBe("discussion"); // not in this revision any more
    expect(returnTarget(slides.filter(s => s.id !== "discussion"), null)).toBe("scp-09");
    expect(returnTarget([], null)).toBeNull();
  });
  it("the channel accepts returnToTalk with no arguments", () => {
    expect(asPresenterRequest({ op: "returnToTalk" })).toEqual({ op: "returnToTalk" });
    expect(asPresenterRequest({ op: "returnToTalk", id: "x" })).toBeNull();
  });
  it("the page's own return when it has one, else a jump; the id JSON encoded", () => {
    const script = moveScript({ op: "returnToTalk", id: `a"b` });
    expect(script).toContain(`typeof r.returnToTalk === "function"`);
    expect(script).toContain(`r.goTo(${JSON.stringify(`a"b`)}, true)`);
  });
  it("main moves back to the remembered slide; an unknown target is refused", async () => {
    const t = setup(page({ id: "opening", ids: ["opening", "ifm-01", "end"] }));
    await t.bridge.poll();
    expect(await t.bridge.move({ op: "returnToTalk", id: "ifm-01" })).toEqual({ ok: true });
    expect(t.page.id).toBe("ifm-01");
    expect(await t.bridge.move({ op: "returnToTalk", id: "nope" })).toEqual({ ok: false, reason: "unknownId" });
  });
});

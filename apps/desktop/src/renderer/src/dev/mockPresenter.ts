// Mock preview of the 演讲者视图 presenter window (renderer/presenter.html?presenterMock; installed by installMockBridge): a made-up five-slide talk run by a local
// stand-in for main. Query: lang=zh-CN|zh-Hant-TW|en, notes=unavailable|invalid|mixed, phase=lost|wrongOrigin|connecting,
// displayLost, single (one display), slide=<id>, running (talk timer started 9 min ago).
import { mergeDeck, type NoteRecord, type PageSlideMeta, type PresenterBridge, type PresenterDeck, type PresenterState } from "../../../shared/presenter";

const IDS = ["opening", "context", "method", "results", "appendix-data"];
const PAGE = new Map<string, PageSlideMeta>([
  ["opening", { title: "Annual review", section: "Opening", seconds: 120, optional: false, page: "1" }],
  ["context", { title: "Where the project stood a year ago", section: "Context", seconds: 300, optional: false, page: "2" }],
  ["method", { title: "What we changed in the method", section: "Method", seconds: 420, optional: false, page: "3a" }],
  ["results", { title: "Results and next steps", section: "Results", seconds: 360, optional: false, page: "3b" }],
  ["appendix-data", { title: "Appendix: full data table", section: "Appendix", seconds: null, optional: true, page: "A1" }],
]);
const note = (title: string, script: string, extra: Partial<NoteRecord> = {}): NoteRecord => ({ title, section: "", optional: null, seconds: null, script, parts: null,
  explanation: "", source: "", timing: null, ...extra });
const NOTES = new Map<string, NoteRecord>([
  ["opening", note("Annual review", "Good morning. Thank you for coming. In the next hour I will go through what changed this year and why.", { timing: { start: 0, stop: 120, cue: "Wait for the room to settle." } })],
  ["context", note("Where the project stood a year ago", "", {
    parts: [{ text: "A year ago the pipeline took three days per batch and failed on one run in five.", optional: false },
      { text: "If there is time: the story of the March outage and what it taught us about retries.", optional: true },
      { text: "That is the starting point for everything that follows.", optional: false }],
    explanation: "Numbers are from the internal run log, January to March.", source: "Run log export, 2025-Q1.", timing: { start: 120, stop: 420, cue: "" } })],
  ["method", note("What we changed in the method", "We replaced the batch scheduler, added checkpoints, and moved validation before the expensive step.",
    { explanation: "Checkpoints cost about 4% in run time.", timing: { start: 420, stop: 840, cue: "Demo: show the checkpoint view." } })],
  ["results", note("Results and next steps", "Batch time is now under a day; failures are one in forty. Next year: the same for the streaming path.", { timing: { start: 840, stop: 1200, cue: "" } })],
  ["appendix-data", note("Appendix: full data table", "Only if asked: walk through the table row by row.")],
]);

export function mockPresenterBridge(q: URLSearchParams): PresenterBridge {
  const notesMode = q.get("notes");
  const notes = notesMode === "unavailable" || notesMode === "invalid" ? null : NOTES;
  const page = notesMode === "mixed" ? new Map([...PAGE, ["context", { ...PAGE.get("context")!, title: "Where we stood (revised)" }]]) : PAGE;
  const deck: PresenterDeck = { revision: 1, notes: notesMode === "unavailable" ? "unavailable" : notesMode === "invalid" ? "invalid" : "ok", ...mergeDeck(IDS, page, notes) };
  const running = q.has("running");
  let current = q.get("slide") && IDS.includes(q.get("slide")!) ? q.get("slide")! : "context";
  let lastMain = q.get("returnTo") ?? "results";
  const displays = q.has("single") ? [{ id: 1, label: "Built-in Retina Display · 1512×982", primary: true, width: 1512, height: 982 }]
    : [{ id: 1, label: "Built-in Retina Display · 1512×982", primary: true, width: 1512, height: 982 }, { id: 2, label: "Projector · 1920×1080", primary: false, width: 1920, height: 1080 }];
  const state = (): PresenterState => ({
    phase: (q.get("phase") as PresenterState["phase"]) ?? "attached", origin: "https://report.example", currentId: current,
    session: { running, started: running, elapsedMs: running ? 9 * 60_000 + 12_000 : 0 },
    slide: { running, started: running, elapsedMs: running ? 205_000 : 0 },
    displays, audienceDisplayId: q.has("displayLost") || q.has("single") ? null : 2, fullscreen: !q.has("displayLost") && !q.has("single"),
    displayLost: q.has("displayLost"), refused: false, returnId: lastMain,
  });
  const listeners: ((s: PresenterState) => void)[] = [];
  const isMain = (id: string) => !deck.slides.find((s) => s.id === id)?.optional;
  return {
    deck: async () => deck,
    state: async () => state(),
    onDeck: () => {},
    onState: (l) => { listeners.push(l); },
    locale: async () => q.get("lang") ?? "zh-CN",
    command: async (c) => {
      const i = IDS.indexOf(current);
      if (c.op === "next" && i < IDS.length - 1) current = IDS[i + 1]!;
      if (c.op === "previous" && i > 0) current = IDS[i - 1]!;
      if (c.op === "goTo") current = c.id;
      if (c.op === "returnToTalk") current = lastMain;
      if (isMain(current)) lastMain = current;
      for (const l of listeners) l(state());
      return { ok: true };
    },
  };
}

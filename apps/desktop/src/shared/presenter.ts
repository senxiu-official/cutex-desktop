// 演讲者视图 (docs/design/presenter-view.md): the presenter window's wire and the pure parts both sides share —
// speaker-notes parsing, the deck merge, the planned route and the monotonic timers. Nothing here touches a page.

export const PRESENTER_CHANNEL = "presenter:invoke";
export const PRESENTER_DECK = "presenter:deck";
export const PRESENTER_STATE = "presenter:state";

/** Speaker notes are fetched by main with this ceiling (bytes of JSON). */
export const PRESENTER_NOTES_MAX_BYTES = 4 * 1024 * 1024;
/** A deck larger than this is not a talk this view can show. */
export const PRESENTER_MAX_SLIDES = 2000;
const MAX_ID = 200;
const MAX_TEXT = 40_000;
const MAX_SHORT = 500;

export interface PresenterPart { text: string; optional: boolean }
/** One slide as the presenter sees it: the page's id and order, the notes' words and the plan. */
export interface PresenterSlide {
  id: string;
  /** One-based, in the page's complete ordered list (appendices included). */
  index: number;
  /** What the presenter reads as its number: the page's own `page` label (7, 13a, A1) when it has one, else the index. */
  label: string;
  title: string;
  section: string;
  /** An appendix (optional slide). */
  optional: boolean;
  /** Planned duration; null = unknown. */
  seconds: number | null;
  /** Cumulative planned position on the main route (seconds); null = unknown / appendix. */
  plannedStart: number | null;
  plannedStop: number | null;
  script: string;
  /** Ordered passages when the notes split the script; null = show `script`. */
  parts: PresenterPart[] | null;
  explanation: string;
  source: string;
  cue: string;
  /** The notes have a record for this id. */
  hasNotes: boolean;
}

export type NotesStatus = "loading" | "ok" | "unavailable" | "invalid";
export interface PresenterDeck {
  revision: number;
  slides: PresenterSlide[];
  notes: NotesStatus;
  /** Notes and page disagree (title / section / optional): probably two revisions. */
  mixedRevision: boolean;
  /** Planned seconds of the whole main route; null = unknown. */
  mainSeconds: number | null;
}

export interface PresenterTimer { running: boolean; started: boolean; elapsedMs: number }
export type PresenterPhase = "connecting" | "attached" | "lost" | "wrongOrigin" | "closed";
export interface PresenterDisplay { id: number; label: string; primary: boolean; width: number; height: number }
export interface PresenterState {
  phase: PresenterPhase;
  /** The audience document's origin (shown so the presenter can tell which page is attached). */
  origin: string;
  currentId: string | null;
  session: PresenterTimer;
  slide: PresenterTimer;
  displays: PresenterDisplay[];
  audienceDisplayId: number | null;
  fullscreen: boolean;
  /** The audience display went away: projection is suspended until the presenter confirms (step 2). */
  displayLost: boolean;
  /** The last move the page refused (boundary, a dialog open), cleared by the next accepted one. */
  refused: boolean;
  /** Where 「返回主讲」 goes (README B key): the last main slide shown in this presentation, else Discussion, else the
   *  last main slide; null while the deck is unknown. */
  returnId: string | null;
}

export type PresenterTimerAction = "start" | "pause" | "resume" | "reset";
export type PresenterRequest =
  | { op: "deck" } | { op: "state" }
  | { op: "next" } | { op: "previous" } | { op: "goTo"; id: string }
  | { op: "timer"; which: "session" | "slide"; action: PresenterTimerAction }
  | { op: "reloadNotes" } | { op: "reattach" } | { op: "returnToTalk" }
  | { op: "display"; displayId: number } | { op: "confirmDisplay" } | { op: "fullscreen"; on: boolean }
  | { op: "end" };
export type PresenterMoveResult = { ok: true } | { ok: false; reason: "notAttached" | "refused" | "unknownId" };

export interface PresenterBridge {
  deck(): Promise<PresenterDeck>;
  state(): Promise<PresenterState>;
  onDeck(listener: (deck: PresenterDeck) => void): void;
  onState(listener: (state: PresenterState) => void): void;
  command(request: Exclude<PresenterRequest, { op: "deck" | "state" }>): Promise<PresenterMoveResult | void>;
  locale(): Promise<string>;
}

/** Main's check of a renderer request: only these shapes, bounded values. */
export function asPresenterRequest(raw: unknown): PresenterRequest | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const keys = Object.keys(r);
  const only = (...allowed: string[]) => keys.every(k => k === "op" || allowed.includes(k));
  switch (r.op) {
    case "deck": case "state": case "next": case "previous": case "reloadNotes": case "reattach": case "returnToTalk": case "confirmDisplay": case "end":
      return only() ? { op: r.op } : null;
    case "goTo":
      return only("id") && validId(r.id) ? { op: "goTo", id: r.id } : null;
    case "timer":
      return only("which", "action") && (r.which === "session" || r.which === "slide") && ["start", "pause", "resume", "reset"].includes(r.action as string)
        ? { op: "timer", which: r.which, action: r.action as PresenterTimerAction } : null;
    case "display":
      return only("displayId") && Number.isSafeInteger(r.displayId) ? { op: "display", displayId: r.displayId as number } : null;
    case "fullscreen":
      return only("on") && typeof r.on === "boolean" ? { op: "fullscreen", on: r.on } : null;
    default:
      return null;
  }
}

export const validId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= MAX_ID && !/[\u0000-\u001f]/.test(v);
const text = (v: unknown, max = MAX_TEXT): string => (typeof v === "string" ? v.slice(0, max) : "");
const seconds = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 24 * 3600 ? v : null);

export interface NoteRecord {
  title: string; section: string; optional: boolean | null; seconds: number | null;
  script: string; parts: PresenterPart[] | null; explanation: string; source: string;
  timing: { start: number; stop: number; cue: string } | null;
}

/** Speaker-notes JSON (an object keyed by slide id) → records; null when it is not that shape. */
export function parseSpeakerNotes(raw: unknown): Map<string, NoteRecord> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = new Map<string, NoteRecord>();
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (out.size >= PRESENTER_MAX_SLIDES) break;
    if (!validId(id) || !value || typeof value !== "object" || Array.isArray(value)) continue;
    const r = value as Record<string, unknown>;
    const parts = Array.isArray(r.scriptParts)
      ? r.scriptParts.flatMap((p): PresenterPart[] => (p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string"
        ? [{ text: text((p as { text: string }).text), optional: (p as { optional?: unknown }).optional === true }] : [])).slice(0, 200)
      : null;
    const t = r.timing && typeof r.timing === "object" && !Array.isArray(r.timing) ? (r.timing as Record<string, unknown>) : null;
    const start = t ? seconds(t.start) : null, stop = t ? seconds(t.stop) : null;
    out.set(id, {
      title: text(r.title, MAX_SHORT), section: text(r.section, MAX_SHORT),
      optional: typeof r.optional === "boolean" ? r.optional : null, seconds: seconds(r.seconds),
      script: text(r.script), parts: parts && parts.length ? parts : null,
      explanation: text(r.explanation), source: text(r.source, 4000),
      timing: start !== null && stop !== null && stop >= start ? { start, stop, cue: text(t!.cue, 4000) } : null,
    });
  }
  return out;
}

/** The page's own slide list (`window.REVIEW_SLIDES`, read by main): id → metadata. */
export interface PageSlideMeta { title: string; section: string; seconds: number | null; optional: boolean; page: string | null }
/** A slide's `page` label: a short string or number (7, "13a", "A1"); anything else is none. */
function pageLabel(value: unknown): string | null {
  const raw = typeof value === "number" && Number.isFinite(value) ? String(value) : typeof value === "string" ? value.trim() : "";
  return raw && raw.length <= 12 && !/[\u0000-\u001f\u007f]/.test(raw) ? raw : null;
}
export function parsePageSlides(raw: unknown): Map<string, PageSlideMeta> {
  const out = new Map<string, PageSlideMeta>();
  if (!Array.isArray(raw)) return out;
  for (const r of raw.slice(0, PRESENTER_MAX_SLIDES)) {
    if (!r || typeof r !== "object" || !validId((r as { id?: unknown }).id)) continue;
    const x = r as Record<string, unknown>;
    out.set(x.id as string, { title: text(x.title, MAX_SHORT), section: text(x.section, MAX_SHORT), seconds: seconds(x.seconds), optional: x.optional === true, page: pageLabel(x.page) });
  }
  return out;
}

/**
 * The deck: the page's ids in its order, each with the page's metadata and its notes. The page's order and ids are the
 * truth (README: titles, order and counts can change). The plan: notes `timing` where present; otherwise cumulative
 * from `seconds` only when every main slide has one. Appendices stay outside the main route.
 */
export function mergeDeck(ids: readonly string[], page: Map<string, PageSlideMeta>, notes: Map<string, NoteRecord> | null): Omit<PresenterDeck, "revision" | "notes"> {
  let mixed = false;
  const slides: PresenterSlide[] = ids.slice(0, PRESENTER_MAX_SLIDES).map((id, i) => {
    const p = page.get(id), n = notes?.get(id);
    if (p && n && ((n.title && p.title && n.title !== p.title) || (n.optional !== null && n.optional !== p.optional))) mixed = true;
    const optional = p ? p.optional : n?.optional ?? false;
    const planned = n?.seconds ?? p?.seconds ?? null;
    return {
      id, index: i + 1, label: p?.page ?? String(i + 1),
      title: p?.title || n?.title || id, section: p?.section || n?.section || "",
      optional, seconds: planned,
      plannedStart: !optional && n?.timing ? n.timing.start : null,
      plannedStop: !optional && n?.timing ? n.timing.stop : null,
      script: n?.script ?? "", parts: n?.parts ?? null, explanation: n?.explanation ?? "", source: n?.source ?? "",
      cue: n?.timing?.cue ?? "", hasNotes: !!n,
    };
  });
  const main = slides.filter(s => !s.optional);
  // Without a cumulative record anywhere on the route, derive it only for a complete main route.
  if (main.length && main.every(s => s.plannedStart === null) && main.every(s => s.seconds !== null)) {
    let at = 0;
    for (const s of main) { s.plannedStart = at; at += s.seconds!; s.plannedStop = at; }
  }
  const mainSeconds = main.length && main.every(s => s.plannedStop !== null) ? Math.max(...main.map(s => s.plannedStop!)) : null;
  return { slides, mixedRevision: mixed, mainSeconds };
}

/**
 * 「返回主讲」's target (the player's B key, Presenter-view README): the last main slide seen, if it is still a main
 * slide of this deck; else the main slide "discussion"; else the last main slide.
 */
export function returnTarget(slides: readonly Pick<PresenterSlide, "id" | "optional">[], lastMainId: string | null): string | null {
  const main = slides.filter(s => !s.optional);
  if (lastMainId && main.some(s => s.id === lastMainId)) return lastMainId;
  return main.find(s => s.id === "discussion")?.id ?? main.at(-1)?.id ?? null;
}

// ---------- monotonic timers ----------

/** A stopwatch on a monotonic clock: `accumulated` before `since` (null = not running). */
export interface Stopwatch { started: boolean; accumulated: number; since: number | null }
export const stopwatch = (): Stopwatch => ({ started: false, accumulated: 0, since: null });
export function elapsed(w: Stopwatch, now: number): number {
  return w.accumulated + (w.since !== null ? Math.max(0, now - w.since) : 0);
}
export function applyTimer(w: Stopwatch, action: PresenterTimerAction, now: number): Stopwatch {
  switch (action) {
    case "start": return w.since !== null ? w : { started: true, accumulated: w.started ? w.accumulated : 0, since: now };
    case "pause": return w.since === null ? w : { started: true, accumulated: elapsed(w, now), since: null };
    case "resume": return w.since !== null || !w.started ? w : { ...w, since: now };
    case "reset": return stopwatch();
  }
}
/** A new slide: its timer starts from zero, running if the session runs. */
export function slideChanged(sessionRunning: boolean, now: number): Stopwatch {
  return sessionRunning ? { started: true, accumulated: 0, since: now } : stopwatch();
}
export function timerView(w: Stopwatch, now: number): PresenterTimer {
  return { running: w.since !== null, started: w.started, elapsedMs: Math.round(elapsed(w, now)) };
}

/** m:ss (h:mm:ss over an hour); negative values carry a sign. */
export function clock(totalSeconds: number): string {
  const sign = totalSeconds < 0 ? "-" : "";
  const s = Math.floor(Math.abs(totalSeconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${sign}${h}:${pad(m)}:${pad(r)}` : `${sign}${m}:${pad(r)}`;
}

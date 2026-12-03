// 演讲者视图: main's connection to the audience page (docs/design/presenter-view.md). Only fixed scripts, only in the
// audience webContents' main frame: reads and moves in the page world (where `progressReview` lives, arguments JSON
// encoded), the notes fetch in an isolated world (the page cannot replace its `fetch`). Every answer is the page's word
// and is checked here: the document must still be the expected origin and path, ids are validated, sizes are bounded.
// A new document or a replaced webContents drops the old readout and outstanding reads; moves are never queued.
import { PRESENTER_MAX_SLIDES, PRESENTER_NOTES_MAX_BYTES, validId, type PresenterMoveResult, type PresenterPhase } from "../../shared/presenter";

export interface AudienceGuest {
  readonly id: number;
  isDestroyed(): boolean;
  getURL(): string;
  readonly mainFrame: { executeJavaScript(code: string, userGesture?: boolean): Promise<unknown> };
  executeJavaScriptInIsolatedWorld(worldId: number, scripts: { code: string }[], userGesture?: boolean): Promise<unknown>;
}

/** Isolated world of the notes fetch (distinct from the browser module's worlds). */
export const PRESENTER_WORLD = 1012;
export const POLL_MS = 250;
/** How long a new document may take to offer the API before the presenter sees 「连接失败」. */
export const ATTACH_TIMEOUT_MS = 15_000;

const READ = `(() => { try {
  const r = window.progressReview, href = String(location.href);
  if (!r || typeof r.currentId !== "function" || typeof r.goTo !== "function" || typeof r.next !== "function" || typeof r.previous !== "function") return { href, api: false };
  const id = r.currentId(), ids = Array.isArray(r.ids) ? Array.prototype.slice.call(r.ids, 0, ${PRESENTER_MAX_SLIDES}).map(String) : null;
  return { href, api: true, id: typeof id === "string" ? id : null, ids };
} catch (e) { return { href: "", api: false }; } })()`;

const META = `(() => { try {
  const list = window.REVIEW_SLIDES;
  if (!Array.isArray(list)) return null;
  return Array.prototype.slice.call(list, 0, ${PRESENTER_MAX_SLIDES}).map(s => s && typeof s === "object" ? {
    id: String(s.id), title: typeof s.title === "string" ? s.title.slice(0, 500) : "", section: typeof s.section === "string" ? s.section.slice(0, 500) : "",
    seconds: typeof s.seconds === "number" ? s.seconds : null, optional: s.optional === true } : null);
} catch (e) { return null; } })()`;

const NOTES = `(async () => { try {
  const link = document.querySelector('link[rel~="presenter-notes"][href]');
  const url = new URL(link ? link.getAttribute("href") : "Speaker-notes.json", location.href);
  if (url.origin !== location.origin) return { error: "origin" };
  const res = await fetch(url.href, { cache: "no-cache", credentials: "same-origin", redirect: "error" });
  if (!res.ok) return { error: "http", status: res.status };
  const text = await res.text();
  return text.length > ${PRESENTER_NOTES_MAX_BYTES} ? { error: "size" } : { text };
} catch (e) { return { error: "network" }; } })()`;

/**
 * The browser module's entry check (owner tabs after a load): the page offers the whole `progressReview` API, or names its
 * own presenter page (`<link rel="presenter-page">`) or asks for the audience window only (`<meta name="cutex-presenter"
 * content="audience-only">`).
 */
export const PRESENTER_PROBE_SCRIPT = `(() => { try { const r = window.progressReview;
  if (document.querySelector('link[rel~="presenter-page" i][href]') || document.querySelector('meta[name="cutex-presenter" i][content="audience-only" i]')) return true;
  return !!r && typeof r.goTo === "function" && typeof r.next === "function" && typeof r.previous === "function" && typeof r.currentId === "function" && Array.isArray(r.ids);
} catch (e) { return false; } })()`;
/** The page's own presenter hints (resolved link address; main checks it is the page's own origin). */
export const PRESENTER_LINKS_SCRIPT = `(() => { try {
  const link = document.querySelector('link[rel~="presenter-page" i][href]');
  const meta = document.querySelector('meta[name="cutex-presenter" i]');
  const page = link && typeof link.href === "string" && link.href.length <= 2000 ? link.href : null;
  const mode = meta && typeof meta.content === "string" ? meta.content.trim().toLowerCase() : "";
  return { page: page, audienceOnly: mode === "audience-only", inTab: mode === "page-in-tab" };
} catch (e) { return { page: null, audienceOnly: false, inTab: false }; } })()`;
/**
 * page: the deck's presenter page (own window by default; `inTab`: `<meta name="cutex-presenter" content="page-in-tab">`
 * keeps it in the deck's tab instead). audienceOnly: only the audience window.
 */
export interface PresenterLinks { page: string | null; audienceOnly: boolean; inTab: boolean }
/**
 * Main's reading of PRESENTER_LINKS_SCRIPT's answer for the page at `documentUrl`: a presenter page only on the page's own
 * http(s) origin, without credentials, and not the page itself; anything else is ignored (the built-in presenter window).
 */
export function presenterLinks(raw: unknown, documentUrl: string): PresenterLinks {
  const value = raw && typeof raw === "object" ? raw as { page?: unknown; audienceOnly?: unknown; inTab?: unknown } : {};
  let page: string | null = null;
  try {
    const doc = new URL(documentUrl), target = typeof value.page === "string" && value.page.length <= 2000 ? new URL(value.page) : null;
    if (target && (target.protocol === "http:" || target.protocol === "https:") && target.origin === doc.origin && !target.username && !target.password
      && target.pathname + target.search !== doc.pathname + doc.search) page = target.href;
  } catch { page = null; }
  return { page, audienceOnly: value.audienceOnly === true && !page, inTab: value.inTab === true && !!page };
}
/** The fragment to restore on a page opened anew (a service page's ticket hop drops it): `#…`, short, no controls. */
export function restorableHash(url: string): string | null {
  try { const hash = new URL(url).hash; return hash.length > 1 && hash.length <= 2000 && !/[\u0000-\u001f\u007f]/.test(hash) ? hash : null; } catch { return null; }
}
/** Sets the page's fragment (an in-page change, no reload); the fragment is JSON encoded. */
export function hashScript(hash: string): string {
  return `(() => { try { if (location.hash !== ${JSON.stringify(hash)}) location.hash = ${JSON.stringify(hash)}; return true; } catch (e) { return false; } })()`;
}
/** The slide on screen in the tab before the hand-over. */
export const PRESENTER_CURRENT_SCRIPT = `(() => { try { const r = window.progressReview, id = r && typeof r.currentId === "function" ? r.currentId() : null;
  return typeof id === "string" ? id.slice(0, 200) : null; } catch (e) { return null; } })()`;

export type AudienceMove = { op: "next" } | { op: "previous" } | { op: "goTo"; id: string } | { op: "returnToTalk"; id: string };
/** The audience page's move scripts: fixed code; the id is JSON encoded. */
export function moveScript(move: AudienceMove): string {
  // 返回主讲: the page's own return when its API offers one (it knows its remembered slide), else a jump to ours.
  const call = move.op === "goTo" ? `r.goTo(${JSON.stringify(move.id)}, true)`
    : move.op === "returnToTalk" ? `(typeof r.returnToTalk === "function" ? r.returnToTalk() !== false : r.goTo(${JSON.stringify(move.id)}, true))`
    : `r.${move.op}()`;
  return `(() => { try { const r = window.progressReview; if (!r) return null; return ${call} === true; } catch (e) { return null; } })()`;
}

export interface AudienceSnapshot { phase: PresenterPhase; currentId: string | null; ids: readonly string[]; documentKey: number }
export interface AudienceBridgeOptions {
  guest(): AudienceGuest | null;
  /** The audience document's expected origin and paths (the deck page and its directory). */
  origin: string;
  paths: ReadonlySet<string>;
  onChange(snapshot: AudienceSnapshot): void;
  now?(): number;
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(handle: unknown): void;
}

/** A document is the expected one: same origin, an expected path. */
export function expectedDocument(href: string, origin: string, paths: ReadonlySet<string>): boolean {
  try { const url = new URL(href); return url.origin === origin && paths.has(url.pathname); } catch { return false; }
}
/** The deck page's path and its directory (README: `index.html` or `./`). */
export function deckPaths(href: string): Set<string> {
  const url = new URL(href);
  return new Set([url.pathname, new URL("./", url).pathname]);
}

export class AudienceBridge {
  phase: PresenterPhase = "connecting";
  currentId: string | null = null;
  ids: readonly string[] = [];
  /** Bumps on every new document / webContents: reads started before it are dropped. */
  documentKey = 0;
  private guestId: number | null = null;
  private href = "";
  private waitingSince: number;
  private timer: unknown = null;
  private stopped = false;
  private polling = false;
  private readonly now: () => number;

  constructor(private readonly options: AudienceBridgeOptions) {
    this.now = options.now ?? (() => performance.now());
    this.waitingSince = this.now();
  }

  start(): void { void this.poll(); }
  stop(): void {
    this.stopped = true;
    if (this.timer !== null) (this.options.clearTimer ?? clearTimeout)(this.timer as ReturnType<typeof setTimeout>);
    this.timer = null;
    this.set("closed", null, []);
  }

  /** The page started a new document (main saw did-navigate) or the presenter asked to reattach. */
  documentChanged(): void {
    if (this.stopped) return;
    this.documentKey++;
    this.waitingSince = this.now();
    this.set("connecting", null, []);
  }

  private set(phase: PresenterPhase, currentId: string | null, ids: readonly string[]): void {
    const changed = phase !== this.phase || currentId !== this.currentId || ids.length !== this.ids.length || ids.some((id, i) => id !== this.ids[i]);
    this.phase = phase; this.currentId = currentId; this.ids = ids;
    if (changed) this.options.onChange({ phase, currentId, ids, documentKey: this.documentKey });
  }

  private schedule(): void {
    if (this.stopped) return;
    this.timer = (this.options.setTimer ?? setTimeout)(() => { this.timer = null; void this.poll(); }, POLL_MS);
  }

  /** One read of the page; keeps polling until stopped. */
  async poll(): Promise<void> {
    if (this.stopped || this.polling) return;
    this.polling = true;
    try { await this.read(); } finally { this.polling = false; this.schedule(); }
  }

  private async read(): Promise<void> {
    const guest = this.options.guest();
    if (!guest || guest.isDestroyed()) { this.guestId = null; this.set("lost", null, []); return; }
    // A replaced webContents is a new document even when its address is the same.
    if (guest.id !== this.guestId) { this.guestId = guest.id; this.documentChanged(); }
    const key = this.documentKey;
    if (!expectedDocument(guest.getURL(), this.options.origin, this.options.paths)) { this.set("wrongOrigin", null, []); return; }
    let raw: unknown;
    try { raw = await guest.mainFrame.executeJavaScript(READ, false); } catch { raw = null; }
    if (key !== this.documentKey || this.stopped) return;
    const r = raw && typeof raw === "object" ? (raw as { href?: unknown; api?: unknown; id?: unknown; ids?: unknown }) : null;
    const href = typeof r?.href === "string" ? r.href : "";
    // The document reports its own address: it must still be the expected one (a navigation main has not seen yet).
    if (href && !expectedDocument(href, this.options.origin, this.options.paths)) { this.set("wrongOrigin", null, []); return; }
    if (href && this.href && hrefDocument(href) !== hrefDocument(this.href) && this.phase === "attached") { this.href = href; this.documentChanged(); return; }
    if (href) this.href = href;
    const ids = Array.isArray(r?.ids) ? (r!.ids as unknown[]).filter(validId) : [];
    const id = validId(r?.id) && ids.includes(r!.id as string) ? (r!.id as string) : null;
    if (r?.api !== true || !id) {
      // Loading, or the API is missing: not usable yet; after the bound, say so (and keep watching).
      this.set(this.now() - this.waitingSince > ATTACH_TIMEOUT_MS ? "lost" : "connecting", null, []);
      return;
    }
    this.set("attached", id, ids);
  }

  /** The page's slide list metadata (`window.REVIEW_SLIDES`), read once per document. */
  async pageSlides(): Promise<unknown> {
    const guest = this.usable();
    if (!guest) return null;
    try { return await guest.mainFrame.executeJavaScript(META, false); } catch { return null; }
  }

  /** The speaker notes, fetched by the audience document's own origin in an isolated world. */
  async notes(): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
    const guest = this.usable();
    if (!guest) return { ok: false, error: "notAttached" };
    const key = this.documentKey;
    let raw: unknown;
    try { raw = await guest.executeJavaScriptInIsolatedWorld(PRESENTER_WORLD, [{ code: NOTES }], false); } catch { raw = null; }
    if (key !== this.documentKey) return { ok: false, error: "documentChanged" };
    const r = raw && typeof raw === "object" ? (raw as { text?: unknown; error?: unknown }) : null;
    if (typeof r?.text === "string" && r.text.length <= PRESENTER_NOTES_MAX_BYTES) return { ok: true, text: r.text };
    return { ok: false, error: typeof r?.error === "string" ? r.error.slice(0, 32) : "network" };
  }

  /** A move: only while attached, executed at once (never queued); the page answers whether it moved. */
  async move(move: AudienceMove): Promise<PresenterMoveResult> {
    const guest = this.usable();
    if (!guest || this.phase !== "attached") return { ok: false, reason: "notAttached" };
    if ((move.op === "goTo" || move.op === "returnToTalk") && !this.ids.includes(move.id)) return { ok: false, reason: "unknownId" };
    const key = this.documentKey;
    let raw: unknown;
    try { raw = await guest.mainFrame.executeJavaScript(moveScript(move), true); } catch { raw = null; }
    if (key !== this.documentKey) return { ok: false, reason: "notAttached" };
    void this.read();
    return raw === true ? { ok: true } : { ok: false, reason: raw === false ? "refused" : "notAttached" };
  }

  private usable(): AudienceGuest | null {
    const guest = this.options.guest();
    if (!guest || guest.isDestroyed() || guest.id !== this.guestId || this.stopped) return null;
    return expectedDocument(guest.getURL(), this.options.origin, this.options.paths) ? guest : null;
  }
}

/** The document part of an address (no fragment): a hash change is the same document. */
function hrefDocument(href: string): string {
  const at = href.indexOf("#");
  return at < 0 ? href : href.slice(0, at);
}

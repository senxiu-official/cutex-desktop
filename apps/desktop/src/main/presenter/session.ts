// 演讲者视图 (docs/design/presenter-view.md): one presentation at a time. The audience window is the owner tab's own page,
// handed over by the browser module (browser/install.ts startPresenter) to a visible window with no Cutex content; this
// file owns the presenter window, its narrow channel, the timers, the deck and the display placement.
import { APP_NAME } from "../../shared/brand";
import { app, BrowserWindow, ipcMain, screen, type Display, type IpcMainInvokeEvent, type WebContents } from "electron";
import { join } from "node:path";
import { devRendererUrl } from "../devRenderer";
import {
  applyTimer, asPresenterRequest, returnTarget, mergeDeck, parsePageSlides, parseSpeakerNotes, slideChanged, stopwatch, timerView,
  PRESENTER_CHANNEL, PRESENTER_DECK, PRESENTER_STATE,
  type NoteRecord, type NotesStatus, type PresenterDeck, type PresenterDisplay, type PresenterMoveResult, type PresenterRequest, type PresenterState, type Stopwatch,
} from "../../shared/presenter";
import { AudienceBridge, deckPaths, type AudienceGuest, type AudienceSnapshot } from "./audience";
import { PagePresentation, type PageAudience } from "./page";

/** The browser module's side of a presentation: the audience page's window and its lifecycle. */
export interface AudienceHandle {
  /** The audience page (it can be replaced: a hand-over, a crash). */
  guest(): (AudienceGuest & WebContents) | null;
  window(): BrowserWindow | null;
  /** A new document in the audience page (not an in-page / hash change). */
  onDocument(listener: () => void): () => void;
  /** The tab is gone or its page went back to the tab. */
  onGone(listener: () => void): () => void;
  /** Hand the page back to its tab (or close it). Idempotent. */
  end(): void;
}

export interface PresenterDeps {
  locale(): string;
  appIcon(): Electron.NativeImage | undefined;
}

const labelOf = (d: Display, i: number) => `${d.label || `Display ${i + 1}`} · ${d.size.width}×${d.size.height}`;

class PresenterSession {
  private bridge: AudienceBridge;
  private session: Stopwatch = stopwatch();
  private slide: Stopwatch = stopwatch();
  private notes: Map<string, NoteRecord> | null = null;
  private notesStatus: NotesStatus = "loading";
  private pageSlides = parsePageSlides(null);
  private deck: PresenterDeck = { revision: 0, slides: [], notes: "loading", mixedRevision: false, mainSeconds: null };
  private origin: string;
  private audienceDisplayId: number | null = null;
  private displayLost = false;
  private refused = false;
  private disposers: (() => void)[] = [];
  private metaKey = -1;
  readonly win: BrowserWindow;

  constructor(private readonly audience: AudienceHandle, href: string, private initialId: string | null, private readonly deps: PresenterDeps, private readonly onEnd: () => void) {
    this.origin = new URL(href).origin;
    this.bridge = new AudienceBridge({ guest: () => audience.guest(), origin: this.origin, paths: deckPaths(href), onChange: s => this.changed(s) });
    this.disposers.push(audience.onDocument(() => this.bridge.documentChanged()), audience.onGone(() => this.end()));
    this.win = this.createWindow();
    const displays = () => this.displaysChanged();
    screen.on("display-added", displays); screen.on("display-removed", displays); screen.on("display-metrics-changed", displays);
    this.disposers.push(() => { screen.removeListener("display-added", displays); screen.removeListener("display-removed", displays); screen.removeListener("display-metrics-changed", displays); });
    this.audienceDisplayId = this.defaultAudienceDisplay();
    this.placeAudience();
    this.bridge.start();
  }

  isSender(sender: WebContents): boolean { return !this.win.isDestroyed() && sender === this.win.webContents; }
  focus(): void { if (!this.win.isDestroyed()) { this.win.show(); this.win.focus(); } }

  private createWindow(): BrowserWindow {
    const presenterDisplay = this.presenterDisplay();
    const area = presenterDisplay.workArea;
    const width = Math.min(1280, area.width), height = Math.min(820, area.height);
    const win = new BrowserWindow({
      x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2), width, height,
      minWidth: 720, minHeight: 480, show: false, title: APP_NAME, icon: this.deps.appIcon(), backgroundColor: "#141416", autoHideMenuBar: true,
      webPreferences: { preload: join(__dirname, "../preload/presenter.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false },
    });
    win.setMenu(null);
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", event => event.preventDefault());
    win.once("ready-to-show", () => { if (!win.isDestroyed()) win.show(); });
    win.on("closed", () => this.end());
    // The presenter window never sits on the audience display.
    win.on("moved", () => this.keepPresenterOff());
    const devUrl = devRendererUrl(app.isPackaged);
    if (devUrl) void win.loadURL(`${devUrl.replace(/\/$/, "")}/presenter.html`);
    else void win.loadFile(join(__dirname, "../renderer/presenter.html"));
    return win;
  }

  // ---------- displays ----------

  private displays(): PresenterDisplay[] {
    const primary = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((d, i) => ({ id: d.id, label: labelOf(d, i), primary: d.id === primary, width: d.size.width, height: d.size.height }));
  }
  /** The display the presenter works on: the app's focused window's, else the primary. */
  private presenterDisplay(): Display {
    const focused = BrowserWindow.getFocusedWindow();
    return focused && !focused.isDestroyed() ? screen.getDisplayMatching(focused.getBounds()) : screen.getPrimaryDisplay();
  }
  private defaultAudienceDisplay(): number | null {
    const mine = this.win.isDestroyed() ? screen.getPrimaryDisplay().id : screen.getDisplayMatching(this.win.getBounds()).id;
    return screen.getAllDisplays().find(d => d.id !== mine)?.id ?? null;
  }
  private placeAudience(): void {
    const win = this.audience.window();
    if (!win || win.isDestroyed()) return;
    const target = screen.getAllDisplays().find(d => d.id === this.audienceDisplayId);
    if (!target) { if (!win.isVisible()) win.show(); return; }
    if (win.isFullScreen()) win.setFullScreen(false);
    win.setBounds(target.workArea);
    if (!win.isVisible()) win.show();
    win.setFullScreen(true);
    this.keepPresenterOff();
  }
  private keepPresenterOff(): void {
    if (this.win.isDestroyed() || this.audienceDisplayId === null) return;
    const on = screen.getDisplayMatching(this.win.getBounds());
    if (on.id !== this.audienceDisplayId) return;
    const other = screen.getAllDisplays().find(d => d.id !== this.audienceDisplayId) ?? screen.getPrimaryDisplay();
    const area = other.workArea, b = this.win.getBounds();
    this.win.setBounds({ x: area.x + 40, y: area.y + 40, width: Math.min(b.width, area.width - 80), height: Math.min(b.height, area.height - 80) });
  }
  private displaysChanged(): void {
    if (this.audienceDisplayId !== null && !screen.getAllDisplays().some(d => d.id === this.audienceDisplayId)) {
      // The audience display went away: suspend projection, tell the presenter, wait for a decision.
      this.displayLost = true;
      this.audienceDisplayId = null;
      const win = this.audience.window();
      if (win && !win.isDestroyed()) { if (win.isFullScreen()) win.setFullScreen(false); win.hide(); }
    }
    this.keepPresenterOff();
    this.pushState();
  }

  // ---------- page ----------

  private changed(s: AudienceSnapshot): void {
    const previous = this.deck.slides.map(x => x.id).join("\n");
    if (s.phase === "attached" && this.metaKey !== s.documentKey) {
      this.metaKey = s.documentKey;
      void this.loadPageMeta(s.documentKey);
      void this.loadNotes();
    }
    if (s.phase === "attached" && s.ids.join("\n") !== previous) this.rebuild();
    // Once: the audience page opened anew goes back to the slide the tab showed before the hand-over.
    const back = this.initialId;
    if (s.phase === "attached" && back) { this.initialId = null; if (s.currentId !== back && s.ids.includes(back)) void this.bridge.move({ op: "goTo", id: back }); }
    if (s.currentId && s.currentId !== this.lastId) { this.slide = slideChanged(this.session.since !== null, performance.now()); this.refused = false; }
    if (s.currentId) this.lastId = s.currentId;
    this.noteMain();
    this.pushState();
  }
  private lastId: string | null = null;
  /** The last main (non-appendix) slide on the audience screen in this presentation: 「返回主讲」's target. */
  private lastMainId: string | null = null;
  private noteMain(): void {
    const slide = this.lastId ? this.deck.slides.find(x => x.id === this.lastId) : undefined;
    if (slide && !slide.optional) this.lastMainId = slide.id;
  }

  private async loadPageMeta(key: number): Promise<void> {
    const raw = await this.bridge.pageSlides();
    if (key !== this.bridge.documentKey) return;
    this.pageSlides = parsePageSlides(raw);
    this.rebuild();
  }
  private async loadNotes(): Promise<void> {
    this.notesStatus = "loading"; this.rebuild();
    const key = this.bridge.documentKey;
    const answer = await this.bridge.notes();
    if (key !== this.bridge.documentKey) return;
    if (!answer.ok) { this.notes = null; this.notesStatus = "unavailable"; this.rebuild(); return; }
    let parsed: Map<string, NoteRecord> | null = null;
    try { parsed = parseSpeakerNotes(JSON.parse(answer.text)); } catch { parsed = null; }
    this.notes = parsed;
    this.notesStatus = parsed ? "ok" : "invalid";
    this.rebuild();
  }
  private rebuild(): void {
    const merged = mergeDeck(this.bridge.ids, this.pageSlides, this.notes);
    this.deck = { revision: this.deck.revision + 1, notes: this.notesStatus, ...merged };
    this.noteMain();
    if (!this.win.isDestroyed()) this.win.webContents.send(PRESENTER_DECK, this.deck);
    this.pushState(); // 「返回主讲」 follows the deck (which slides are appendices)
  }

  private state(): PresenterState {
    const now = performance.now(), win = this.audience.window();
    return { phase: this.bridge.phase, origin: this.origin, currentId: this.bridge.currentId,
      session: timerView(this.session, now), slide: timerView(this.slide, now),
      displays: this.displays(), audienceDisplayId: this.audienceDisplayId, fullscreen: !!win && !win.isDestroyed() && win.isFullScreen(),
      displayLost: this.displayLost, refused: this.refused, returnId: returnTarget(this.deck.slides, this.lastMainId) };
  }
  private pushState(): void { if (!this.win.isDestroyed()) this.win.webContents.send(PRESENTER_STATE, this.state()); }

  async handle(request: PresenterRequest): Promise<unknown> {
    const now = performance.now();
    switch (request.op) {
      case "deck": return this.deck;
      case "state": return this.state();
      case "next": case "previous": case "goTo": {
        const result: PresenterMoveResult = await this.bridge.move(request);
        this.refused = !result.ok && result.reason === "refused";
        this.pushState();
        return result;
      }
      case "timer": {
        if (request.which === "session") {
          this.session = applyTimer(this.session, request.action, now);
          // Starting the session starts the slide's clock with it; a reset clears both.
          if (request.action === "start" && !this.slide.started) this.slide = applyTimer(this.slide, "start", now);
          if (request.action === "reset") this.slide = stopwatch();
        } else this.slide = applyTimer(this.slide, request.action, now);
        this.pushState();
        return;
      }
      case "reloadNotes": { const ids = this.bridge.documentKey; this.metaKey = ids; void this.loadPageMeta(ids); await this.loadNotes(); return; }
      case "reattach": this.bridge.documentChanged(); return;
      case "returnToTalk": {
        const target = returnTarget(this.deck.slides, this.lastMainId);
        if (!target) return { ok: false, reason: "notAttached" } satisfies PresenterMoveResult;
        const result: PresenterMoveResult = await this.bridge.move({ op: "returnToTalk", id: target });
        this.refused = !result.ok && result.reason === "refused";
        this.pushState();
        return result;
      }
      case "display": {
        if (!screen.getAllDisplays().some(d => d.id === request.displayId)) return;
        this.audienceDisplayId = request.displayId; this.displayLost = false;
        this.placeAudience(); this.pushState(); return;
      }
      case "confirmDisplay": {
        // After a display was lost: show the audience window again where it can go (windowed on the presenter's
        // display when there is no other one); the presenter can pick a display after.
        this.displayLost = false;
        this.audienceDisplayId = this.defaultAudienceDisplay();
        this.placeAudience();
        this.pushState(); return;
      }
      case "fullscreen": {
        const win = this.audience.window();
        if (win && !win.isDestroyed() && !this.displayLost) { win.setFullScreen(request.on); }
        this.pushState(); return;
      }
      case "end": this.end(); return;
    }
  }

  private ended = false;
  end(): void {
    if (this.ended) return;
    this.ended = true;
    this.bridge.stop();
    for (const dispose of this.disposers.splice(0)) { try { dispose(); } catch { /* Best effort. */ } }
    this.audience.end();
    if (!this.win.isDestroyed()) this.win.destroy();
    this.onEnd();
  }
}

/** The one presentation (a second start focuses it): the built-in presenter window, or the deck's own presenter page. */
export class PresenterManager {
  private current: PresenterSession | null = null;
  private page: PagePresentation | null = null;
  constructor(private readonly deps: PresenterDeps) {
    ipcMain.handle(PRESENTER_CHANNEL, (event: IpcMainInvokeEvent, raw: unknown) => {
      const session = this.current;
      if (!session || !session.isSender(event.sender) || event.senderFrame !== event.sender.mainFrame) throw new Error("untrusted sender");
      if (raw === "locale") return this.deps.locale();
      const request = asPresenterRequest(raw);
      if (!request) throw new Error("invalid presenter request");
      return session.handle(request);
    });
  }
  get active(): boolean { return !!this.current || !!this.page; }
  /** Main's other channels refuse the presenter window. */
  isPresenterSender(sender: WebContents): boolean { return !!this.current?.isSender(sender); }
  /** The presenter window forward; with the deck's own presenter page, the audience window placed again. */
  focus(): void { this.current?.focus(); this.page?.reshow(); }
  start(audience: AudienceHandle, href: string, initialId: string | null = null): void {
    if (this.current || this.page) { audience.end(); this.current?.focus(); return; }
    this.current = new PresenterSession(audience, href, initialId, this.deps, () => { this.current = null; });
  }
  /** The deck's own presenter page (or the audience window only): Cutex places the audience window, nothing else. */
  startPage(audience: PageAudience): boolean {
    if (this.current || this.page) { audience.end(); return false; }
    const page: PagePresentation = new PagePresentation(audience, () => { if (this.page === page) this.page = null; });
    this.page = page;
    return true;
  }
  end(): void { this.current?.end(); this.page?.end(); }
}

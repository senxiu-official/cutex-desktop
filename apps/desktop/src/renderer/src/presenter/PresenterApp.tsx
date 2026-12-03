// 演讲者视图's presenter window (docs/design/presenter-view.md): on the presenter's own screen, never the audience's.
// Current and next slide, the script (optional passages marked), explanation and source; talk and slide timers; plan
// against actual; previous / next / go to; the connection. Every action is a fixed command to main (window.presenter).
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, CornerUpLeft, ListTree, Maximize, Minimize, MonitorUp, Pause, Play, RefreshCw, RotateCcw, Square, TriangleAlert } from "lucide-react";
import { clock, type PresenterBridge, type PresenterDeck, type PresenterSlide, type PresenterState, type PresenterTimer } from "../../../shared/presenter";
import type { PresenterText } from "./i18n";

type Command = Parameters<PresenterBridge["command"]>[0];

/** The timer as of now: main's elapsed at its push plus this window's own monotonic time since then. */
function useLive(timer: PresenterTimer | undefined, receivedAt: number): number {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!timer?.running) return;
    const id = setInterval(() => setNow(performance.now()), 250);
    return () => clearInterval(id);
  }, [timer?.running]);
  if (!timer) return 0;
  return timer.elapsedMs + (timer.running ? Math.max(0, now - receivedAt) : 0);
}

const BTN = "inline-flex h-8 items-center gap-1.5 rounded-ctl border border-border bg-surface-2 px-2.5 text-meta text-foreground hover:bg-hover disabled:opacity-40 disabled:hover:bg-surface-2";

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-caption font-semibold tracking-wide text-subtle uppercase">{label}</h3>
      {children}
    </section>
  );
}

function Script({ slide, t }: { slide: PresenterSlide; t: PresenterText }) {
  if (slide.parts) {
    return (
      <div className="flex flex-col gap-3" data-presenter-script="parts">
        {slide.parts.map((p, i) => p.optional ? (
          <div key={i} data-presenter-optional="" className="rounded-ctl border border-dashed border-border bg-surface-2/40 px-3 py-2 text-muted">
            <span className="mr-2 rounded-chip bg-surface-2 px-1.5 py-0.5 align-middle text-caption text-subtle">{t.optionalPart}</span>
            <span className="whitespace-pre-wrap">{p.text}</span>
          </div>
        ) : <p key={i} className="whitespace-pre-wrap">{p.text}</p>)}
      </div>
    );
  }
  return slide.script ? <p className="whitespace-pre-wrap" data-presenter-script="text">{slide.script}</p> : <p className="text-subtle">{t.none}</p>;
}

function TimerBlock({ label, timer, ms, which, command, t, extra }: { label: string; timer: PresenterTimer | undefined; ms: number; which: "session" | "slide"; command: (c: Command) => void; t: PresenterText; extra?: ReactNode }) {
  const running = !!timer?.running, started = !!timer?.started;
  return (
    <div className="flex items-center gap-2" data-presenter-timer={which}>
      <div className="flex flex-col leading-tight">
        <span className="text-caption text-subtle">{label}</span>
        <span className={`font-mono text-2xl tabular-nums ${running ? "text-foreground" : "text-muted"}`}>{clock(ms / 1000)}</span>
      </div>
      <div className="flex gap-1">
        {running
          ? <button type="button" className={BTN} title={t.pause} aria-label={t.pause} onClick={() => command({ op: "timer", which, action: "pause" })}><Pause size={14} /></button>
          : <button type="button" className={BTN} title={started ? t.resume : t.start} aria-label={started ? t.resume : t.start} onClick={() => command({ op: "timer", which, action: started ? "resume" : "start" })}><Play size={14} />{which === "session" && !started ? t.start : null}</button>}
        <button type="button" className={BTN} title={t.reset} aria-label={t.reset} disabled={!started} onClick={() => command({ op: "timer", which, action: "reset" })}><RotateCcw size={14} /></button>
      </div>
      {extra}
    </div>
  );
}

export function PresenterApp({ bridge, t }: { bridge: PresenterBridge; t: PresenterText }) {
  const [deck, setDeck] = useState<PresenterDeck | null>(null);
  const [state, setState] = useState<PresenterState | null>(null);
  const [receivedAt, setReceivedAt] = useState(() => performance.now());
  const [jump, setJump] = useState("");
  // 备用页 (the player's B key): the appendix list on this screen only; the audience sees nothing until one is chosen.
  const [appendixOpen, setAppendixOpen] = useState(false);
  const appendixList = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    bridge.onDeck(setDeck);
    bridge.onState((s) => { setState(s); setReceivedAt(performance.now()); });
    void bridge.deck().then(setDeck).catch(() => {});
    void bridge.state().then((s) => { setState(s); setReceivedAt(performance.now()); }).catch(() => {});
  }, [bridge]);
  const command = (c: Command) => void bridge.command(c).catch(() => {});
  const attached = state?.phase === "attached";
  const index = useMemo(() => deck?.slides.findIndex((s) => s.id === state?.currentId) ?? -1, [deck, state?.currentId]);
  const current = index >= 0 ? deck!.slides[index] : null;
  const next = index >= 0 ? deck!.slides[index + 1] ?? null : null;
  const appendices = useMemo(() => deck?.slides.filter((s) => s.optional) ?? [], [deck]);
  const returnSlide = state?.returnId ? deck?.slides.find((s) => s.id === state.returnId) ?? null : null;
  const onAppendix = !!current?.optional;
  const sessionMs = useLive(state?.session, receivedAt);
  const slideMs = useLive(state?.slide, receivedAt);

  // Keys: the presenter's clicker sends PageUp / PageDown; arrows and Space as in any slide player.
  const latest = useRef({ attached, command, onAppendix, hasAppendices: appendices.length > 0 });
  latest.current = { attached, command, onAppendix, hasAppendices: appendices.length > 0 };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA")) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") { setAppendixOpen(false); return; }
      // B (README): on a main slide, the appendix list; on an appendix, back to the talk.
      if ((e.key === "b" || e.key === "B") && !e.repeat && !e.isComposing) {
        e.preventDefault();
        if (latest.current.onAppendix) { if (latest.current.attached) latest.current.command({ op: "returnToTalk" }); setAppendixOpen(false); }
        else if (latest.current.hasAppendices) setAppendixOpen((open) => !open);
        return;
      }
      const forward = ["ArrowRight", "ArrowDown", "PageDown", " "].includes(e.key);
      const back = ["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key);
      if (!forward && !back) return;
      e.preventDefault();
      if (latest.current.attached) latest.current.command({ op: forward ? "next" : "previous" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => { if (appendixOpen) appendixList.current?.querySelector("button")?.focus(); }, [appendixOpen]);
  // A jump to an appendix closes the list.
  useEffect(() => { if (onAppendix) setAppendixOpen(false); }, [onAppendix, state?.currentId]);

  // Plan against actual: the talk's time now against where the plan has this slide begin.
  const plannedStart = current?.plannedStart ?? null;
  const delta = plannedStart !== null && state?.session.started ? sessionMs / 1000 - plannedStart : null;
  const slideOver = current?.seconds != null && slideMs / 1000 > current.seconds;
  const mainSeconds = deck?.mainSeconds ?? null;
  const total = deck?.slides.length ?? 0;

  const phaseTone = attached ? "bg-ok" : state?.phase === "connecting" ? "bg-warn animate-pulse" : "bg-danger";
  return (
    <div className="flex h-screen min-h-0 flex-col bg-background text-foreground" data-presenter-phase={state?.phase ?? "connecting"}>
      {/* Top: connection, timers, plan, audience display, end. */}
      <header className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-b border-border px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2" data-presenter-connection="">
          <span className={`size-2.5 shrink-0 rounded-full ${phaseTone}`} aria-hidden="true" />
          <span className="text-meta">{state ? t.phase[state.phase] : t.phase.connecting}</span>
          {state?.origin && <span className="max-w-56 truncate text-caption text-subtle" title={state.origin}>{state.origin}</span>}
          {state && (state.phase === "lost" || state.phase === "wrongOrigin") && <button type="button" className={BTN} onClick={() => command({ op: "reattach" })}><RefreshCw size={13} />{t.reattach}</button>}
        </div>
        <TimerBlock label={t.session} timer={state?.session} ms={sessionMs} which="session" command={command} t={t} />
        <TimerBlock label={t.slide} timer={state?.slide} ms={slideMs} which="slide" command={command} t={t}
          extra={current?.seconds != null ? <span className={`text-caption ${slideOver ? "text-warn" : "text-subtle"}`}>{slideOver ? t.overrun : t.slidePlan(clock(current.seconds))}</span> : null} />
        <div className="flex flex-col leading-tight" data-presenter-plan="">
          <span className="text-caption text-subtle">{mainSeconds !== null ? t.progressOf(clock(Math.round(mainSeconds))) : t.progress}</span>
          {plannedStart !== null
            ? <span className="text-meta tabular-nums">
                <span className="text-subtle">{t.plan} </span><span className="font-mono">{clock(plannedStart)}</span>
                <span className="text-subtle"> · {t.actual} </span><span className="font-mono">{clock(sessionMs / 1000)}</span>
                {delta !== null && <span data-presenter-delta="" className={`ml-2 font-medium ${Math.abs(delta) < 30 ? "text-ok" : delta > 0 ? "text-warn" : "text-accent"}`}>{Math.abs(delta) < 30 ? t.onTime : delta > 0 ? t.behind(clock(delta)) : t.ahead(clock(-delta))}</span>}</span>
            : <span className="text-meta text-subtle">{current?.optional ? t.appendix : t.planUnknown}</span>}
          {mainSeconds !== null && plannedStart !== null && (
            <div className="relative mt-1 h-1.5 w-40 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
              <div className="absolute inset-y-0 left-0 bg-subtle/60" style={{ width: `${Math.min(100, (plannedStart / mainSeconds) * 100)}%` }} />
              <div className="absolute inset-y-0 w-0.5 bg-accent" style={{ left: `${Math.min(100, (sessionMs / 1000 / mainSeconds) * 100)}%` }} />
            </div>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <MonitorUp size={14} className="text-subtle" aria-hidden="true" />
          <select aria-label={t.audience} title={t.audience} className="h-8 max-w-64 rounded-ctl border border-border bg-surface-2 px-2 text-meta" data-presenter-display=""
            value={state?.audienceDisplayId ?? ""} disabled={!state || state.displays.length < 2}
            onChange={(e) => { const id = Number(e.target.value); if (Number.isSafeInteger(id)) command({ op: "display", displayId: id }); }}>
            {(!state || state.audienceDisplayId === null) && <option value="">{state && state.displays.length < 2 ? t.audienceNone : t.audience}</option>}
            {state?.displays.map((d) => <option key={d.id} value={d.id}>{d.label}{d.primary ? ` (${t.primary})` : ""}</option>)}
          </select>
          <button type="button" className={BTN} disabled={!state || state.displayLost} onClick={() => command({ op: "fullscreen", on: !state?.fullscreen })}>
            {state?.fullscreen ? <Minimize size={14} /> : <Maximize size={14} />}{state?.fullscreen ? t.windowed : t.fullscreen}</button>
          <button type="button" className={`${BTN} text-danger`} onClick={() => command({ op: "end" })}><Square size={13} />{t.end}</button>
        </div>
      </header>

      {state?.displayLost && (
        <div role="alert" data-presenter-display-lost="" className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border bg-warn/10 px-4 py-2 text-meta">
          <TriangleAlert size={15} className="text-warn" /><span className="font-medium">{t.displayLost}</span><span className="text-subtle">{t.displayLostHint}</span>
          <button type="button" className={BTN} onClick={() => command({ op: "confirmDisplay" })}>{t.confirmDisplay}</button>
        </div>
      )}
      {deck && (deck.notes === "unavailable" || deck.notes === "invalid" || deck.mixedRevision) && (
        <div role="status" data-presenter-notes={deck.mixedRevision && deck.notes === "ok" ? "mixed" : deck.notes} className="flex shrink-0 items-center gap-3 border-b border-border bg-surface-2/60 px-4 py-1.5 text-meta">
          <TriangleAlert size={14} className="text-warn" />
          <span>{deck.notes === "unavailable" ? t.notes.unavailable : deck.notes === "invalid" ? t.notes.invalid : t.notes.mixed}</span>
          <button type="button" className={BTN} onClick={() => command({ op: "reloadNotes" })}><RefreshCw size={13} />{deck.notes === "ok" ? t.notes.reload : t.notes.retry}</button>
        </div>
      )}
      {state?.refused && <p role="status" className="shrink-0 border-b border-border px-4 py-1.5 text-meta text-subtle">{t.refused}</p>}

      <main className="flex min-h-0 flex-1">
        {/* Current slide: what to say. */}
        <article className="flex min-h-0 min-w-0 flex-[3] flex-col border-r border-border" data-presenter-current={current?.id ?? ""}>
          <div className="shrink-0 px-6 pt-4 pb-3">
            <div className="flex items-center gap-2 text-meta text-subtle">
              {current && <span>{t.slideOf(current.label, total)}</span>}
              {current?.section && <span>· {current.section}</span>}
              {current?.optional && <span className="rounded-chip bg-surface-2 px-1.5 text-caption">{t.appendix}</span>}
            </div>
            <h1 className="mt-1 text-3xl leading-tight font-semibold">{current?.title ?? (deck?.notes === "loading" || !state || state.phase === "connecting" ? t.phase.connecting : "—")}</h1>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 text-xl leading-relaxed">
            {current ? (
              <div className="flex flex-col gap-5">
                <Section label={t.script}>{deck?.notes === "loading" ? <p className="text-subtle">{t.notes.loading}</p> : current.hasNotes ? <Script slide={current} t={t} /> : <p className="text-subtle">{deck?.notes === "ok" ? t.notes.noRecord : t.none}</p>}</Section>
                {current.cue && <Section label={t.cue}><p className="text-base whitespace-pre-wrap text-muted">{current.cue}</p></Section>}
                <Section label={t.explanation}><p className={`text-base whitespace-pre-wrap ${current.explanation ? "text-muted" : "text-subtle"}`}>{current.explanation || t.none}</p></Section>
                <Section label={t.source}><p className={`text-sm break-words whitespace-pre-wrap ${current.source ? "text-muted" : "text-subtle"}`}>{current.source || t.none}</p></Section>
              </div>
            ) : null}
          </div>
        </article>

        {/* Next slide, navigation, jump. */}
        <aside className="flex min-h-0 w-[min(30rem,36%)] shrink-0 flex-col">
          <div className="flex shrink-0 gap-2 border-b border-border p-3">
            <button type="button" className={`${BTN} h-14 flex-1 justify-center text-base`} disabled={!attached || index <= 0} onClick={() => command({ op: "previous" })} data-presenter-previous=""><ChevronLeft size={20} />{t.previous}</button>
            <button type="button" className={`${BTN} h-14 flex-[2] justify-center border-accent/60 text-base`} disabled={!attached || !next} onClick={() => command({ op: "next" })} data-presenter-next=""><ChevronRight size={20} />{t.next}</button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4" data-presenter-upcoming={next?.id ?? ""}>
            <h3 className="text-caption font-semibold tracking-wide text-subtle uppercase">{t.nextSlide}</h3>
            {next ? (
              <div className="mt-2 rounded-ctl border border-border bg-surface-2/50 p-3">
                <div className="text-caption text-subtle">{t.slideOf(next.label, total)}{next.section ? ` · ${next.section}` : ""}{next.optional ? ` · ${t.appendix}` : ""}</div>
                <div className="mt-1 text-lg leading-snug font-medium">{next.title}</div>
                {(next.parts?.[0]?.text ?? next.script) && <p className="mt-2 line-clamp-4 text-meta whitespace-pre-wrap text-muted">{next.parts?.[0]?.text ?? next.script}</p>}
              </div>
            ) : <p className="mt-2 text-meta text-subtle">{current ? t.lastSlide : "—"}</p>}
            {onAppendix && returnSlide && (
              <button type="button" data-presenter-return="" className={`${BTN} mt-4 h-11 w-full justify-start border-accent/60 text-base`} disabled={!attached} onClick={() => command({ op: "returnToTalk" })}>
                <CornerUpLeft size={16} className="shrink-0" /><span className="shrink-0">{t.returnToTalk}</span>
                <span className="min-w-0 truncate text-meta text-subtle">{t.slideOf(returnSlide.label, total)} · {returnSlide.title}</span>
              </button>
            )}
            {appendices.length > 0 && (
              <section className="mt-5" data-presenter-appendices={appendixOpen ? "open" : "closed"}>
                <button type="button" className="flex w-full items-center gap-1.5 text-caption font-semibold tracking-wide text-subtle uppercase hover:text-foreground" aria-expanded={appendixOpen} onClick={() => setAppendixOpen((open) => !open)}>
                  <ListTree size={13} aria-hidden="true" />{t.appendices(appendices.length)}<span className="ml-auto font-normal normal-case">{t.appendixKey}</span>
                </button>
                {appendixOpen && (
                  <div ref={appendixList} className="mt-2 flex flex-col gap-1" role="list">
                    {appendices.map((s) => (
                      <button key={s.id} type="button" role="listitem" data-presenter-appendix={s.id} disabled={!attached}
                        className={`flex items-baseline gap-2 rounded-ctl border px-2.5 py-1.5 text-left text-meta hover:bg-hover disabled:opacity-40 ${s.id === current?.id ? "border-accent/60 bg-surface-2" : "border-border"}`}
                        onClick={() => { command({ op: "goTo", id: s.id }); setAppendixOpen(false); }}>
                        <span className="shrink-0 text-caption text-subtle tabular-nums">{s.label}</span><span className="min-w-0">{s.title}</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}
            <form className="mt-5 flex gap-2" onSubmit={(e) => { e.preventDefault(); const target = deck?.slides.find((s) => s.id === jump); if (target) { command({ op: "goTo", id: target.id }); setJump(""); } }}>
              <select aria-label={t.jump} className="h-8 min-w-0 flex-1 rounded-ctl border border-border bg-surface-2 px-2 text-meta" value={jump} onChange={(e) => setJump(e.target.value)} data-presenter-jump="">
                <option value="">{t.jumpPlaceholder}</option>
                {deck?.slides.map((s) => <option key={s.id} value={s.id}>{s.label}. {s.optional ? `[${t.appendix}] ` : ""}{s.title}</option>)}
              </select>
              <button type="submit" className={BTN} disabled={!attached || !jump}>{t.jump}</button>
            </form>
            <p className="mt-6 text-caption text-subtle">{t.keys}</p>
          </div>
        </aside>
      </main>
    </div>
  );
}

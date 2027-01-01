// 工作中提示 on the timeline's working line (`timeline.workingIndicator`, contracts 1.38–1.39, docs/desktop-modules.md §35):
// a line of the owner's (or a preset, like a game's loading caption) with its animation, and the status beside it (after or
// before; 工作中 alone only when asked for). One line per turn, or the next at each step (at most every 1.5 s). With the
// system's 减少动态效果 nothing moves: no shimmer, the dots show still, the spinner shows one glyph, no letter blinks.
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../i18n";
import type { WorkingIndicatorProps } from "../slots";
import { displayLine, firstIndex, nextIndex, parseLines, PRESET_KEYS, SPINNER_FRAMES, SPINNER_STILL, statusText, STEP_GAP_MS, useIndicatorSettings, useReducedMotion, useTicker, type IndicatorSettings } from "./model";

/** The slot item: this device's settings. */
export function ModuleWorkingIndicator({ phrase, detail, step }: WorkingIndicatorProps) {
  const [settings] = useIndicatorSettings();
  return <WorkingIndicatorView phrase={phrase} detail={detail} step={step} settings={settings} />;
}

/** The look itself (also the settings page's preview). */
export function WorkingIndicatorView({ phrase, detail, step, settings }: { phrase: string; detail?: string | null; step?: string; settings: IndicatorSettings }) {
  const { t } = useI18n();
  const reduce = useReducedMotion();
  const own = parseLines(settings.lines);
  const lines = own.length ? own : PRESET_KEYS.map((k) => t(k));
  const index = useLineIndex(settings, lines.length, step);
  const text = displayLine(lines[index % lines.length] ?? "", settings.style);
  const status = statusText(settings, phrase, detail);
  const statusPart = status && status !== text ? <span className="truncate text-subtle" data-working-phrase="">{status}</span> : null;
  const dot = statusPart ? <span aria-hidden className="text-subtle">·</span> : null;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted" data-working-indicator={settings.style} data-status-position={settings.position} data-reduced-motion={reduce ? "" : undefined}>
      {settings.position === "before" && statusPart}
      {settings.position === "before" && dot}
      {settings.style === "spinner" && <Spinner still={reduce} />}
      {settings.style === "shimmer" ? <Shimmer text={text} still={reduce} /> : settings.style === "dots" ? <Dots text={text} still={reduce} /> : settings.style === "blink" ? <Blink text={text} still={reduce} /> : <span className="truncate" data-working-text="">{text}</span>}
      {settings.position === "after" && dot}
      {settings.position === "after" && statusPart}
    </span>
  );
}

/**
 * Which line shows: one chosen when the turn starts; at each step (每步换一条: `step` changed) the next, at most every
 * STEP_GAP_MS — steps closer together share one change, made when the gap is up.
 */
function useLineIndex(settings: IndicatorSettings, count: number, step: string | undefined): number {
  // 每个回合一条 picks at random (as before); 每步换一条 starts where its order says.
  const [index, setIndex] = useState(() => firstIndex(settings.change === "turn" ? "random" : settings.order, count));
  const lastChange = useRef(Date.now());
  const seen = useRef(step);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (settings.change !== "step" || step === undefined || step === seen.current) return;
    seen.current = step;
    if (timer.current) return; // a change is already due: this step joins it
    const wait = Math.max(0, lastChange.current + STEP_GAP_MS - Date.now());
    timer.current = setTimeout(() => {
      timer.current = null;
      lastChange.current = Date.now();
      setIndex((i) => nextIndex(settings.order, i % Math.max(count, 1), count));
    }, wait);
  }, [step, settings.change, settings.order, count]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return index;
}

/**
 * 流光 (owner 2026-12-15): a highlight band sweeps left → right through the line (styles.css `.text-shimmer`, the live
 * reasoning row's: the muted text colour with the foreground as the band, so it reads in light and dark; 2.2 s). Only the
 * line, never the status. Still (and under the CSS reduced-motion rule): plain muted text.
 */
function Shimmer({ text, still }: { text: string; still: boolean }) {
  return <span className={still ? "truncate" : "truncate text-shimmer"} data-working-text="" data-working-shimmer={still ? undefined : ""}>{text}</span>;
}

/** 末尾点点: the line (its own ellipsis taken off), then three dots filling in turn (still: all three). The dots keep their width. */
function Dots({ text, still }: { text: string; still: boolean }) {
  const tick = useTicker(400, !still);
  const shown = still ? 3 : tick % 4;
  return (
    <span className="inline-flex min-w-0 items-baseline" data-working-text="">
      <span className="truncate">{text}</span>
      <span aria-hidden className="shrink-0 text-accent">
        {[0, 1, 2].map((i) => <span key={i} className={i < shown ? "" : "invisible"}>.</span>)}
      </span>
      <span className="sr-only">…</span>
    </span>
  );
}

/** 逐字闪烁: the letters fade in a wave (CSS pulse with a delay each; none with reduced motion). */
function Blink({ text, still }: { text: string; still: boolean }) {
  return (
    <span className="min-w-0 truncate" data-working-text="">
      <span aria-hidden>
        {[...text].map((ch, i) => (
          <span key={i} className={still ? "" : "animate-pulse motion-reduce:animate-none"} style={still ? undefined : { animationDelay: `${i * 120}ms` }}>{ch}</span>
        ))}
      </span>
      <span className="sr-only">{text}</span>
    </span>
  );
}

/** 旋转符: a small braille spinner in the accent colour (still: one glyph). */
function Spinner({ still }: { still: boolean }) {
  const tick = useTicker(90, !still);
  return <span aria-hidden className="w-3 shrink-0 text-center font-mono text-accent" data-working-spinner="">{still ? SPINNER_STILL : SPINNER_FRAMES[tick % SPINNER_FRAMES.length]}</span>;
}

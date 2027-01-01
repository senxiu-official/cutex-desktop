// Small pieces the agenda views share: the status line's meta (as of, marks, counts, references), a date with its
// full time, the author's role, the state tag. Rules live in ./model.
import type { ReactNode } from "react";
import { ReadIssueLine } from "../../components/ReadIssueLine";
import { Tag } from "../../components/Tag";
import { useI18n, type MessageKey } from "../../i18n";
import { withCode } from "../../lib/unknownCode";
import { AGENDA_STALE_DAYS, type AgendaSummary } from "../../../../shared/agendas";
import { countParts, fullTime, shortDate, statusMarks } from "./model";
import { useActorName } from "./names";

const COUNT_KEY = { queued: "agenda.count.queued", running: "agenda.count.running", awaiting: "agenda.count.awaiting", ended: "agenda.count.ended", interrupted: "agenda.count.interrupted", other: "agenda.count.other" } as const satisfies Record<string, MessageKey>;
const STATE_KEY = { open: "agenda.state.open", paused: "agenda.state.paused", closed: "agenda.state.closed" } as const satisfies Record<string, MessageKey>;

/** A date as 「12-08」 with the full time (and zone) as its tooltip. */
export function Day({ iso, className = "" }: { iso: string | null | undefined; className?: string }) {
  const day = shortDate(iso);
  if (!day) return null;
  return <time dateTime={iso ?? undefined} title={fullTime(iso)} className={`tabular-nums ${className}`}>{day}</time>;
}

/** An agenda's state as its tag says it (the list's filter matches it too). */
export function agendaStateWord(t: ReturnType<typeof useI18n>["t"], state: string): string {
  return Object.hasOwn(STATE_KEY, state) ? t(STATE_KEY[state as keyof typeof STATE_KEY]) : withCode(t, t("agenda.state.other"), state);
}

export function StateTag({ state }: { state: string }) {
  const { t } = useI18n();
  if (state === "open") return null;
  const word = agendaStateWord(t, state);
  return <Tag tone={state === "paused" ? "attention" : "neutral"} data-agenda-state={state}>{word}</Tag>;
}

/**
 * The line under an agenda's status: 「现状写于 12-08」 (or 「尚未记录现状」), the marks (over 7 days, new results), the
 * non-zero counts, 「3 条参考」, and 「部分已核实」 when the counts are partial. `who` adds the author (detail).
 * `compact` (概览's card rows, owner 2026-12-11: the time is at the right, the status line needs the room): only
 * 处理中 / 待验收 and the references, on one line after the status (a leading ·); the row's icon carries the stale / newer marks.
 */
export function StatusMeta({ a, who = false, extra, compact = false }: { a: AgendaSummary; who?: boolean; extra?: ReactNode; compact?: boolean }) {
  const { t } = useI18n();
  const name = useActorName();
  // A shared viewer's summary view has no dates, counts or references.
  if (a.limited) return extra ? <span className="text-caption text-subtle" data-agenda-meta="">{extra}</span> : null;
  const marks = statusMarks(a);
  const parts: ReactNode[] = [];
  if (compact) {
    for (const key of ["running", "awaiting"] as const) if (a.counts[key] > 0) parts.push(<span key={key} data-agenda-count={key}>{t(COUNT_KEY[key], { n: a.counts[key] })}</span>);
    if (a.refCount > 0) parts.push(<span key="refs" data-agenda-refs={a.refCount}>{t("agenda.refs", { n: a.refCount })}</span>);
  } else {
    // No status: the line above already says 尚未记录现状; only the counts and references follow.
    if (!marks.none) parts.push(<span key="asof" data-agenda-asof="">{who && a.statusBy ? <span data-agenda-status-by="">{name(a.statusBy)} · </span> : null}{t("agenda.statusAsOf", { date: "" })}<Day iso={a.statusAsOf} /></span>);
    if (marks.stale) parts.push(<span key="stale" className="text-warn-text" data-agenda-stale="" title={t("agenda.stale.hint", { at: fullTime(a.statusAsOf), n: AGENDA_STALE_DAYS })}>{t("agenda.stale", { n: AGENDA_STALE_DAYS })}</span>);
    if (marks.newer) parts.push(<span key="newer" className="text-accent" data-agenda-newer="" title={t("agenda.newer.hint")}>{t("agenda.newer")}</span>);
    for (const c of countParts(a.counts)) {
      parts.push("key" in c
        ? <span key={c.key} data-agenda-count={c.key} className={c.key === "interrupted" ? "text-danger" : ""}>{t(COUNT_KEY[c.key], { n: c.n })}</span>
        : <span key={`u:${c.code}`} data-agenda-count="unknown" data-agenda-count-code={c.code}>{t("agenda.count.unknown", { code: c.code, n: c.n })}</span>);
    }
    if (a.refCount > 0) parts.push(<span key="refs" data-agenda-refs={a.refCount}>{t("agenda.refs", { n: a.refCount })}</span>);
    // partial / catchingUp: the counts are only what the host has verified so far; the mark goes once it is complete
    // (the store re-reads such a project until then). An unknown projection state shows its code.
    if (a.projection === "catchingUp") parts.push(<span key="catching" data-agenda-catching="">{t("agenda.catchingUp")}</span>);
    if (a.projection === "partial" || a.projection === "catchingUp") parts.push(<span key="partial" title={t("agenda.partial.hint")} data-agenda-partial="">{a.verified !== null ? t("agenda.verified", { n: a.verified }) : t("agenda.partial")}</span>);
    else if (a.projection !== "complete") parts.push(<span key="proj" data-agenda-partial="">{withCode(t, t("agenda.partial"), a.projection)}</span>);
  }
  if (extra) parts.push(<span key="extra">{extra}</span>);
  if (!parts.length) return null;
  return (
    <span className={`flex min-w-0 items-center gap-x-1.5 text-caption text-subtle ${compact ? "shrink-0 whitespace-nowrap" : "flex-wrap gap-y-0.5"}`} data-agenda-meta="">
      {parts.map((p, i) => <span key={i} className="inline-flex items-center gap-1.5">{(i > 0 || compact) && <span aria-hidden>·</span>}{p}</span>)}
    </span>
  );
}

/**
 * How a read stands (UI audit P1-11): 正在读取… while the first read is on its way; a failure says what and why (code in
 * the text and the tip) with 重新加载 (components/ReadIssueLine) — also when an earlier read is kept on screen, then
 * saying it is the last one read (review P1-11 P2-1). Nothing once a value is in and current. `what`: the timeline
 * names itself.
 */
export function ReadState({ read, onReload, what = "agendas", className = "" }: { read: { status: "loading" | "ok"; value?: unknown } | { status: "error"; code: string; message: string; value?: unknown } | undefined; onReload(): void; what?: "agendas" | "timeline"; className?: string }) {
  const { t } = useI18n();
  if (read?.status === "error") {
    const message = withCode(t, read.message, read.code);
    const kept = read.value !== undefined;
    const text = t(what === "timeline" ? (kept ? "agenda.tl.refreshFailed" : "agenda.tl.error") : kept ? "agenda.refreshFailed" : "agenda.error", { message });
    return <ReadIssueLine issue={{ code: read.code, detail: message, retrying: false }} retryingText="" failedText={text} onReload={onReload} className={className} />;
  }
  if (read?.value !== undefined) return null;
  return <p role="status" className={`text-meta text-subtle ${className}`}>{t("agenda.loading")}</p>;
}

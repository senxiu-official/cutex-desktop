// 时间线条目全览 (owner 2026-12-05; mock preview /timeline-gallery.html, static export scripts/export-timeline-gallery.mjs):
// every case of ./cases drawn by the real TimelineBody — in an ordinary agent's conversation and in a personal
// assistant's chat — under a heading naming the entry, its state and what draws it. Light / dark, wide / narrow.
import { useEffect, useMemo, useState } from "react";
import { TimelineBody } from "../../components/Timeline";
import { ConversationScope, type ConversationScopeValue } from "../../lib/conversationScope";
import { ToolTimelineContext } from "../../lib/toolTimeline";
import { usePa } from "../../lib/personalAssistantStore";
import { agentHost, useApp } from "../../store";
import { useI18n } from "../../i18n";
import { GALLERY_CASES, GALLERY_GROUPS, galleryTimeline } from "./cases";
import { caseIds, type GalleryCase } from "./types";
import { galleryText, type GalleryLang } from "./galleryText";

type Width = "wide" | "narrow";
type Which = "agent" | "pa";

/** The cases' personal assistants (`gp-<id>`) are assistants of the mock host, so their timelines read as a chat. */
function useGalleryAssistants(hostId: string | null): void {
  useEffect(() => {
    if (!hostId) return;
    const ensure = () => {
      const s = usePa.getState();
      const host = s.byHost[hostId];
      const have = new Set(host?.assistants.map((a) => a.sessionId));
      const missing = GALLERY_CASES.filter((c) => !have.has(`gp-${c.id}`));
      if (!missing.length) return;
      const base = (host?.assistants[0] ?? { id: "pa-gallery", sessionId: "gp", name: "Kai" }) as unknown as Record<string, unknown>;
      const added = missing.map((c) => ({ ...base, id: `pa-${c.id}`, sessionId: `gp-${c.id}` }));
      usePa.setState({ byHost: { ...s.byHost, [hostId]: { ...(host ?? { instanceId: null, views: {}, requests: {}, moreRequests: {}, ticks: {}, sendsTemplates: false, loadedAt: null, loading: false, error: null, assistants: [] }), assistants: [...(host?.assistants ?? []), ...added] } as never } });
    };
    ensure();
    return usePa.subscribe(ensure);
  }, [hostId]);
}

const nameOf = (id: string): string => (id.startsWith("gp-") ? "Kai" : id.startsWith("ga-") ? "Demo" : id);

function CaseTimeline({ c, which, hostId }: { c: GalleryCase; which: Which; hostId: string }) {
  const ids = useMemo(() => caseIds(c.id, hostId, which), [c.id, hostId, which]);
  const timeline = useMemo(() => galleryTimeline(c, ids), [c, ids]);
  const scope = useMemo((): ConversationScopeValue => ({ paneId: `gallery-${ids.sessionId}`, hostId, sessionId: ids.sessionId, focused: false, visible: true }), [ids.sessionId, hostId]);
  const tools = useMemo(() => ({ timeline, background: [] as string[] }), [timeline]);
  return (
    <ConversationScope.Provider value={scope}>
      <ToolTimelineContext.Provider value={tools}>
        <div className="text-ui/[inherit]">
          <TimelineBody timeline={timeline} version={1} sessionId={ids.sessionId} nameOf={nameOf} />
        </div>
      </ToolTimelineContext.Provider>
    </ConversationScope.Provider>
  );
}

/** The compact grid (owner 2026-12-05 「左边 agent，中间解释，右边 PA」): one row per case, read top to bottom. */
const gridCols = (show: "both" | Which, width: Width, notes = true): string => {
  const view = width === "narrow" ? "380px" : "minmax(0,1fr)";
  if (!notes) return show === "both" ? `${view} ${view}` : view;
  return show === "both" ? `${view} 240px ${view}` : show === "agent" ? `${view} 240px` : `240px ${view}`;
};

function CaseView({ c, which, hostId, intro, worked, card, tx }: { c: GalleryCase; which: Which; hostId: string; intro: boolean; worked: boolean; card: boolean; tx: ReturnType<typeof galleryText> }) {
  if (c.only && c.only !== which) return card ? <div data-gallery-view-missing={which} className="flex items-center justify-center rounded-md border border-dashed border-border px-3 py-2 text-xs text-subtle">{c.only === "agent" ? tx.onlyAgent : tx.onlyPa}</div> : <div data-gallery-view-missing={which} />;
  // The conversation's opening (timeline.intro) is the same random greeting on every case: hidden unless asked for.
  return (
    <div data-gallery-view={which} title={card ? undefined : `${c.kind} · ${c.state}`} className={`min-w-0 ${card ? "rounded-md border border-border bg-background px-3 py-1" : ""} ${intro ? "" : "[&_[data-timeline-intro]]:hidden"} ${worked ? "" : "[&_[data-turn-header]]:hidden"}`}>
      <CaseTimeline c={c} which={which} hostId={hostId} />
    </div>
  );
}

function CaseBlock({ c, width, show, hostId, lang, intro, worked, details }: { c: GalleryCase; width: Width; show: "both" | Which; hostId: string; lang: GalleryLang; intro: boolean; worked: boolean; details: boolean }) {
  const tx = galleryText(lang);
  // Entry and state always; the note, renderer and anchor fold away (owner 2026-12-05: a long middle made every row tall).
  const extra = (
    <>
      {c.note && <div className="mt-0.5 text-subtle">{c.note}</div>}
      <div className="mt-0.5 break-all font-mono text-caption text-subtle">{c.renderer}</div>
      <a href={`#${c.id}`} className="font-mono text-caption text-subtle hover:text-accent">#{c.id}</a>
    </>
  );
  const explain = (
    <div className="min-w-0 text-xs">
      <div className="font-medium text-foreground">{c.kind} <span className="font-normal text-muted">· {c.state}</span></div>
      {details ? extra : (
        <details key="folded">
          <summary className="cursor-pointer select-none text-caption text-subtle hover:text-foreground">{tx.more}</summary>
          {extra}
        </details>
      )}
    </div>
  );
  return (
    // 说明 off (default; owner 2026-12-05 「想象成我直接看你的 history」): no cards, headings or middle column — the
    // cases run on like one conversation, agent and PA side by side; the entry and state are the hover title.
    <section id={c.id} data-gallery-case={c.id} className={details ? "grid items-start gap-3 border-t border-border py-1.5" : "grid items-start gap-x-8"} style={{ gridTemplateColumns: gridCols(show, width, details) }}>
      {show !== "pa" && <CaseView c={c} which="agent" hostId={hostId} intro={intro} worked={worked} card={details} tx={tx} />}
      {details && explain}
      {show !== "agent" && <CaseView c={c} which="pa" hostId={hostId} intro={intro} worked={worked} card={details} tx={tx} />}
    </section>
  );
}

function ColumnHeads({ show, width, notes, tx }: { show: "both" | Which; width: Width; notes: boolean; tx: ReturnType<typeof galleryText> }) {
  const head = "text-caption/[inherit] uppercase tracking-wide text-subtle";
  return (
    <div className={`grid py-1 ${notes ? "gap-3" : "gap-x-8"}`} style={{ gridTemplateColumns: gridCols(show, width, notes) }}>
      {show !== "pa" && <div className={head}>{tx.agent}</div>}
      {notes && <div className={head}>{tx.explain}</div>}
      {show !== "agent" && <div className={head}>{tx.pa}</div>}
    </div>
  );
}

/** A group's title row inside the list (all groups shown): where one section ends and the next begins. */
function GroupTitle({ title }: { title: string }) {
  return <h2 className="mt-4 border-b-2 border-border pb-1 text-sm font-semibold">{title}</h2>;
}

export function TimelineGallery() {
  const { locale } = useI18n();
  const lang: GalleryLang = locale.startsWith("zh") ? "zh" : "en";
  const tx = galleryText(lang);
  const init = useApp((s) => s.init);
  useEffect(() => init(), [init]);
  const ready = useApp((s) => !!s.sidebar);
  const hostId = useApp((s) => (s.sidebar ? agentHost(s) : null));
  useGalleryAssistants(hostId);
  const [seeded, setSeeded] = useState(false);
  useEffect(() => {
    if (!hostId) return;
    let stop = false;
    void (async () => {
      for (const c of GALLERY_CASES) {
        for (const w of ["agent", "pa"] as const) {
          try {
            await c.seed?.(caseIds(c.id, hostId, w));
          } catch (e) {
            console.warn("[timelineGallery] seed", c.id, e);
          }
        }
      }
      if (!stop) setSeeded(true);
    })();
    return () => { stop = true; };
  }, [hostId]);
  const [theme, setTheme] = useState<"light" | "dark">(() => (document.documentElement.dataset.theme === "dark" ? "dark" : "light"));
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  const [width, setWidth] = useState<Width>("wide");
  const [show, setShow] = useState<"both" | Which>("both");
  const [group, setGroup] = useState<GalleryCase["group"] | "all">("all");
  const [query, setQuery] = useState("");
  const [intro, setIntro] = useState(false);
  const [worked, setWorked] = useState(false);
  const [details, setDetails] = useState(false);
  const cases = GALLERY_CASES.filter((c) => (group === "all" || c.group === group) && (!query || `${c.id} ${c.kind} ${c.state} ${c.renderer}`.toLowerCase().includes(query.toLowerCase())));
  const chip = (on: boolean) => `rounded px-2 py-0.5 ${on ? "bg-accent/15 text-accent" : "text-muted hover:text-foreground"}`;
  return (
    <div data-timeline-gallery="" className="h-screen overflow-y-auto bg-background text-foreground">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-border bg-background/95 px-4 py-2 text-xs backdrop-blur">
        <span className="font-medium">{tx.title}</span>
        <span className="text-subtle">{tx.count(cases.length, GALLERY_CASES.length)}</span>
        <span className="mx-1 h-4 w-px bg-border" />
        <button className={chip(theme === "light")} onClick={() => setTheme("light")}>{tx.light}</button>
        <button className={chip(theme === "dark")} onClick={() => setTheme("dark")}>{tx.dark}</button>
        <span className="mx-1 h-4 w-px bg-border" />
        <button className={chip(width === "wide")} onClick={() => setWidth("wide")}>{tx.wide}</button>
        <button className={chip(width === "narrow")} onClick={() => setWidth("narrow")}>{tx.narrow}</button>
        <span className="mx-1 h-4 w-px bg-border" />
        {(["both", "agent", "pa"] as const).map((w) => <button key={w} className={chip(show === w)} onClick={() => setShow(w)}>{w === "both" ? tx.both : w === "agent" ? tx.agent : tx.pa}</button>)}
        <span className="mx-1 h-4 w-px bg-border" />
        <button className={chip(intro)} onClick={() => setIntro(!intro)} title={tx.introHint}>{tx.intro}</button>
        <button className={chip(worked)} onClick={() => setWorked(!worked)} title={tx.workedHint}>{tx.worked}</button>
        <button className={chip(details)} onClick={() => setDetails(!details)} title={tx.detailsHint}>{tx.details}</button>
        <span className="mx-1 h-4 w-px bg-border" />
        <button className={chip(group === "all")} onClick={() => setGroup("all")}>{tx.all}</button>
        {GALLERY_GROUPS.map((g) => <button key={g} className={chip(group === g)} onClick={() => setGroup(g)}>{tx.group[g]}</button>)}
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tx.filter} className="ml-auto w-48 rounded border border-border bg-surface px-2 py-0.5" />
        <div className="basis-full"><div className="mx-auto max-w-[1700px]"><ColumnHeads show={show} width={width} notes={details} tx={tx} /></div></div>
      </div>
      <div className="mx-auto max-w-[1700px] px-4 pb-24">
        {!ready || !hostId || !seeded ? <p className="py-6 text-xs text-subtle">{tx.loading}</p> : cases.map((c, i) => (
          <div key={c.id}>
            {details && (i === 0 || cases[i - 1]?.group !== c.group) && <GroupTitle title={tx.group[c.group]} />}
            <CaseBlock c={c} width={width} show={show} hostId={hostId} lang={lang} intro={intro} worked={worked} details={details} />
          </div>
        ))}
      </div>
    </div>
  );
}

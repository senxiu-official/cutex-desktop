// 项目 › 构筑 › 流量 (owner-approved design §3.4, G5): the project's actual traffic as the host recorded it — filters,
// the host's counts (— when it gives none, never 0), the rows newest first with 加载更早的, 刷新 for what is new (and the
// host's change cue), a note when continuity broke (a fresh snapshot is read), and a row's reason in the side panel:
// 当时 / 现在 / 下一步 from the host's workModesReason (when the facts of the time are gone it says so, never today's
// state instead), 用这条事件预演 and a way to 项目通信. Reads only; nothing here decides an outcome.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { Avatar } from "../../components/Avatar";
import { Button } from "../../components/Button";
import { Banner, Select, TextInput } from "../../components/settings/Form";
import { Tag, type TagTone } from "../../components/Tag";
import { useI18n, type MessageKey } from "../../i18n";
import { hostApi } from "../../lib/hostLists";
import { hostPageParam } from "../../lib/targetHost";
import { formatAbsolute, formatAt } from "../../lib/time";
import { withCode } from "../../lib/unknownCode";
import { services } from "../app";
import { TRAFFIC_DISPOSITIONS, WORK_MODE_CHANNEL_FAMILIES, type ChannelFamily, type Explanation, type Head, type Reason, type Ref, type TrafficRow } from "../../../../shared/workModes";
import type { JobResult } from "../../../../shared/ipc";
import { workModesErrorText } from "./errors";
import { Split } from "./graphParts";
import { channelText, effectText, FAMILY_KEY, gateText } from "./labels";
import { useMembers } from "./members";
import { previewEvent } from "./previewing";
import { ALL_TRAFFIC, closeGapNote, countsLine, filtersKey, loadTraffic, moreTraffic, refreshTraffic, SPANS, useTraffic, type Span, type TrafficFilters } from "./traffic";

const DISPOSITION_KEY: Record<string, MessageKey> = {
  attempted: "work-modes.disp.attempted", accepted: "work-modes.disp.accepted", held: "work-modes.disp.held", rejected: "work-modes.disp.rejected",
  started: "work-modes.disp.started", resultQueued: "work-modes.disp.resultQueued", read: "work-modes.disp.read", sealed: "work-modes.disp.sealed",
  escalated: "work-modes.disp.escalated", joined: "work-modes.disp.joined",
};
const DISPOSITION_TONE: Record<string, TagTone> = {
  attempted: "neutral", accepted: "ok", held: "attention", rejected: "danger", started: "ok", resultQueued: "ok", read: "ok", sealed: "danger", escalated: "attention", joined: "ok",
};
const STAGE_KEY: Record<string, MessageKey> = {
  create: "work-modes.stage.create", queued: "work-modes.stage.queued", deliver: "work-modes.stage.deliver", read: "work-modes.stage.read", replay: "work-modes.stage.replay",
};
const SPAN_KEY: Record<Span, MessageKey> = { "1h": "work-modes.traffic.span.1h", "24h": "work-modes.traffic.span.24h", "7d": "work-modes.traffic.span.7d", all: "work-modes.traffic.span.all" };
type T = ReturnType<typeof useI18n>["t"];
const dispositionText = (t: T, d: string) => (Object.hasOwn(DISPOSITION_KEY, d) ? t(DISPOSITION_KEY[d]!) : withCode(t, t("work-modes.disp.other"), d));
const stageText = (t: T, s: string) => (Object.hasOwn(STAGE_KEY, s) ? t(STAGE_KEY[s]!) : withCode(t, t("work-modes.stage.other"), s));
const PARTY_AVATAR = 18;
const REASON_SETTLE_MS = 400;
const COLUMNS: readonly MessageKey[] = ["work-modes.traffic.col.time", "work-modes.traffic.col.parties", "work-modes.traffic.col.channel", "work-modes.traffic.col.result", "work-modes.traffic.col.reason"];

export function TrafficView({ hostId, projectId, head, onPreview }: {
  hostId: string; projectId: string; head: Head;
  /** 用这条事件预演: the page opens 预演 with the event as the sample. */
  onPreview(): void;
}) {
  const { t } = useI18n();
  const members = useMembers(hostId, projectId);
  const read = useTraffic(hostId, projectId);
  const [filters, setFilters] = useState<TrafficFilters>(ALL_TRAFFIC);
  const [open, setOpen] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const of = filtersKey(filters);
  const set = (patch: Partial<TrafficFilters>) => setFilters((f) => ({ ...f, ...patch }));
  // A refresh or a page that failed says so until a later one gets through (review r49 G5 P3-3).
  const said = (r: JobResult<unknown> | null) => setFailed(r && !r.ok ? workModesErrorText(t, r.message, r.code) : null);
  // The reason code is asked of the host once typing pauses (review r49 G5 P3-1).
  const [reasonText, setReasonText] = useState(filters.reason);
  useEffect(() => {
    if (reasonText === filters.reason) return;
    const timer = setTimeout(() => set({ reason: reasonText }), REASON_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [reasonText]); // eslint-disable-line react-hooks/exhaustive-deps

  // Other filters: the newest page for them.
  useEffect(() => { setFailed(null); void loadTraffic(hostId, projectId, filters); }, [hostId, projectId, of]); // eslint-disable-line react-hooks/exhaustive-deps
  // The host's change cue (the head is read again with a new seq): what is new since the last read.
  const cue = useRef(head.seq);
  useEffect(() => {
    if (cue.current === head.seq) return;
    cue.current = head.seq;
    void refreshTraffic(hostId, projectId, filters).then(said);
  }, [head.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = read?.of === of ? read : undefined;
  const rows = current?.rows ?? [];
  const row = open ? rows.find((r) => r.eventId === open) ?? null : null;
  const nameOf = (ref: Ref | null) => (!ref ? "—" : `${members.find((m) => m.id === ref.session)?.name ?? ref.session}${ref.host === head.scope.host ? "" : `@${ref.host}`}`);
  const channelOptions = [
    { value: "", label: t("work-modes.traffic.channelAll") },
    ...(Object.entries(WORK_MODE_CHANNEL_FAMILIES) as [ChannelFamily, readonly string[]][]).flatMap(([family, cs]) => cs.map((c) => ({ value: c, label: channelText(t, c), group: t(FAMILY_KEY[family]) }))),
  ];

  const table = (
    <div className="flex min-w-0 flex-col gap-3">
      {current?.status === "error" && <p role="alert" className="text-ui text-warn-text" data-work-mode-traffic-error="">{t("work-modes.traffic.failed", { message: workModesErrorText(t, current.message ?? "", current.code ?? "") })}</p>}
      {failed && <p role="alert" className="text-ui text-warn-text" data-work-mode-traffic-error="">{t("work-modes.traffic.failed", { message: failed })}</p>}
      {!current || (current.status === "loading" && !rows.length) ? <p className="text-ui text-subtle">{t("work-modes.loading")}</p>
        : !rows.length ? (current.status === "ok" && <p className="text-ui text-subtle" data-work-mode-traffic-empty="">{t("work-modes.traffic.empty")}</p>)
        : (
          // Narrow, the table scrolls sideways rather than being cut at the panel's edge.
          <div className="min-w-0 overflow-x-auto">
          <table className="w-full border-collapse text-ui" data-work-mode-traffic-table="">
            <thead>
              <tr className="text-left text-caption text-subtle">
                {COLUMNS.map((k) => <th key={k} className="border-b border-border px-2 py-1.5 font-semibold">{t(k)}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.eventId}
                  className={`cursor-pointer border-b border-border align-middle hover:bg-hover ${open === r.eventId ? "bg-selected" : ""}`}
                  onClick={() => setOpen(open === r.eventId ? null : r.eventId)}
                  data-work-mode-traffic-row={r.eventId}
                >
                  <td className="px-2 py-1.5 font-mono text-meta whitespace-nowrap text-muted">
                    <button type="button" aria-pressed={open === r.eventId} data-tip={formatAbsolute(Date.parse(r.at) / 1000)} onClick={(e) => { e.stopPropagation(); setOpen(open === r.eventId ? null : r.eventId); }}>
                      {Number.isFinite(Date.parse(r.at)) ? formatAt(Date.parse(r.at) / 1000, Date.now()) : r.at}
                    </button>
                  </td>
                  <td className="px-2 py-1.5"><Parties row={r} nameOf={nameOf} /></td>
                  <td className="px-2 py-1.5 text-meta whitespace-nowrap">{channelText(t, r.channel)}</td>
                  <td className="px-2 py-1.5"><Tag tone={DISPOSITION_TONE[r.disposition] ?? "neutral"} data-work-mode-traffic-result={r.disposition}>{dispositionText(t, r.disposition)}</Tag></td>
                  <td className="max-w-32 truncate px-2 py-1.5 font-mono text-caption text-muted" data-tip={r.reason ?? undefined}>{r.reason ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      {current?.nextCursor && (
        <div>
          <Button size="sm" variant="ghost" disabled={current.busy === "more"} onClick={() => void moreTraffic(hostId, projectId).then(said)} data-work-mode-traffic-more="">
            {current.busy === "more" ? t("work-modes.loading") : t("work-modes.traffic.more")}
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-3" data-work-mode-traffic="">
      <div className="flex flex-wrap items-center gap-2 text-ui">
        <Tag tone="accent">{t("work-modes.traffic.actual")}</Tag>
        <Select<string> size="sm" width="w-36" value={filters.channel ?? ""} label={t("work-modes.traffic.channel")} options={channelOptions} active={!!filters.channel} onChange={(v) => set({ channel: v || null })} data-work-mode-traffic-channel="" />
        <Select<string>
          size="sm" width="w-32" value={filters.disposition ?? ""} label={t("work-modes.traffic.result")} active={!!filters.disposition}
          options={[{ value: "", label: t("work-modes.traffic.resultAll") }, ...TRAFFIC_DISPOSITIONS.map((d) => ({ value: d, label: dispositionText(t, d) }))]}
          onChange={(v) => set({ disposition: v || null })} data-work-mode-traffic-result-filter=""
        />
        <Select<string>
          size="sm" width="w-36" value={filters.member ?? ""} label={t("work-modes.traffic.member")} active={!!filters.member}
          options={[{ value: "", label: t("work-modes.traffic.memberAll") }, ...members.map((m) => ({ value: m.id, label: m.name }))]}
          onChange={(v) => set({ member: v || null })} data-work-mode-traffic-member=""
        />
        {/* What a member sent or received: only with a member chosen. */}
        {filters.member && (
          <Select<string>
            size="sm" width="w-32" value={filters.direction ?? ""} label={t("work-modes.traffic.direction")} active={!!filters.direction}
            options={[{ value: "", label: t("work-modes.traffic.dir.both") }, { value: "send", label: t("work-modes.traffic.dir.send") }, { value: "receive", label: t("work-modes.traffic.dir.receive") }]}
            onChange={(v) => set({ direction: (v || null) as TrafficFilters["direction"] })} data-work-mode-traffic-direction=""
          />
        )}
        <TextInput value={reasonText} onChange={setReasonText} label={t("work-modes.traffic.reason")} placeholder={t("work-modes.traffic.reason")} width="w-40" mono search />
        <Select<Span> size="sm" width="w-32" value={filters.span} label={t("work-modes.traffic.span")} options={SPANS.map((s) => ({ value: s, label: t(SPAN_KEY[s]) }))} onChange={(span) => set({ span })} data-work-mode-traffic-span="" />
        <span className="flex-1" />
        <Button size="sm" variant="ghost" disabled={current?.busy === "new"} onClick={() => { setFailed(null); void refreshTraffic(hostId, projectId, filters).then(said); }} data-work-mode-traffic-refresh="">
          <Icon name="refresh" size="xs" />{current?.busy === "new" ? t("work-modes.traffic.refreshing") : t("work-modes.traffic.refresh")}
        </Button>
      </div>
      <Counts counts={current?.counts ?? null} stale={!!current?.countsStale} />
      {read?.gapAt != null && (
        <Banner attrs={{ "data-work-mode-traffic-gap": "" }} actions={<Button size="sm" variant="ghost" onClick={() => closeGapNote(hostId, projectId)}>{t("work-modes.traffic.gapClose")}</Button>}>
          {t("work-modes.traffic.gap", { time: formatAt(read.gapAt / 1000, Date.now()) })}
        </Banner>
      )}
      <Split
        kind="traffic"
        label={t("work-modes.traffic.drawer")}
        focus={open}
        main={table}
        side={row
          ? <ReasonPanel hostId={hostId} projectId={projectId} head={head} row={row} nameOf={nameOf} onClose={() => setOpen(null)} onPreview={() => { previewEvent(hostId, projectId, row); onPreview(); }} />
          : rows.length ? <p className="text-meta text-subtle">{t("work-modes.traffic.pick")}</p> : null}
      />
    </div>
  );
}

function Parties({ row, nameOf }: { row: TrafficRow; nameOf(ref: Ref | null): string }) {
  const one = (ref: Ref | null) => (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      {ref && <Avatar name={nameOf(ref)} seed={ref.session} size={PARTY_AVATAR} />}
      <span className="max-w-[8rem] truncate" data-tip={nameOf(ref)}>{nameOf(ref)}</span>
    </span>
  );
  return <span className="inline-flex min-w-0 items-center gap-1.5">{one(row.source)}<span className="text-subtle">→</span>{one(row.target)}</span>;
}

/** The counts line (the host's; — is unknown, not 0). */
function Counts({ counts, stale }: { counts: Record<string, number> | null; stale: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-muted" data-work-mode-traffic-counts={stale ? "stale" : ""} data-tip={t("work-modes.traffic.countsUnknown")}>
      {stale && <span className="text-warn-text" data-work-mode-traffic-counts-stale="">{t("work-modes.traffic.countsStale")}</span>}
      {countsLine(counts).map((c) => (
        <span key={c.key} data-work-mode-traffic-count={c.key}>
          {c.known ? dispositionText(t, c.key) : <span className="font-mono">{c.key}</span>} <span className="font-medium text-foreground">{c.value === null ? "—" : c.value}</span>
        </span>
      ))}
    </div>
  );
}

type ReasonRead = { status: "loading" } | { status: "ok"; value: Reason } | { status: "error"; code: string; message: string };

/** A row's reason: 当时 / 现在 / 下一步 as the host gives them. */
function ReasonPanel({ hostId, projectId, head, row, nameOf, onClose, onPreview }: {
  hostId: string; projectId: string; head: Head; row: TrafficRow; nameOf(ref: Ref | null): string; onClose(): void; onPreview(): void;
}) {
  const { t } = useI18n();
  const [read, setRead] = useState<{ of: string; read: ReasonRead } | null>(null);
  useEffect(() => {
    let live = true;
    setRead({ of: row.eventId, read: { status: "loading" } });
    void (async () => {
      let r: JobResult<Reason>;
      try { r = await hostApi(hostId).workModesReason(projectId, row.eventId); } catch (e) { r = { ok: false, code: "unreachable", message: e instanceof Error ? e.message : String(e) }; }
      if (live) setRead({ of: row.eventId, read: r.ok ? { status: "ok", value: r.value } : { status: "error", code: r.code, message: r.message } });
    })();
    return () => { live = false; };
  }, [hostId, projectId, row.eventId]);
  const r = read?.of === row.eventId ? read.read : { status: "loading" as const };
  const yes = (v: boolean | null) => (v === null ? t("work-modes.traffic.unknown") : v ? t("work-modes.traffic.yes") : t("work-modes.traffic.no"));
  const local = row.source?.host === head.scope.host ? row.source : row.target?.host === head.scope.host ? row.target : null;
  return (
    <section className="flex flex-col gap-3 rounded-card bg-surface p-3" data-work-mode-traffic-reason={row.eventId}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 text-ui font-semibold">{t("work-modes.traffic.why", { result: dispositionText(t, row.disposition) })}</div>
        <Button size="sm" variant="ghost" onClick={onClose} aria-label={t("work-modes.traffic.close")}><Icon name="close" size="xs" /></Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-ui">
        <Parties row={row} nameOf={nameOf} />
        <Tag tone={DISPOSITION_TONE[row.disposition] ?? "neutral"}>{dispositionText(t, row.disposition)}</Tag>
      </div>
      <div className="text-meta break-all text-muted">
        {channelText(t, row.channel)} · {t("work-modes.traffic.meta", { stage: stageText(t, row.stage), attempt: row.attempt })} · <span className="font-mono">{row.logicalId}</span>
      </div>

      {r.status === "loading" && <p className="text-meta text-subtle">{t("work-modes.loading")}</p>}
      {r.status === "error" && <p role="alert" className="text-meta text-warn-text" data-work-mode-traffic-reason-error="">{t("work-modes.traffic.reasonFailed", { message: workModesErrorText(t, r.message, r.code) })}</p>}
      {r.status === "ok" && (
        <>
          <Part title={t("work-modes.traffic.then")} attr="then">
            {r.value.then ? <Explained exp={r.value.then} /> : <p className="text-meta text-warn-text" data-work-mode-traffic-then-gone="">{t("work-modes.traffic.thenGone")}</p>}
          </Part>
          <Part title={t("work-modes.traffic.now")} attr="now">
            {r.value.current ? <Explained exp={r.value.current} /> : <p className="text-meta text-subtle">{t("work-modes.traffic.nowNone")}</p>}
            <p className="text-meta text-muted" data-work-mode-traffic-changes="">
              {t("work-modes.traffic.changes", { facts: yes(r.value.factsChanged), policy: yes(r.value.policyChanged), outcome: yes(r.value.outcomeChanged) })}
            </p>
            {r.value.uncertain.length > 0 && <p className="text-meta text-warn-text">{t("work-modes.traffic.uncertain", { list: r.value.uncertain.join(", ") })}</p>}
          </Part>
          <Part title={t("work-modes.traffic.next")} attr="next">
            {r.value.nextActions.length
              ? <ul className="flex flex-wrap gap-1.5">{r.value.nextActions.map((a) => <li key={a}><Tag tone="neutral" data-work-mode-traffic-next-action={a}>{nextText(t, a)}</Tag></li>)}</ul>
              : <p className="text-meta text-subtle">{t("work-modes.traffic.nextNone")}</p>}
          </Part>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={onPreview} data-work-mode-traffic-try=""><Icon name="steps" size="xs" />{t("work-modes.traffic.tryEvent")}</Button>
        {local && (
          <Button size="sm" variant="ghost" onClick={() => services.ui.openPage("projects.page", { project: projectId, tab: "communications", focus: local.session, ...hostPageParam(hostId) })} data-work-mode-traffic-comms="">
            {t("work-modes.traffic.openComms")}
          </Button>
        )}
      </div>
    </section>
  );
}

/** A next step the host names: a channel's name when it is one, else the raw code. */
const nextText = (t: T, a: string): string => { const c = channelText(t, a); return c === a ? a : c; };

function Part({ title, attr, children }: { title: string; attr: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1" data-work-mode-traffic-part={attr}>
      <h4 className="text-meta font-semibold text-muted">{title}</h4>
      {children}
    </div>
  );
}

function Explained({ exp }: { exp: Explanation }) {
  const { t } = useI18n();
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-meta">
      <dt className="whitespace-nowrap text-muted">{t("work-modes.traffic.original")}</dt>
      <dd className="min-w-0 break-words">{gateText(t, exp.original.gate)}{exp.original.code && <span className="ml-1.5 font-mono text-caption text-muted">{exp.original.code}</span>}</dd>
      <dt className="whitespace-nowrap text-muted">{t("work-modes.traffic.loadout")}</dt>
      <dd className="min-w-0 break-words">
        {effectText(t, exp.effect)}
        {exp.versions.length > 0 && <span className="ml-1.5 text-muted">{exp.versions.map((v) => t("work-modes.traffic.revision", { revision: v.revision })).join(t("work-modes.graph.listSep"))}</span>}
        {exp.reasons.length > 0 && <span className="ml-1.5 font-mono text-caption break-all text-muted">{exp.reasons.join(", ")}</span>}
      </dd>
      {exp.hits.length > 0 && (
        <>
          <dt className="whitespace-nowrap text-muted">{t("work-modes.preview.hits")}</dt>
          <dd className="min-w-0 font-mono text-caption break-all">{[...new Set(exp.hits.map((h) => h.rule))].join(", ")}</dd>
        </>
      )}
    </dl>
  );
}

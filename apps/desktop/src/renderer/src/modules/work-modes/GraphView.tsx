// 项目 › 构筑 › 图 (design §3.1, G3; owner 2026-12-14: drag the avatars, see the defaults, adjust quickly; 2026-12-18: status
// symbols round the avatar). The members sit round the Director; dragging one keeps its place on this device only.
// Selecting one draws its lines to (去向) or from (来源) every other member for a channel group or one channel — each line
// is the host's preview answer for the version shown (its draft when there is one) or for turning the loadout off, set
// against the version in use (「照常 → 暂存」); never decided here, 待确认 when the host could not settle it. The side panel
// changes the member's state and 「收到时默认」, a selected line's own rule (its five effects), or explains 其他项目 /
// 远端主机, whose lines follow only the member's own state. 连线 makes a rule for one pair. Past FOLD members, the ones
// nothing sets fold into one node, a search finds a member, and the page opens on 列表 (the same in rows, by keyboard).
// Every change goes into the draft (保存并启用 in the draft bar makes it take effect).
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { Icon, type IconName } from "@cutex-desktop/ui-icons";
import { Button, btn } from "../../components/Button";
import { ReasonButton } from "../../components/ReasonButton";
import { Select, Segmented, TextInput } from "../../components/settings/Form";
import { PageToolbar } from "../../components/Page";
import { useI18n, type MessageKey } from "../../i18n";
import { sharedResizeObserver } from "../../lib/resizeHub";
import { offerUndo } from "../../lib/undoToast";
import { WORK_MODE_CHANNEL_FAMILIES, type Candidate, type Channel, type ChannelFamily, type Head, type NodeState, type Policy, type Rule, type Saved } from "../../../../shared/workModes";
import { editDraft } from "./drafts";
import { dropRule, putRule, setNodeState } from "./edit";
import type { Editing } from "./editing";
import { workModesErrorText } from "./errors";
import {
  AGGREGATES, aggregateRefused, channelsOf, clampSpot, DEFAULT_FILTER, edgeSamples, FOLD, foldMembers, layoutOf, linesOf, memberRules,
  foldedLine, labelWidth, memberState, placeLabels, toneRank, moveSpot, nodeSymbols, pairRule, placed, refusedByLoadout, setLayout, SYMBOL_ICON, SYMBOL_TONE, useLayout,
  type Aggregate, type EdgeTone, type Line, type NodeSymbol, type Spot, type Way,
} from "./graph";
import { AggregateInspector, LineInspector, MemberInspector } from "./GraphInspector";
import { useMemberLooks, type MemberLook } from "./graphLook";
import { MemberFace, Split, SymbolIcon, SymbolMark } from "./graphParts";
import { filterText, foldedWords, lineWords, nodeLabel, nodeWords, perChannelWords, ruleNames, SYMBOL_KEY } from "./graphWords";
import { CHANNEL_KEY, FAMILY_KEY } from "./labels";
import { useMembers, type Member } from "./members";
import { VersionPick } from "./parts";
import { usePending } from "./pending";
import { preview } from "./store";

/**
 * The selected member's lines. While a new answer is on its way for the same member, way and channels (the draft or the
 * head changed), the last ones stay drawn (`kept`) with 正在试算… beside them; anything else clears them.
 */
type Lines =
  | { status: "idle" }
  | { status: "loading"; kept: Map<string, Line> | null; of: string; left: string[] }
  | { status: "ok"; lines: Map<string, Line>; of: string; left: string[] }
  | { status: "error"; code: string; message: string };
type Compare = "shown" | "off";
const AVATAR = 40;
// The app's own corner badge (需要你 counts) must not cover the initial (review P3-8).
const LIST_AVATAR = 28;
/** Where a line stops short of an avatar's centre (its radius and a little air). */
const GAP = AVATAR / 2 + 6;
/** Drag starts past this many pixels (a shorter move is a click). */
const DRAG = 4;
const STEP = 0.02;
/** Up to this many lines, every one is labelled. */
const FEW = 6;
/** The fixed places of the nodes that stand for several: the folded members, 其他项目, 远端主机. */
const FOLDED_SPOT: Spot = { x: 0.08, y: 0.09 };
const AGGREGATE_SPOT: Record<Aggregate, Spot> = { otherProject: { x: 0.08, y: 0.84 }, remote: { x: 0.92, y: 0.84 } };
const AGGREGATE_KEY: Record<Aggregate, MessageKey> = { otherProject: "work-modes.graph.agg.otherProject", remote: "work-modes.graph.agg.remote" };

const TONE_STROKE: Record<EdgeTone, string> = { ok: "var(--color-ok)", warn: "var(--color-warn)", danger: "var(--color-danger)", muted: "var(--color-subtle)" };
const TONE_TEXT: Record<EdgeTone, string> = { ok: "text-ok-text", warn: "text-warn-text", danger: "text-danger-text", muted: "text-muted" };
const DASH_ARRAY: Record<"solid" | "dashed" | "dotted", string | undefined> = { solid: undefined, dashed: "6 4", dotted: "2 4" };
const FOLD_DASH: Record<EdgeTone, "solid" | "dashed" | "dotted"> = { ok: "solid", warn: "dashed", danger: "dotted", muted: "dashed" };

/** What the side panel shows besides the member: one of its lines, or an aggregate node. */
type Side = { kind: "line"; other: string } | { kind: "aggregate"; which: Aggregate } | null;

export function GraphView({ hostId, projectId, head, saved, editing, onPick, onOpenRule, onTry }: {
  hostId: string; projectId: string; head: Head; saved: readonly Saved[]; editing: Editing; onPick(version: number): void;
  /** Open a rule in 规则. */
  onOpenRule(id: string): void;
  /** Open 预演 with this member as the sender. */
  onTry(sessionId: string): void;
}) {
  const { t } = useI18n();
  const members = useMembers(hostId, projectId);
  const ids = useMemo(() => members.map((m) => m.id), [members]);
  const looks = useMemberLooks(hostId, ids);
  const director = ids.find((id) => looks.get(id)?.director) ?? null;
  const kept = useLayout(hostId, projectId);
  const [selected, setSelected] = useState<string | null>(null);
  const [way, setWay] = useState<Way>("out");
  const [filter, setFilter] = useState<string>(DEFAULT_FILTER);
  const [compare, setCompare] = useState<Compare>("shown");
  const [shape, setShapeState] = useState<"graph" | "list">("graph");
  const [side, setSide] = useState<Side>(null);
  const [connect, setConnect] = useState<string | null>(null);
  const [unfold, setUnfold] = useState(false);
  const [search, setSearch] = useState("");
  const shapeChosen = useRef(false);
  // 连线 is made on the canvas: 列表 leaves it (review r49 P3-5).
  const setShape = (s: "graph" | "list") => { shapeChosen.current = true; setShapeState(s); if (s === "list") setConnect(null); };
  // Many members: open on 列表 (once, until the owner picks).
  const many = ids.length > FOLD;
  useEffect(() => { if (many && !shapeChosen.current) setShapeState("list"); }, [many]);

  const { revision, policy, blocked, draft } = editing;
  const canEdit = blocked === null && !!policy && !!editing.saved;
  const pending = usePending(hostId, projectId, head.seq, true);
  const pendingCounts = pending?.status === "ok" ? pending.value : null;
  const pick = selected !== null && ids.includes(selected) ? selected : null;
  const channels = useMemo(() => channelsOf(filter), [filter]);

  // What the lines answer: turning the loadout off, the draft shown, the version in use, or another saved version.
  const candidate: Candidate | null = !policy || revision === null ? null : compare === "off" ? "disable" : draft ? { draft: draft.policy } : revision === head.active ? "current" : { version: revision };
  const candidateKey = candidate === null ? "" : JSON.stringify(candidate);
  // Lines kept while a new answer is computed only across draft edits of the version shown (not another version, the
  // comparison turned off, another member, way or channel).
  const lines = useLines(hostId, projectId, head, pick, ids, way, channels, filter, candidate, candidateKey, `${compare} v${revision}`);
  const shownLines = lines.status === "ok" ? lines.lines : lines.status === "loading" ? lines.kept : null;
  const left = lines.status === "ok" || lines.status === "loading" ? lines.left : [];

  const edit = (fn: (p: Policy) => Policy) => { if (canEdit && revision !== null) editDraft(hostId, projectId, { base: revision, policy: editing.saved! }, fn); };
  const readOnly = canEdit ? undefined : blocked === "foreign" ? t("work-modes.switch.readOnly") : blocked === "uncertain" ? t("work-modes.edit.blockedUncertain")
    : blocked === "stale" ? t("work-modes.switch.stale") : blocked === "unread" ? t("work-modes.graph.readOnlyUnread") : t("work-modes.loading");
  const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? id;

  const pickState = pick ? memberState(policy, pick, pick === director).state : null;
  const symbolsOf = (id: string): NodeSymbol[] => {
    const look = looks.get(id);
    const line = shownLines?.get(id);
    // 被构筑拒绝 is about the selected member's line to it: when the selected member's own isolation refuses every line,
    // its node says so and the others do not repeat it (review r49 P3-4 / g3c).
    const blocked = !!line && refusedByLoadout(line.worst) && pickState !== "isolation";
    return nodeSymbols({ state: memberState(policy, id, !!look?.director).state, paused: !!look?.paused, pending: pendingCounts?.counts[id] ?? null, blocked });
  };
  // What keeps a member out of the fold never depends on the selection's answers (review r49 P3-6: the ring would
  // move as answers arrive): the loadout's state, paused, waiting items.
  const steadySymbols = (id: string): boolean => nodeSymbols({ state: memberState(policy, id, id === director).state, paused: !!looks.get(id)?.paused, pending: pendingCounts?.counts[id] ?? null, blocked: false }).length > 0;
  // Past FOLD: the members drawn on their own are those the loadout or the owner's attention names; the rest fold.
  const query = search.trim().toLowerCase();
  const matches = (m: Member) => !!query && (m.name.toLowerCase().includes(query) || m.id.toLowerCase().includes(query));
  const keep = new Set<string>(ids.filter((id) => {
    if (id === director || id === pick || id === connect || (side?.kind === "line" && side.other === id)) return true;
    if (memberState(policy, id, id === director).state || (policy && memberRules(policy, head.scope.host, id).length)) return true;
    if (policy?.rules.some((r) => r.id === `node.${id}.receive`)) return true;
    return steadySymbols(id) || matches(members.find((m) => m.id === id)!);
  }));
  const { shown, folded } = foldMembers(ids, keep, unfold);
  const shownMembers = members.filter((m) => shown.includes(m.id));
  const spots = useMemo(() => placed(shown, director, kept), [shown.join("\n"), director, kept]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = (id: string | null) => { setSelected(id); setSide(null); };
  const resetLayout = () => {
    const before = layoutOf(hostId, projectId);
    setLayout(hostId, projectId, undefined);
    offerUndo(t("work-modes.graph.arranged"), () => setLayout(hostId, projectId, before));
  };
  /** A rule for one pair, in the draft, with 撤销; `focus`: show its line (连线 from the member's panel or handle). */
  const createPair = (from: string, to: string, focus: boolean) => {
    if (!canEdit || !policy) return;
    const rule = pairRule(policy, head.scope.host, from, to, t("work-modes.graph.pairName", { from: nameOf(from), to: nameOf(to) }), channels);
    edit((p) => putRule(p, rule));
    offerUndo(t("work-modes.graph.pairCreated", { name: rule.name }), () => edit((p) => dropRule(p, rule.id)));
    setConnect(null);
    if (focus) { setSelected(from); setWay("out"); setSide({ kind: "line", other: to }); }
  };
  const findMember = () => { const m = members.find(matches); if (m) select(m.id); };
  const channelOptions = [
    ...(Object.keys(WORK_MODE_CHANNEL_FAMILIES) as ChannelFamily[]).map((f) => ({ value: `family:${f}`, label: t("work-modes.graph.family", { family: t(FAMILY_KEY[f]) }), group: t("work-modes.graph.families") })),
    ...(Object.keys(WORK_MODE_CHANNEL_FAMILIES) as ChannelFamily[]).flatMap((f) => WORK_MODE_CHANNEL_FAMILIES[f].map((c) => ({ value: `channel:${c}`, label: t(CHANNEL_KEY[c]), group: t(FAMILY_KEY[f]) }))),
  ];
  const compared = !candidate ? "" : compare === "off" ? t("work-modes.graph.against.off") : draft ? t("work-modes.graph.against.draft") : candidate === "current" ? t("work-modes.graph.against.current") : t("work-modes.graph.against.version", { version: revision ?? 0 });

  if (revision === null) return <p className="text-ui text-subtle">{t("work-modes.rules.none")}</p>;
  if (!members.length) return <p className="text-ui text-subtle">{t("work-modes.edit.noMembers")}</p>;
  const panel = side?.kind === "aggregate" ? (
    <AggregateInspector which={side.which} member={pick ? { name: nameOf(pick) } : null} refused={aggregateRefused(pickState)} policy={policy} onOpenRule={onOpenRule} onBack={() => setSide(null)} />
  ) : pick && side?.kind === "line" ? (
    <LineInspector
      head={head} filter={filter} policy={policy} readOnly={readOnly} line={shownLines?.get(side.other)} director={director}
      from={{ id: way === "out" ? pick : side.other, name: nameOf(way === "out" ? pick : side.other) }} to={{ id: way === "out" ? side.other : pick, name: nameOf(way === "out" ? side.other : pick) }}
      onRule={(rule: Rule) => edit((p) => putRule(p, rule))} onCreate={() => createPair(way === "out" ? pick : side.other, way === "out" ? side.other : pick, false)}
      onOpenRule={onOpenRule} onBack={() => setSide(null)}
    />
  ) : pick ? (
    <MemberInspector
      head={head} id={pick} name={nameOf(pick)} look={looks.get(pick)} policy={policy} symbols={symbolsOf(pick)}
      pending={pendingCounts?.counts[pick] ?? null} more={!!pendingCounts?.more} readOnly={readOnly}
      onState={(state) => edit((p) => setNodeState(p, { session: pick }, state))} onChange={(next) => edit(() => next)} onOpenRule={onOpenRule} onTry={() => onTry(pick)}
      onConnect={() => setConnect(pick)}
    />
  ) : <p className="text-meta text-muted" data-work-mode-graph-pick="">{t("work-modes.graph.pickHint")}</p>;

  return (
    <div className="flex min-w-0 flex-col gap-3" data-work-mode-graph={canEdit ? "edit" : "read"}>
      <PageToolbar align="start">
        <VersionPick hostId={hostId} projectId={projectId} head={head} saved={saved} revision={revision} policyId={policy?.id} onPick={onPick} />
        <Segmented<Way> value={way} label={t("work-modes.graph.way")} options={[{ value: "out", label: t("work-modes.graph.way.out") }, { value: "in", label: t("work-modes.graph.way.in") }]} onChange={(w) => { setWay(w); setSide(null); }} />
        <Select<string> size="sm" value={filter} label={t("work-modes.graph.channel")} options={channelOptions} onChange={setFilter} data-work-mode-graph-channel="" />
        <Select<Compare> size="sm" value={compare} label={t("work-modes.graph.compare")} options={[{ value: "shown", label: t("work-modes.graph.compare.shown") }, { value: "off", label: t("work-modes.graph.compare.off") }]} onChange={setCompare} data-work-mode-graph-compare="" />
        <Segmented<"graph" | "list"> value={shape} label={t("work-modes.graph.shape")} options={[{ value: "graph", label: t("work-modes.graph.shape.graph") }, { value: "list", label: t("work-modes.graph.shape.list") }]} onChange={setShape} />
        {many && (
          <span data-work-mode-graph-search="">
            <TextInput search value={search} onChange={setSearch} width="w-44" label={t("work-modes.graph.search")} placeholder={t("work-modes.graph.search")} onKeyDown={(e) => { if (e.key === "Enter") findMember(); }} />
          </span>
        )}
        {shape === "graph" && many && unfold && <Button size="sm" variant="ghost" onClick={() => setUnfold(false)} data-work-mode-graph-fold="">{t("work-modes.graph.fold")}</Button>}
        {shape === "graph" && (
          <ReasonButton className={btn({ variant: "ghost", size: "sm" })} reason={kept ? null : t("work-modes.graph.arrangeNone")} onClick={resetLayout} data-work-mode-graph-arrange="">
            {t("work-modes.graph.arrange")}
          </ReasonButton>
        )}
      </PageToolbar>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-muted">
        {compared && <span data-work-mode-graph-against="">{compared}</span>}
        {lines.status === "loading" && <span>{t("work-modes.graph.computing")}</span>}
        {lines.status === "error" && <span className="text-warn-text" role="status">{t("work-modes.graph.failed", { message: workModesErrorText(t, lines.message, lines.code) })}</span>}
        {left.length > 0 && <span className="text-warn-text" data-work-mode-graph-left="">{t("work-modes.graph.left", { count: left.length })}</span>}
        {pending?.status === "error" && <span className="text-warn-text" data-work-mode-pending-error={pending.code}>{t("work-modes.graph.pendingFailed", { code: pending.code })}</span>}
      </div>
      {connect && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-ctl bg-accent-soft px-3 py-1.5 text-ui" data-work-mode-connecting={connect}>
          <span className="min-w-0 flex-1">{t("work-modes.graph.connecting", { name: nameOf(connect), channels: filterText(t, filter) })}</span>
          <Button size="sm" variant="ghost" onClick={() => setConnect(null)} data-work-mode-connect-cancel="">{t("work-modes.confirm.cancel")}</Button>
        </div>
      )}
      <Split
        kind="graph"
        label={t("work-modes.graph.inspector")}
        main={shape === "graph"
          ? (
            <Canvas
              hostId={hostId} projectId={projectId} members={shownMembers} folded={folded} looks={looks} spots={spots} selected={pick} lines={shownLines} way={way} filter={filter}
              policy={policy} pending={pendingCounts?.counts ?? null} symbolsOf={symbolsOf} pickState={pickState} side={side} connect={connect} canConnect={canEdit}
              onSelect={(id) => {
                if (connect) { if (id && id !== connect) createPair(connect, id, true); return; }
                select(id === pick ? null : id);
              }}
              onClear={() => { setConnect(null); select(null); }}
              onLine={(other) => setSide({ kind: "line", other })}
              onAggregate={(which) => setSide({ kind: "aggregate", which })}
              onUnfold={() => setUnfold(true)}
              onConnect={(id) => setConnect(id)}
            />
          )
          : <MemberList members={query ? members.filter(matches) : members} looks={looks} selected={pick} onSelect={select} lines={shownLines} policy={policy} pending={pendingCounts?.counts ?? null} symbolsOf={symbolsOf} way={way} onLine={(other) => setSide({ kind: "line", other })} />}
        side={panel}
        focus={pick === null ? null : side === null ? `m:${pick}` : side.kind === "line" ? `l:${side.other}` : `a:${side.which}`}
      />
      <Legend />
    </div>
  );
}

/** What a set of lines answers: the member, the way, the channel and the version asked (a draft's edits keep it). */
const ofLines = (selected: string, way: Way, filter: string, keepKey: string) => [selected, way, filter, keepKey].join(" ");

/** Ask the host for the selected member's lines (the latest ask wins; any change of input asks again). */
function useLines(hostId: string, projectId: string, head: Head, selected: string | null, ids: readonly string[], way: Way, channels: readonly Channel[], filter: string, candidate: Candidate | null, candidateKey: string, keepKey: string): Lines {
  const [lines, setLines] = useState<Lines>({ status: "idle" });
  const seq = useRef(0);
  const idsKey = ids.join("\n");
  useEffect(() => {
    const mine = ++seq.current;
    if (!selected || !candidate || !channels.length) { setLines({ status: "idle" }); return; }
    const of = ofLines(selected, way, filter, keepKey);
    const { samples, left } = edgeSamples(selected, ids, way, channels, head.scope.host);
    setLines((cur) => ({ status: "loading", of, left, kept: cur.status !== "ok" && cur.status !== "loading" ? null : cur.of !== of ? null : cur.status === "ok" ? cur.lines : cur.kept }));
    // A draft being typed into settles first.
    const timer = setTimeout(() => {
      void preview(hostId, projectId, candidate, samples).then((r) => {
        if (seq.current !== mine) return;
        setLines(r.ok ? { status: "ok", of, left, lines: linesOf(r.value.results, candidate, channels) } : { status: "error", code: r.code, message: r.message });
      });
    }, 200);
    return () => clearTimeout(timer);
    // The head's fence: a change elsewhere asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostId, projectId, selected, idsKey, way, filter, candidateKey, head.revision, head.roster, head.directorEpoch, head.scope.host]);
  // Never another member's, way's, channel's or version's lines, whatever the order of renders and effects.
  const of = selected ? ofLines(selected, way, filter, keepKey) : "";
  return (lines.status === "ok" || lines.status === "loading") && lines.of !== of ? { status: "idle" } : lines;
}

function useSize(ref: RefObject<HTMLElement | null>): { w: number; h: number } {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => { const r = el.getBoundingClientRect(); setSize((s) => (s.w === r.width && s.h === r.height ? s : { w: r.width, h: r.height })); };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const o = sharedResizeObserver(measure); o.observe(el);
    return () => o.disconnect();
  }, [ref]);
  return size;
}

/** One drawn line: its ends, look, and what a click on it picks. */
interface Drawn { key: string; a: Spot; b: Spot; tone: EdgeTone; dash: "solid" | "dashed" | "dotted"; words: string | null; tip?: string; heavy: boolean; picked: boolean; onPick?(): void }

function Canvas({ hostId, projectId, members, folded, looks, spots, selected, lines, way, filter, policy, pending, symbolsOf, pickState, side, connect, canConnect, onSelect, onClear, onLine, onAggregate, onUnfold, onConnect }: {
  hostId: string; projectId: string; members: readonly Member[]; folded: readonly string[]; looks: Map<string, MemberLook>; spots: Record<string, Spot>;
  selected: string | null; lines: Map<string, Line> | null; way: Way; filter: string; policy: Policy | null;
  pending: Record<string, number> | null; symbolsOf(id: string): NodeSymbol[]; pickState: NodeState | null; side: Side; connect: string | null; canConnect: boolean;
  onSelect(id: string | null): void; onClear(): void; onLine(other: string): void; onAggregate(which: Aggregate): void; onUnfold(): void; onConnect(id: string): void;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const marker = `wm-arrow${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
  const { w, h } = useSize(ref);
  const [moving, setMoving] = useState<{ id: string; spot: Spot } | null>(null);
  const drag = useRef<{ id: string; x: number; y: number; from: Spot; moved: boolean } | null>(null);
  const swallow = useRef(false);
  const at = (id: string): Spot => (moving?.id === id ? moving.spot : spots[id]!);
  const px = (s: Spot) => ({ x: s.x * w, y: s.y * h });

  const down = (e: ReactPointerEvent<HTMLElement>, id: string) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { id, x: e.clientX, y: e.clientY, from: spots[id]!, moved: false };
  };
  const move = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || !w || !h) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < DRAG) return;
    d.moved = true;
    setMoving({ id: d.id, spot: clampSpot({ x: d.from.x + dx / w, y: d.from.y + dy / h }) });
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved && moving) {
      moveSpot(hostId, projectId, d.id, moving.spot);
      swallow.current = true;
    }
    setMoving(null);
  };
  const key = (e: KeyboardEvent<HTMLElement>, id: string) => {
    const delta: Record<string, [number, number]> = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] };
    const d = delta[e.key];
    if (d) {
      e.preventDefault();
      const s = spots[id]!;
      moveSpot(hostId, projectId, id, { x: s.x + d[0], y: s.y + d[1] });
    } else if (e.key === "Escape" && (selected || connect)) {
      e.preventDefault();
      onClear();
    }
  };

  const from = selected && spots[selected] ? at(selected) : null;
  const drawn: Drawn[] = [];
  if (from && lines) {
    for (const line of lines.values()) {
      if (!spots[line.other]) continue;
      const e = line.worst;
      drawn.push({
        key: line.other, a: way === "out" ? from : at(line.other), b: way === "out" ? at(line.other) : from, tone: e.tone, dash: e.dash, heavy: line.changed,
        words: e.tone !== "ok" || line.changed || lines.size <= FEW ? lineWords(t, line, filter) : null,
        tip: [...perChannelWords(t, line), ...(line.rules.length ? [t("work-modes.graph.hits", { rules: ruleNames(t, policy, line.rules) })] : [])].join("\n"),
        picked: side?.kind === "line" && side.other === line.other, onPick: () => onLine(line.other),
      });
    }
    // The folded members as one line: the weightiest of their answers, 待确认 for any without one (review r49 G3b P2-1).
    const f = foldedLine(folded, lines);
    if (f) drawn.push({ key: "\u0000folded", a: way === "out" ? from : FOLDED_SPOT, b: way === "out" ? FOLDED_SPOT : from, tone: f.tone, dash: FOLD_DASH[f.tone], heavy: false, picked: false, words: foldedWords(t, f), onPick: undefined });
  }
  // 其他项目 / 远端主机: only the selected member's isolation decides them (no sample can be asked).
  if (from && aggregateRefused(pickState)) {
    for (const which of AGGREGATES) drawn.push({ key: `\u0000${which}`, a: way === "out" ? from : AGGREGATE_SPOT[which], b: way === "out" ? AGGREGATE_SPOT[which] : from, tone: "danger", dash: "dotted", heavy: false, picked: side?.kind === "aggregate" && side.which === which, words: t("work-modes.graph.agg.lineWords"), onPick: () => onAggregate(which) });
  }
  // The weightiest and the picked line's words placed first; the others move along their lines to stay clear.
  const labelled = drawn.filter((d) => d.words).sort((x, y) => Number(y.picked) - Number(x.picked) || toneRank(y.tone) - toneRank(x.tone));
  const spotsOfLabels = placeLabels(labelled.map((d) => ({ key: d.key, a: px(d.a), b: px(d.b), width: labelWidth(d.words!) })), GAP);
  const ends = (d: Drawn) => {
    const a = px(d.a), b = px(d.b);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < GAP * 2 + 4) return null;
    const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
    return { x1: a.x + ux * GAP, y1: a.y + uy * GAP, x2: b.x - ux * GAP, y2: b.y - uy * GAP };
  };
  return (
    <div
      ref={ref}
      className={`relative h-[30rem] min-w-0 overflow-hidden rounded-card border border-border bg-surface ${connect ? "cursor-crosshair" : ""}`}
      data-work-mode-canvas=""
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClear(); }}
    >
      {w > 0 && drawn.length > 0 && (
        <svg className="pointer-events-none absolute inset-0" width={w} height={h} aria-hidden data-work-mode-lines="">
          <defs>
            {(["ok", "warn", "danger", "muted"] as const).map((tone) => (
              <marker key={tone} id={`${marker}-${tone}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" style={{ fill: TONE_STROKE[tone] }} />
              </marker>
            ))}
          </defs>
          {drawn.map((d) => {
            const p = ends(d);
            if (!p) return null;
            return (
              <g key={d.key}>
                <line {...p} style={{ stroke: TONE_STROKE[d.tone] }} strokeWidth={d.picked ? 3.25 : d.heavy ? 2.75 : 1.75} strokeDasharray={DASH_ARRAY[d.dash]} markerEnd={`url(#${marker}-${d.tone})`} data-work-mode-line={d.key.replace("\u0000", "")} data-tone={d.tone} data-changed={d.heavy ? "" : undefined} />
                {/* A wide, unseen stroke to pick the line by. */}
                {d.onPick && <line {...p} stroke="transparent" strokeWidth={12} style={{ pointerEvents: "stroke", cursor: "pointer" }} onClick={d.onPick} />}
              </g>
            );
          })}
        </svg>
      )}
      {w > 0 && folded.length > 0 && (
        <GroupNode at={px(FOLDED_SPOT)} icon="expand" label={t("work-modes.graph.folded", { count: folded.length })} sub={t("work-modes.graph.unfold")} onClick={onUnfold} attr={{ "data-work-mode-folded": String(folded.length) }} />
      )}
      {w > 0 && AGGREGATES.map((which) => (
        <GroupNode key={which} at={px(AGGREGATE_SPOT[which])} icon={which === "remote" ? "allHosts" : "project"} label={t(AGGREGATE_KEY[which])} sub={t("work-modes.graph.agg.sub")} onClick={() => onAggregate(which)} attr={{ "data-work-mode-aggregate": which }} />
      ))}
      {w > 0 && members.map((m) => {
        const s = px(at(m.id));
        const look = looks.get(m.id);
        const symbols = symbolsOf(m.id);
        const words = nodeWords(t, policy, m.id, !!look?.director, symbols, pending?.[m.id] ?? null);
        return (
          <div key={m.id} className="absolute flex w-32 -translate-x-1/2 flex-col items-center" style={{ left: s.x, top: s.y - AVATAR / 2 }}>
            <button
              type="button"
              className={`relative touch-none rounded-full outline-offset-4 ${selected === m.id || connect === m.id ? "outline-2 outline-accent" : ""} ${connect ? "cursor-crosshair" : moving?.id === m.id ? "cursor-grabbing" : "cursor-grab"}`}
              aria-pressed={selected === m.id}
              aria-label={nodeLabel(t, m.name, look, words)}
              data-tip={connect ? (connect === m.id ? t("work-modes.graph.connectSelf") : t("work-modes.graph.connectTo", { name: m.name })) : t("work-modes.graph.nodeTip")}
              data-work-mode-graph-node={m.id}
              onPointerDown={(e) => { if (!connect) down(e, m.id); }}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={() => { drag.current = null; setMoving(null); }}
              onClick={() => { if (swallow.current) { swallow.current = false; return; } onSelect(m.id); }}
              onKeyDown={(e) => key(e, m.id)}
            >
              <MemberFace id={m.id} name={m.name} look={look} size={AVATAR} />
              {symbols[0] && <SymbolMark symbol={symbols[0]} />}
            </button>
            {/* 连线's handle on the selected member, apart from the avatar that drags. */}
            {selected === m.id && !connect && canConnect && (
              <button
                type="button"
                className="absolute top-2.5 left-[calc(50%+26px)] flex size-5 items-center justify-center rounded-full border border-border bg-raised text-accent hover:bg-hover"
                aria-label={t("work-modes.graph.connect")} data-tip={t("work-modes.graph.connect")} onClick={() => onConnect(m.id)} data-work-mode-connect-handle={m.id}
              >
                <Icon name="linked" size="xs" />
              </button>
            )}
            <span className="mt-1 max-w-full truncate text-meta font-medium">{m.name}</span>
            <span className="max-w-full truncate text-caption text-muted" data-work-mode-node-words={m.id}>{words}</span>
          </div>
        );
      })}
      {/* The lines' words, over the avatars so a short line's words stay readable (the member can be dragged away). */}
      {w > 0 && labelled.map((d) => {
        const p = spotsOfLabels.get(d.key)!;
        const cls = `absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border bg-raised px-1.5 text-caption whitespace-nowrap ${d.picked ? "border-accent" : "border-border"} ${TONE_TEXT[d.tone]}`;
        const attr = { "data-work-mode-line-label": d.key.replace("\u0000", ""), "data-tip": d.tip || undefined };
        return d.onPick
          ? <button key={d.key} type="button" className={cls} style={{ left: p.x, top: p.y }} onClick={d.onPick} {...attr}>{d.words}</button>
          : <span key={d.key} className={cls} style={{ left: p.x, top: p.y }} {...attr}>{d.words}</span>;
      })}
    </div>
  );
}

/** A node that stands for several (the folded members, 其他项目, 远端主机): a dashed box, not draggable. */
function GroupNode({ at, icon, label, sub, onClick, attr }: { at: Spot; icon: IconName; label: string; sub: string; onClick(): void; attr: Record<string, string> }) {
  return (
    <div className="absolute flex w-24 -translate-x-1/2 flex-col items-center" style={{ left: at.x, top: at.y - AVATAR / 2 }}>
      <button type="button" className="flex size-10 items-center justify-center rounded-ctl border border-dashed border-border bg-raised text-muted hover:bg-hover" onClick={onClick} aria-label={`${label} · ${sub}`} {...attr}>
        <Icon name={icon} size="sm" />
      </button>
      <span className="mt-1 max-w-full truncate text-meta text-muted">{label}</span>
      <span className="max-w-full truncate text-caption text-subtle">{sub}</span>
    </div>
  );
}

/** 列表: the same members, lines and states in rows (every member and line reachable by keyboard). */
function MemberList({ members, looks, selected, onSelect, lines, policy, pending, symbolsOf, way, onLine }: {
  members: readonly Member[]; looks: Map<string, MemberLook>; selected: string | null; onSelect(id: string | null): void;
  lines: Map<string, Line> | null; policy: Policy | null; pending: Record<string, number> | null; symbolsOf(id: string): NodeSymbol[]; way: Way; onLine(other: string): void;
}) {
  const { t } = useI18n();
  const sel = selected ? members.find((m) => m.id === selected) : undefined;
  return (
    <table className="w-full border-collapse text-ui" data-work-mode-graph-list="">
      <thead>
        <tr className="text-left text-caption text-subtle">
          <th className="border-b border-border px-2 py-1.5 font-semibold">{t("work-modes.edit.member")}</th>
          <th className="border-b border-border px-2 py-1.5 font-semibold">{t("work-modes.edit.state")}</th>
          <th className="border-b border-border px-2 py-1.5 font-semibold">{sel ? t(way === "out" ? "work-modes.graph.list.fromPicked" : "work-modes.graph.list.toPicked", { name: sel.name }) : t("work-modes.graph.list.line")}</th>
        </tr>
      </thead>
      <tbody>
        {members.map((m) => {
          const look = looks.get(m.id);
          const symbols = symbolsOf(m.id);
          const line = lines?.get(m.id);
          return (
            <tr key={m.id} className={`border-b border-border align-middle ${selected === m.id ? "bg-selected" : ""}`} data-work-mode-graph-row={m.id}>
              <td className="px-2 py-1.5">
                <button type="button" className="inline-flex items-center gap-2 text-left" aria-pressed={selected === m.id} onClick={() => onSelect(selected === m.id ? null : m.id)}>
                  <span className="relative"><MemberFace id={m.id} name={m.name} look={look} size={LIST_AVATAR} /></span>
                  <span className="font-medium">{m.name}</span>
                </button>
              </td>
              <td className="px-2 py-1.5 text-meta">
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  {symbols.map((s) => <SymbolIcon key={s} symbol={s} />)}
                  {nodeWords(t, policy, m.id, !!look?.director, symbols, pending?.[m.id] ?? null)}
                </span>
              </td>
              <td className={`px-2 py-1.5 text-meta ${line ? TONE_TEXT[line.worst.tone] : "text-subtle"}`}>
                {line ? <button type="button" className="text-left hover:underline" onClick={() => onLine(m.id)} data-work-mode-row-line={m.id}>{lineWords(t, line, null)}</button> : m.id === selected ? "" : "—"}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Legend() {
  const { t } = useI18n();
  const items: [EdgeTone, "solid" | "dashed" | "dotted", MessageKey][] = [
    ["ok", "solid", "work-modes.graph.legend.ok"], ["warn", "dashed", "work-modes.graph.legend.warn"], ["danger", "dotted", "work-modes.graph.legend.danger"], ["muted", "dashed", "work-modes.graph.legend.muted"],
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted" data-work-mode-legend="">
      {items.map(([tone, dash, key]) => (
        <span key={tone} className="inline-flex items-center gap-1.5">
          <svg width="22" height="6" aria-hidden><line x1="1" y1="3" x2="21" y2="3" style={{ stroke: TONE_STROKE[tone] }} strokeWidth={1.75} strokeDasharray={DASH_ARRAY[dash]} /></svg>
          {t(key)}
        </span>
      ))}
      <span className="inline-flex items-center gap-1.5">
        <svg width="22" height="6" aria-hidden><line x1="1" y1="3" x2="21" y2="3" style={{ stroke: "var(--color-muted)" }} strokeWidth={2.75} /></svg>
        {t("work-modes.graph.legend.changed")}
      </span>
      {(["isolation", "externalIsolation", "paused", "pending", "blocked", "focus"] as const).map((s) => (
        <span key={s} className="inline-flex items-center gap-1" data-work-mode-legend-symbol={s}><Icon name={SYMBOL_ICON[s]} size="xs" className={SYMBOL_TONE[s] === "danger" ? "text-danger-text" : "text-warn-text"} />{t(SYMBOL_KEY[s])}</span>
      ))}
      <span>{t("work-modes.graph.legend.source")}</span>
    </div>
  );
}

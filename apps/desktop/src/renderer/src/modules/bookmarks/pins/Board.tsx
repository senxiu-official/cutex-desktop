// 备忘 · 要处理: list, shared by the side card, the desktop widget and the conversation's tool strip: open pins by kind
// (要你定 → 要你做 → 记一下). One row (owner 2026-12-14, 「丑丑的」; docs/ui/item-with-actions): the title in full up to
// two lines (all of it on hover), the preview as plain selectable text up to two lines with 「展开」 for the whole
// Markdown, the links as one wrapping row of chips, then one line with who · when on the left and 完成 / 不用了 / ⋯ on
// its right (they wrap below on a narrow list). The title opens the memo's detail (Detail.tsx; 2026-11-19: a click no
// longer jumps, the jump's flash read as a stray blue frame); 回到原处 in ⋯ jumps to the turn it was pinned in.
// Resolved pins fold under 「已处理 · N」. `compact` (the widget): title and who · when only, 完成 as an icon.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ICONS } from "@cutex-desktop/ui-icons";
import { Check, ChevronDown, ChevronRight, CornerUpLeft, Pin } from "lucide-react";
import { AgentMarkdownScope } from "../../../components/AgentMarkdownScope";
import { AgentPageLink } from "../../../components/AgentPageLink";
import { btn, IconBtn, REVEAL_ON_FOCUS } from "../../../components/Button";
import { Markdown } from "../../../components/Markdown";
import { CountBadge } from "../../../components/Tag";
import { useI18n, type MessageKey } from "../../../i18n";
import { openMenuFrom, contextMenu, type MenuEntry } from "../../../lib/contextMenu";
import { openInZoneEntry } from "../../../lib/publicZone";
import { resizeObserverFor } from "../../../lib/ownerWindow";
import { RefOpenVia } from "../../../lib/refOpenVia";
import { formatAbsolute, formatWhen, useClock } from "../../../lib/time";
import { KIND_ICON, KIND_TONE, linkText } from "./calls";
import { openByKind, pinResolutionBy, pinRows, resolvedRows, rowKey, type PinRow } from "./model";
import { jumpToPin, openPinDetail, pinRefOpener } from "./open";
import { PinAnswerForm, PinAnswerShown } from "./Answer";
import { usePins } from "./store";
import { answerable, draftKey, focusMark, lockedOf, removePin, reopenPin, resolvePin, useAnswerDrafts } from "./answerDrafts";
import { ReasonButton } from "../../../components/ReasonButton";
import { BatchAnswerBar } from "./BatchAnswer";
import { featuresOf, useApp, type AgentAddress } from "../../../store";
import { hostKey } from "../../../lib/hostKeys";
import { agentIndex } from "../../../lib/agentLook";
import { resolveAgentRef } from "../../../lib/agentLink";
import { openAgentPage } from "../../../lib/agentPage";
import { OWNER_PIN_ANSWERS_FEATURE } from "../../../../../shared/ownerPins";
import { useLongList } from "../../../lib/longList";
import { FilterNone, LongListBar } from "../../../components/LongListBar";

type T = ReturnType<typeof useI18n>["t"];
const pinStateWord = (t: T, state: string): string => t(`bookmarks.memo.state.${state}` as MessageKey);
/**
 * What the board's filter matches on a pin (长列表 C): the words its row shows — a resolved one's state (an open one
 * says none), 「X 上」 for another host's (review baad8760d).
 */
const pinText = (t: T, r: PinRow, otherHost: string | null): (string | null | undefined)[] => {
  const resolvedBy = pinResolutionBy(r.pin);
  return [
    r.pin.title, r.pin.detail, r.pin.resolution, r.pin.agentName ?? r.pin.agentId,
    r.pin.state === "open" ? null : pinStateWord(t, r.pin.state), resolvedBy && t(resolvedBy),
    otherHost && t("bookmarks.memo.otherHost", { host: otherHost }),
  ];
};

type OnOpen = (row: PinRow) => void;
const openDetail: OnOpen = (row) => openPinDetail(row.hostId, row.pin.pinId);

/** The memo's Markdown (preview expanded, link chips): files resolve in its agent's workspace on its host and are never
 *  read by themselves; `cutex:` links bring the memo's host into view first. */
function PinMarkdown({ row, text }: { row: PinRow; text: string }) {
  const { hostId, pin } = row;
  return (
    <RefOpenVia.Provider value={pinRefOpener(hostId, pin)}>
      <AgentMarkdownScope paneId={`owner-pin:${hostId}:${pin.pinId}`} hostId={hostId} sessionId={pin.agentId}><Markdown text={text} compact fileReads="scoped" /></AgentMarkdownScope>
    </RefOpenVia.Provider>
  );
}

/** The links: one chip each (the label, the whole target on hover), wrapping. */
function LinkChips({ row }: { row: PinRow }) {
  const { pin } = row;
  return (
    <div className="flex min-w-0 flex-wrap gap-1" data-owner-pin-links="">
      {pin.links.map((l, i) => (
        <span
          key={`${i}:${l.target}`}
          title={l.target}
          className="inline-flex h-5 max-w-full min-w-0 items-center rounded-chip border border-border bg-surface-2 px-1.5 text-caption/[inherit] hover:bg-hover [&_a]:no-underline [&_p]:my-0 [&_p]:min-w-0 [&_p]:truncate"
          data-owner-pin-link=""
        >
          <PinMarkdown row={row} text={linkText(l)} />
        </span>
      ))}
    </div>
  );
}


/** Whether the two-line preview cuts its text (「展开」 then offers the rest); measured again when the row's width changes. */
function useClipped(text: string | null | undefined) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [on, setOn] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return setOn(false);
    const check = () => setOn(el.scrollHeight > el.clientHeight + 1);
    check();
    const observer = resizeObserverFor(el, check);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [text]);
  return { ref, on };
}

function PinRowView({ row, compact, line, onOpen, batch }: { row: PinRow; compact?: boolean; /** One line: kind, title, when, 完成 (the agent page's 进展 overview). */ line?: boolean; onOpen: OnOpen; batch?: boolean }) {
  const { t, locale } = useI18n();
  const now = useClock();
  const { hostId, pin } = row;
  const focus = useApp((s) => s.hosts?.active ?? "local");
  const hostName = useApp((s) => s.hosts?.hosts?.find((h) => h.id === hostId)?.label ?? hostId);
  const [expanded, setExpanded] = useState(false);
  const clipped = useClipped(expanded ? null : (!compact && pin.state === "open" ? pin.detail : null));
  const open = pin.state === "open";
  const resolvedBy = pinResolutionBy(pin);
  const Icon = KIND_ICON[pin.kind];
  const created = Date.parse(pin.createdAt) / 1000;
  const name = pin.agentName ?? pin.agentId;
  // 完成 / 不用了 on an unanswered decision with options waits for its 撤销 toast (./answerDrafts resolvePin).
  const set = (state: "open" | "done" | "dropped", from?: Element | null) => (state === "open" ? void reopenPin(hostId, pin.pinId) : resolvePin(hostId, pin, state, from));
  // While its answer is being sent, 完成 / 不用了 wait (./answerDrafts).
  const sending = useAnswerDrafts((s) => !!s.inflight[draftKey(hostId, pin.pinId)]);
  const locked = useAnswerDrafts((s) => lockedOf(s, hostId, pin.pinId));
  const lockReason = sending ? t("bookmarks.memo.answer.lockedSending") : locked ? t("bookmarks.memo.answer.lockedPending") : null;
  const menu = (): MenuEntry[] => [
    // 公共区 (owner 2026-12-05): the 备忘's detail pane in the 公共区.
    openInZoneEntry(() => onOpen(row)),
    { label: t("bookmarks.memo.open"), onSelect: () => onOpen(row) },
    { label: t("bookmarks.memo.jump"), onSelect: () => void jumpToPin(hostId, pin) },
    // Who wrote it (owner 2026-12-21): its 「{{agent}}页」, as a click on the author line does (components/AgentPageLink).
    !!resolveAgentRef(agentIndex(useApp.getState()), { id: pin.agentId, hostId }) && { label: t("agentPage.open"), onSelect: () => void openAgentPage(hostId, pin.agentId) },
    "separator",
    open ? { label: t("bookmarks.memo.drop"), disabled: locked, title: lockReason ?? undefined, onSelect: () => set("dropped") } : { label: t("bookmarks.memo.reopen"), disabled: locked, title: lockReason ?? undefined, onSelect: () => set("open") },
    // Not while it is being sent or its 完成 / 不用了 waits; checked again when it runs (removePin).
    { label: t("bookmarks.memo.remove"), danger: true, armed: t("bookmarks.memo.removeArmed"), disabled: locked, title: lockReason ?? undefined, onSelect: () => void removePin(hostId, pin.pinId) },
  ];
  const more = (
    <IconBtn label={t("gutter.more")} size="sm" className={`opacity-0 group-hover:opacity-100 ${REVEAL_ON_FOCUS} [@media(hover:none)]:opacity-100`} onClick={(e) => openMenuFrom(e.currentTarget, menu())}>
      <ICONS.more size={14} />
    </IconBtn>
  );
  const actions = compact ? (
    <span className="flex shrink-0 items-center">
      {open && <IconBtn label={t("bookmarks.memo.done")} size="sm" className="hover:text-ok" onClick={(e) => set("done", e.currentTarget)} disabled={sending} data-owner-pin-done="" data-owner-pin-focus={focusMark(hostId, pin.pinId, "done")}><Check size={14} /></IconBtn>}
      {more}
    </span>
  ) : (
    <span className="ml-auto flex shrink-0 items-center gap-1" data-owner-pin-actions="">
      {more}
      {open ? (
        <>
          <ReasonButton reason={lockReason} className={btn({ size: "sm", variant: "ghost" })} onClick={(e) => set("dropped", e.currentTarget)} data-owner-pin-drop="" data-owner-pin-focus={focusMark(hostId, pin.pinId, "dropped")}>{t("bookmarks.memo.drop")}</ReasonButton>
          <ReasonButton reason={lockReason} className={btn({ size: "sm" })} onClick={(e) => set("done", e.currentTarget)} data-owner-pin-done="" data-owner-pin-focus={focusMark(hostId, pin.pinId, "done")}><Check size={12} aria-hidden />{t("bookmarks.memo.done")}</ReasonButton>
        </>
      ) : (
        <ReasonButton reason={lockReason} className={btn({ size: "sm", variant: "ghost" })} onClick={() => set("open")} data-owner-pin-reopen=""><CornerUpLeft size={12} aria-hidden />{t("bookmarks.memo.reopen")}</ReasonButton>
      )}
    </span>
  );
  const detail = !compact && open ? pin.detail : null;
  const kindLabel = t(`bookmarks.memo.kind.${pin.kind}` as MessageKey);
  if (line) {
    return (
      <div className="group flex min-w-0 items-center gap-2 rounded-lg px-2 py-1 hover:bg-hover/50" onContextMenu={contextMenu(menu)} data-owner-pin={pin.pinId} data-owner-pin-line="">
        <Icon size={14} className={`shrink-0 ${open ? KIND_TONE[pin.kind] : "text-subtle opacity-60"}`} aria-label={kindLabel} />
        <button type="button" className="min-w-0 flex-1 truncate text-left text-ui/snug hover:underline hover:decoration-subtle/60" onClick={() => onOpen(row)} title={pin.title} data-owner-pin-open="">{pin.title}</button>
        <span className="shrink-0 whitespace-nowrap text-caption/[inherit] text-subtle" title={Number.isFinite(created) ? formatAbsolute(created) : undefined}>{Number.isFinite(created) ? formatWhen(created, now, locale) : ""}</span>
        {actions}
      </div>
    );
  }
  return (
    <div className="group flex min-w-0 items-start gap-2 rounded-lg px-2 py-2 hover:bg-hover/50" onContextMenu={contextMenu(menu)} data-owner-pin={pin.pinId}>
      <Icon size={14} className={`mt-[3px] shrink-0 ${open ? KIND_TONE[pin.kind] : "text-subtle opacity-60"}`} aria-label={kindLabel} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <button
          type="button"
          className={`line-clamp-2 text-left text-ui/snug font-medium break-words hover:underline hover:decoration-subtle/60 ${open ? "text-foreground" : "text-subtle line-through decoration-subtle/50"}`}
          onClick={() => onOpen(row)}
          title={pin.title}
          data-owner-pin-open=""
        >
          {pin.title}
        </button>
        {detail && (expanded ? (
          <div className="wrap-all min-w-0 text-xs break-words text-muted select-text [&_p]:my-1" data-owner-pin-preview-full="">
            <PinMarkdown row={row} text={detail} />
          </div>
        ) : (
          <p ref={clipped.ref} className="line-clamp-2 cursor-text text-xs break-words whitespace-pre-wrap text-muted select-text" data-owner-pin-preview="">{detail}</p>
        ))}
        {detail && (expanded || clipped.on) && (
          <button type="button" className="-mt-0.5 flex w-fit items-center gap-0.5 rounded text-caption/[inherit] text-subtle hover:text-foreground" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} data-owner-pin-expand="">
            {expanded ? <ChevronDown size={12} aria-hidden /> : <ChevronRight size={12} aria-hidden />}
            {t(expanded ? "bookmarks.memo.collapse" : "bookmarks.memo.expand")}
          </button>
        )}
        {!compact && <PinAnswerForm hostId={hostId} pin={pin} inline batch={batch} />}
        {!compact && <PinAnswerShown pin={pin} />}
        {!open && pin.resolution && !compact && <span className="line-clamp-2 text-caption/[inherit] text-subtle select-text">「{pin.resolution}」</span>}
        {!compact && open && pin.links.length > 0 && <LinkChips row={row} />}
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="flex min-w-[7rem] flex-1 items-center gap-1 text-caption/[inherit] text-subtle" data-owner-pin-meta="">
            <AgentPageLink id={pin.agentId} name={name} hostId={hostId} />
            {hostId !== focus && <span className="shrink-0">· {t("bookmarks.memo.otherHost", { host: hostName })}</span>}
            <span className="shrink-0 whitespace-nowrap" title={Number.isFinite(created) ? formatAbsolute(created) : undefined}>· {Number.isFinite(created) ? formatWhen(created, now, locale) : ""}</span>
            {!open && <span className="shrink-0 whitespace-nowrap">· {pinStateWord(t, pin.state)}{resolvedBy && ` (${t(resolvedBy)})`}</span>}
          </span>
          {actions}
        </div>
      </div>
    </div>
  );
}

/** The board: `agent` limits it to one agent on one host; `max` caps the open rows (the widget); `compact` hides details and links. */
/** `onOpen`: the card shows the detail in place; elsewhere it opens in the 备忘 card. `headings` false: no kind headings (the host shows the kinds itself, 智能体动态). */
export function PinBoard({ agent, max, compact, line, showResolved = true, headings = true, onOpen = openDetail, more }: { agent?: AgentAddress | null; max?: number; compact?: boolean; /** One line per row (implies `compact`). */ line?: boolean; showResolved?: boolean; headings?: boolean; onOpen?: OnOpen; /** The line under a capped board (default: a quiet 「还有 N 条」). */ more?: (n: number) => ReactNode }) {
  const dense = !!compact || !!line;
  const { t } = useI18n();
  const byHost = usePins((s) => s.byHost);
  const resolving = useAnswerDrafts((s) => s.resolving);
  // Without the 已处理 fold (智能体动态) the board is its open pins: the filter's threshold and matches count those only.
  const all = useMemo(() => pinRows(byHost, agent).filter((r) => !resolving[draftKey(r.hostId, r.pin.pinId)] && (showResolved || r.pin.state === "open")), [byHost, agent, resolving, showResolved]);
  // 长列表 C (docs/ui/long-list.md): the full board (not the capped widget) gets a filter once long; order unchanged.
  const filterable = !dense && max === undefined;
  const hosts = useApp((s) => s.hosts);
  const otherHost = (hostId: string) => (hostId === (hosts?.active ?? "local") ? null : (hosts?.hosts?.find((x) => x.id === hostId)?.label ?? hostId));
  const list = useLongList(all, { page: Infinity, text: (r) => pinText(t, r, otherHost(r.hostId)) });
  const rows = filterable ? list.matched : all;
  // Hosts that take answers (r336 owner-pin-answers), as one string so the selector stays stable.
  const answerHosts = useApp((s) => Object.keys(byHost).filter((h) => featuresOf(s, h).has(OWNER_PIN_ANSWERS_FEATURE)).join("\n"));
  const groups = useMemo(() => openByKind(rows), [rows]);
  // In the order shown (the 要你定 group), so 「发送 N 条回答」 sends top to bottom.
  const toAnswer = useMemo(() => {
    const on = new Set(answerHosts.split("\n"));
    return (groups.find((g) => g.kind === "decide")?.rows ?? []).filter((r) => on.has(r.hostId) && answerable(r.pin));
  }, [groups, answerHosts]);
  // The same over the whole board, whatever the filter shows: a batch's result counts its refusals there (review
  // ebc9fe134), so a query that hides a refused pin does not turn 「1 条成功、1 条失败」 into 「已发送 1 条」.
  const answerKeys = useMemo(() => {
    const on = new Set(answerHosts.split("\n"));
    return all.filter((r) => r.pin.kind === "decide" && r.pin.state === "open" && on.has(r.hostId) && answerable(r.pin)).map((r) => draftKey(r.hostId, r.pin.pinId));
  }, [all, answerHosts]);
  // Several to answer: the rows keep their choices and one 「发送 N 条回答」 sends them (./BatchAnswer). After this list's
  // batch had refusals the bar stays (its summary, and one 发送 for the rest) even with one pin left; another list's
  // batch does not count.
  const scope = agent ? hostKey(agent.hostId, agent.sessionId) : "";
  const failedHere = useAnswerDrafts((s) => !!s.batch && !s.batch.running && s.batch.scope === scope && s.batch.failed.some((k) => toAnswer.some((r) => draftKey(r.hostId, r.pin.pinId) === k)));
  const batch = !dense && (toAnswer.length > 1 || (failedHere && toAnswer.length > 0));
  const resolved = useMemo(() => resolvedRows(rows), [rows]);
  const [showDoneState, setShowDone] = useState(false);
  // Under a query the resolved matches show without opening the fold; it can still be closed, and clearing the query
  // brings back how it was.
  const searching = filterable && !!list.query.trim();
  const [searchFold, setSearchFold] = useState<boolean | null>(null);
  useEffect(() => { if (!searching) setSearchFold(null); }, [searching]);
  const showDone = searching ? (searchFold ?? true) : showDoneState;
  let budget = max ?? Infinity;
  let hidden = 0;
  const empty = (
    <div className="flex flex-col items-center gap-1.5 px-4 py-6 text-center" data-owner-pins-empty="">
      <Pin size={20} className="text-subtle" aria-hidden />
      <p className="text-xs text-muted">{t(agent ? "bookmarks.memo.agentEmpty" : "bookmarks.memo.empty", { board: t("bookmarks.memo.title") })}</p>
      {!agent && <p className="text-caption/[inherit] text-subtle">{t("bookmarks.memo.emptyHint", { board: t("bookmarks.memo.title") })}</p>}
    </div>
  );
  if (!(filterable && list.query) && groups.length === 0 && (!showResolved || resolved.length === 0)) return empty;
  return (
    <div className="space-y-1" data-owner-pins-board="">
      {filterable && <div className="px-2"><LongListBar list={list} /></div>}
      {/* Emptied under a query (review ebc9fe134): the board's empty state once, under the filter. */}
      {filterable && list.query && (list.total === 0 ? empty : !list.matched.length && <div className="px-2"><FilterNone /></div>)}
      {groups.map((g) => {
        const shown = g.rows.slice(0, Math.max(0, budget));
        hidden += g.rows.length - shown.length;
        budget -= shown.length;
        if (!shown.length) return null;
        return (
          <section key={g.kind}>
            {headings && <h3 className="flex items-center gap-1.5 px-2 pt-1.5 pb-0.5 text-caption/[inherit] font-medium text-subtle">
              {t(`bookmarks.memo.kind.${g.kind}` as MessageKey)}
              <CountBadge count={g.rows.length} tone={g.kind === "note" ? "neutral" : "accent"} />
            </h3>}
            {shown.map((r) => <PinRowView key={rowKey(r)} row={r} compact={dense} line={line} onOpen={onOpen} batch={batch} />)}
            {batch && g.kind === "decide" && <BatchAnswerBar rows={toAnswer} scope={scope} known={answerKeys} />}
          </section>
        );
      })}
      {hidden > 0 && (more ? more(hidden) : <p className="px-2 pt-1 text-caption/[inherit] text-subtle">{t("bookmarks.memo.more", { n: hidden })}</p>)}
      {showResolved && resolved.length > 0 && (
        <section className="pt-1">
          <button type="button" className="flex items-center gap-1 px-2 py-1 text-caption/[inherit] text-subtle hover:text-foreground" onClick={() => (searching ? setSearchFold(!showDone) : setShowDone((v) => !v))} aria-expanded={showDone}>
            {showDone ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {t("bookmarks.memo.resolved", { n: resolved.length })}
          </button>
          {showDone && resolved.slice(0, 50).map((r) => <PinRowView key={rowKey(r)} row={r} compact={dense} onOpen={onOpen} />)}
        </section>
      )}
    </div>
  );
}

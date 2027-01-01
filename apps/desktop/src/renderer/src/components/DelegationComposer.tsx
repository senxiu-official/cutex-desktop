// The composer's parts while the agent runs a delegation turn (lib/delegationTurn): the one-line
// hint over the empty input (正在处理 [avatar] Lead 的委托 #3 title · 已运行 2m), the small line above
// a draft (Enter 排到委托完成后), the 主人插话过 badge, and the send menu with the explicit choices
// (排队 / 加入此委托 / 打断委托, each with what it means for the requester).
import { rowPreview } from "../lib/rowPreview";
import { useRowWithFacts } from "../lib/continuationReads";
import { Icon } from "@cutex-desktop/ui-icons";
import { EVENT_ICONS } from "../lib/eventIcons";
import type { AskSummary } from "../../../shared/ipc";
import { useI18n, type MessageKey } from "../i18n";
import { delegationWait, formatSpan, openContinuationWait } from "../lib/delegations";
import { DelegationQuotaRetry } from "./DelegationQuotaRetry";
import { DelegationStallResume } from "./DelegationStallResume";
import { useStallWords } from "../lib/useStallWords";
import { pauseReasonOf, providerLimitWait, STALL_WAKES } from "../lib/continuationWait";
import { delegationTurnSeconds, type DelegationSendChoice, type DelegationTurn } from "../lib/delegationTurn";
import { formatAbsolute, useNow } from "../lib/time";
import { DelegationTag, useContinuationText, useWaitText } from "./DelegationParts";
import { Popover } from "./Menu";
import { Who } from "./Parties";
import { Tag } from "./Tag";

/** "正在处理 {who} 的委托" with the requester (avatar + name, or 你) spliced in. */
function Handling({ turn }: { turn: DelegationTurn }) {
  const { t } = useI18n();
  const [before = "", after = ""] = t("delegationTurn.handling").split("{who}");
  return (
    <>
      {before.trim() && <span className="shrink-0">{before.trim()}</span>}
      {turn.owner || (!turn.requesterId && !turn.requesterName) ? <span className="shrink-0">{t("delegation.you")}</span> : <span className="flex max-w-full shrink-0" data-delegation-requester=""><Who id={turn.requesterId} name={turn.requesterName} size={16} quiet /></span>}
      {after.trim() && <span className="shrink-0">{after.trim()}</span>}
    </>
  );
}

/**
 * A delegation turn's draft label: 「正在回复委托 …」 while there is a draft, laid on the input box's top edge (a
 * legend; the box is its positioning box). It takes no room: the first keystroke, a send and the delegation turn
 * ending never change the box's size (it was a line above the draft; flicker recorder 2026-10-26). Never takes clicks.
 */
export function DelegationTurnHint({ turn, draft }: { turn: DelegationTurn; draft: boolean }) {
  const { t } = useI18n();
  if (!draft) return null;
  return (
    <div className="pointer-events-none absolute -top-2 left-2.5 z-10 flex max-w-[calc(100%-1.25rem)] min-w-0 items-center gap-1 rounded-full bg-surface px-1.5 text-caption/[inherit] text-subtle" data-delegation-draft-line="">
      <EVENT_ICONS.delegation size={11} className="shrink-0 text-accent" />
      <DelegationTag askId={turn.askId} />
      <span className="truncate">{t("delegationTurn.typing")}</span>
    </div>
  );
}

/**
 * Over the empty input, in place of the placeholder (inside the input row, which is its positioning box). Two lines
 * (owner 2026-12-03: the requester's name was folded to 「ctx…」 on one line): who asked, the tag and the time on the
 * first — the name is never folded —, the title on the second, truncated. The empty input is one line high (发送区 A,
 * 2026-12-24), so the second line runs in the free left part of the button row under it; the right padding keeps it
 * clear of the buttons. Never takes clicks (the textarea underneath, or the row's focus handler, does).
 */
export function DelegationTurnOverlay({ turn }: { turn: DelegationTurn }) {
  const { t } = useI18n();
  const now = useNow(true);
  const seconds = delegationTurnSeconds(turn, now);
  return (
    // On the queue card's grid (components/TurnQueue): the icon in its rail column, the words from its icon column.
    <div aria-hidden data-delegation-overlay="" className="pointer-events-none absolute -left-1 right-0 top-0 grid grid-cols-[20px_minmax(0,1fr)] gap-x-1 py-1 pr-24 text-sm text-subtle">
      <span className="flex items-center justify-center">
        <EVENT_ICONS.delegation size={13} className="text-accent" />
      </span>
      <span className="flex min-w-0 items-center gap-1 overflow-hidden">
        <Handling turn={turn} />
        <DelegationTag askId={turn.askId} />
        {seconds !== null && <span className="min-w-0 truncate tabular-nums">· {t("delegationTurn.elapsed", { t: formatSpan(seconds) })}</span>}
      </span>
      {turn.title && <span className="col-start-2 min-w-0 truncate" data-delegation-overlay-title="">{rowPreview(turn.title)}</span>}
    </div>
  );
}

/** 主人插话过 (requester side card, result rows). */
export function OwnerSteeredBadge() {
  const { t } = useI18n();
  return (
    <Tag tone="attention" title={t("delegationTurn.ownerSteeredHint")}>
      {t("delegationTurn.ownerSteered")}
    </Tag>
  );
}

const CHOICE_LABEL: Record<DelegationSendChoice, MessageKey> = { queue: "delegationTurn.choice.queue", join: "delegationTurn.choice.join", interrupt: "delegationTurn.choice.interrupt" };
const CHOICE_HINT: Record<DelegationSendChoice, MessageKey> = { queue: "delegationTurn.choice.queueHint", join: "delegationTurn.choice.joinHint", interrupt: "delegationTurn.choice.interruptHint" };

/** The chevron next to ↵: how to send during a delegation turn. */
export function DelegationSendMenu({ choices, disabled, onPick }: { choices: DelegationSendChoice[]; disabled: boolean; onPick(choice: DelegationSendChoice): void }) {
  const { t } = useI18n();
  if (disabled) return null;
  return (
    <div>
      <Popover align="right" width="w-80" triggerTitle={t("delegationTurn.menu")} trigger={<Icon name="up" />}>
        {(close) => (
          <div className="flex flex-col">
            {choices.map((c, i) => (
              <button
                key={c}
                onClick={() => {
                  close();
                  onPick(c);
                }}
                className="flex flex-col items-start gap-0.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-surface-2"
              >
                <span className="text-sm">
                  {t(CHOICE_LABEL[c])}
                  {i === 0 && <span className="ml-1.5 text-xs text-subtle">↵</span>}
                </span>
                <span className={`text-xs ${c === "queue" ? "text-subtle" : c === "interrupt" ? "text-danger" : "text-warn-text"}`}>{t(CHOICE_HINT[c])}</span>
              </button>
            ))}
          </div>
        )}
      </Popover>
    </div>
  );
}

/**
 * The handler ended its turn with delegation_await (hold waitingForEvent): idle, but on purpose. Over the empty input
 * in place of the placeholder (same box as DelegationTurnOverlay, no room taken): 在等委托事件 #3 title · 等 1 个作业 ·
 * 最晚 06:11; with a draft, the short form on the input's top edge. The handler's own note on hover.
 */
export function DelegationAwaitLine({ d: row, draft, host: hostProp }: { d: AskSummary; draft: boolean; host?: string }) {
  const { t } = useI18n();
  const host = hostProp ?? "local";
  // r357: the tree node's facts (the light ask row lacks them): the stall's words, the condition, 继续.
  const d = useRowWithFacts(host, row);
  const wait = delegationWait(d);
  const waitWhat = useWaitText()(wait);
  const deadline = wait.timeoutAt ? Date.parse(wait.timeoutAt) : NaN;
  // A yielded wait (r290 P14): 等待中 #3 title · 约 14:15 继续 (the status word, not 在等委托事件).
  const contWait = openContinuationWait(d);
  const cont = useContinuationText(contWait ?? undefined, d.hold?.reason === "waitingForEvent" ? wait : undefined);
  // r357: a stall in plain words (「75 分钟没有进展，已暂停 · 已通知 Alice 决定」) and 继续 beside it.
  const stall = useStallWords(d);
  if (providerLimitWait(contWait)) {
    const place = draft ? "-top-2 left-2.5 max-w-[calc(100%-1.25rem)] rounded-full bg-surface px-1.5 text-caption/[inherit]"
      : "-left-1 right-0 top-0 py-1 pl-1 pr-24 text-sm";
    return (
      <div role="status" className={"pointer-events-none absolute z-10 flex min-w-0 items-center gap-1 text-subtle " + place} data-delegation-await="" title={cont.hint}>
        <Icon name="waiting" size="xs" className="shrink-0 text-warn-text" />
        <span className="min-w-0 truncate"><span className="text-warn-text">{t("delegation.status.providerLimit")}</span> · {cont.trailing}</span>
        <DelegationTag askId={d.askId} />
        {host && <DelegationQuotaRetry d={d} host={host} />}
      </div>
    );
  }
  const paused = contWait?.state === "paused" ? pauseReasonOf(contWait) : null;
  const label = stall ? stall.text : contWait ? (contWait.state === "paused"
    ? (paused === "stall" ? t("delegation.status.continuationPausedStall", { n: STALL_WAKES }) : t(paused === "quota" ? "delegation.status.continuationPausedQuota" : "delegation.status.continuationPaused"))
    : t(contWait.state === "limited" ? "delegation.status.continuationLimited" : contWait.state === "ready" ? "delegation.status.continuationReady" : "delegation.status.continuationWait")) : t("delegationAwait.waiting");
  const what = contWait ? cont.trailing : waitWhat;
  const hint = stall ? stall.tip : contWait ? cont.hint : [t("delegation.wait.hint"), wait.note, Number.isFinite(deadline) ? formatAbsolute(deadline / 1000) : null].filter(Boolean).join("\n");
  if (draft)
    return (
      <div className="pointer-events-none absolute -top-2 left-2.5 z-10 flex max-w-[calc(100%-1.25rem)] min-w-0 items-center gap-1 rounded-full bg-surface px-1.5 text-caption/[inherit] text-subtle" data-delegation-await="" title={hint}>
        <Icon name="waiting" size="xs" className="shrink-0 text-muted" />
        <span className={stall ? "min-w-0 truncate" : "shrink-0"}>{label}</span>
        <DelegationTag askId={d.askId} />
      </div>
    );
  return (
    <div role="status" className="pointer-events-none absolute -left-1 right-0 top-0 flex min-w-0 items-center gap-1 py-1 pr-24 text-sm text-subtle" data-delegation-await="" title={hint}>
      <span className="-mr-0.5 flex w-[22px] shrink-0 justify-center">
        <Icon name="waiting" className="text-muted" />
      </span>
      <span className={stall ? "min-w-0 truncate text-warn-text" : "shrink-0"}>{label}</span>
      <DelegationTag askId={d.askId} />
      {d.title && <span className="min-w-0 truncate">{rowPreview(d.title)}</span>}
      {what && !stall && <span className="shrink-0 tabular-nums">· {what}</span>}
      {stall && host && <DelegationStallResume d={d} host={host} />}
    </div>
  );
}

// Delegation events received by an agent (external_event with a cutex.delegation-*.v1 view), as
// compact rows like agent-bus messages:
// - handler side, ASK (opens the turn): ↙ 来自 [avatar] Lead 的委托 #3 title (第 2 次尝试) ▸ → brief;
// - requester side, ANSWER / QUESTION batch: one sub-row per delegation — ↩ 收到 [avatar] Helper 的结果
//   · #3 title  preview — expanding to the event's full text. The card updates in place too: the
//   row says why this turn started, the card is the delegation's one status page.
// - the 已回复 badge under the final reply of a turn an ASK started.
// A #tag opens the delegation's detail on the right side; 跳到委托卡片 is in the right-click menu.
import { rowPreview } from "../lib/rowPreview";
import { markdownRow } from "../lib/markdownLine";
import { DelegationMarkdown } from "./DelegationMarkdown";
import { useDelegationTextSource, type DelegationTextSource } from "../lib/delegationTextSource";
import { useState } from "react";
import { ChevronDown, ChevronRight, CornerDownRight } from "lucide-react";
import { EVENT_ICONS } from "../lib/eventIcons";
import { useI18n, type MessageKey } from "../i18n";
import { contextMenu } from "../lib/contextMenu";
import { continuationResultState, delegationStatus, peerPartyText, type DelegationAskRow as AskRowModel, type DelegationResultItem } from "../lib/delegations";
import { useAgentNames } from "../lib/delegationsView";
import { useDelegation } from "../lib/delegationStore";
import { useAgentHost, useDelegationContext, useOwnerSteered } from "../lib/delegationsView";
import { OwnerSteeredBadge } from "./DelegationComposer";
import { openDelegationDetail } from "../lib/delegationOpen";
import { focusDelegation } from "../lib/focusRequest";
import { copyText } from "../lib/menus";
import type { ExternalMessage } from "../lib/timeline";
import { DelegationStatusMark, DelegationTag } from "./DelegationParts";
import { Who } from "./Parties";
import { PeerParty } from "./PeerParty";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";
import { EndingBy } from "./DelegationEnding";
import { BubbleHead } from "./BubbleHead";
import { Foldable } from "./Foldable";
import { Tag } from "./Tag";
import { MESSAGE_BUBBLE_WIDTH } from "../lib/bubbleStyle";
import { bubbleTime } from "../lib/bubbleTime";
import { useMessageFold } from "../lib/foldView";
import { askBrief, askSentAt, type DelegationRevision } from "../lib/delegationRevisions";
import { useAskRevisions } from "../lib/askRevisionsView";
import { isHandlerFailure, noticeWords } from "../lib/delegationTerminal";
import { delegationDisplayId } from "../lib/shortIds";

/** A verb template with the party spliced in at `{who}` (like task rows). */
export function Sentence({ k, who }: { k: MessageKey; who: React.ReactNode }) {
  const { t } = useI18n();
  const [before = "", after = ""] = t(k).split("{who}");
  return (
    <>
      {before.trim() && <span className="shrink-0">{before.trim()}</span>}
      {who}
      {after.trim() && <span className="shrink-0">{after.trim()}</span>}
    </>
  );
}

function YouOrWho({ row, host, realAvatar, quiet = false }: { row: AskRowModel; host: string; realAvatar?: boolean; /** Grey, like a bubble's header line. */ quiet?: boolean }) {
  const { t } = useI18n();
  if (row.peerLabel != null) return <span className="inline-flex min-w-0 max-w-[16em] shrink-0" title={row.requesterName ?? undefined}>
    <PeerParty text={row.requesterName ?? ""} label={row.peerLabel} size={16} hostId={host} peerId={row.peerId} sessionId={row.peerSessionId} />
  </span>;
  return row.owner
    ? <span className={`shrink-0 whitespace-nowrap ${quiet ? "" : "font-medium text-foreground"}`}>{t("delegation.you")}</span>
    : <span className={`inline-flex min-w-0 ${quiet ? "" : "max-w-[16em] shrink-0"}`}><Who id={row.requesterId} name={row.requesterName} size={16} realAvatar={realAvatar} quiet={quiet} /></span>;
}

/**
 * Handler side: the delegation that started this turn, as the requester's bubble (owner 2026-11-30): the line above it
 * (requester · 委托 #id · 第 N 次), the bubble with the title and the brief at the owner bubble's width and fold, and the
 * requester's later revisions as compact rows under it (lib/delegationRevisions). The full text is in the menu.
 */
export function DelegationAskRow({ row, body, sessionId }: { row: AskRowModel; body: string; sessionId: string }) {
  const { t } = useI18n();
  // The row is in the open agent's timeline; its requester is an agent of the same host.
  const host = useAgentHost();
  const fold = useMessageFold(sessionId, `ask:${row.askId}:${row.attempt}`, "user");
  const revisions = useAskRevisions(sessionId, row.askId, row.attempt, row.owner || row.peerLabel ? null : row.requesterId);
  const brief = askBrief(body, !!row.followUpOf);
  const record = useDelegation(host, row.askId);
  const time = bubbleTime(askSentAt(record, row.attempt));
  // The requester's words (lib/delegationTextSource): links resolve in its workspace only when the record says both are this host's agents.
  const source = useDelegationTextSource(record, host, "requester");
  const jump = row.requesterId ? () => focusDelegation(row.requesterId!, row.askId, host) : undefined;
  const menu = contextMenu(() => [
    jump && { label: t("delegation.jumpCard"), onSelect: jump },
    { label: t("delegation.copyId"), onSelect: () => copyText(delegationDisplayId(row.askId)) },
    { label: t("delegation.bubble.copyText"), onSelect: () => copyText(body) },
  ]);
  return (
    <div className="group mt-3 flex flex-col items-start gap-1" onContextMenu={menu} data-ask-row={row.askId}>
      <BubbleHead
        name={<YouOrWho row={row} host={host} quiet />}
        labels={[
          <span className="flex items-center gap-1">
            {t("delegation.bubble.word")}
            <DelegationTag askId={row.askId} onJump={() => openDelegationDetail(host, row.askId, { title: row.title })} />
          </span>,
          row.attempt > 1 && <span>{t("delegation.bubble.attempt", { n: row.attempt })}</span>,
          time && <span className="tabular-nums text-subtle" data-ask-time="">{time}</span>,
        ]}
      />
      <div className={`selectable message-body ${MESSAGE_BUBBLE_WIDTH} rounded-2xl border border-border bg-peer px-4 py-2 text-[length:var(--chat-font-size,14px)] font-chat-context [font-family:var(--font-chat,var(--font-sans))]`} data-ask-bubble="">
        <Foldable fold={fold}>
          {row.title && <div className="mb-1 font-medium" data-ask-title="">{row.title}</div>}
          {brief && <DelegationMarkdown text={brief} source={source} />}
        </Foldable>
      </div>
      {revisions.map((r) => <RevisionRow key={r.id} revision={r} source={source} />)}
    </div>
  );
}

/** A later revision under its delegation: ↳ v2 (替换 v1) text — the whole text on click. */
function RevisionRow({ revision, source }: { revision: DelegationRevision; source: DelegationTextSource | null }) {
  const { t } = useI18n();
  const userToggle = useUserLayoutToggle();
  const [open, setOpen] = useState(false);
  return (
    <div className={`${MESSAGE_BUBBLE_WIDTH} w-full`} data-ask-revision={revision.id}>
      <button onClick={() => userToggle(() => setOpen(!open))} className="flex w-full min-w-0 items-center gap-1.5 rounded-md py-0.5 text-left text-xs text-muted hover:text-foreground">
        <CornerDownRight size={14} className="shrink-0 text-subtle" />
        <Tag>{revision.id}</Tag>
        {revision.supersedes && <span className="shrink-0 text-subtle">{t("delegation.bubble.replaces", { id: revision.supersedes })}</span>}
        {!open && <span className="min-w-0 flex-1 truncate text-foreground">{markdownRow(revision.text)}</span>}
        {open ? <ChevronDown size={14} className="ml-auto shrink-0" /> : <ChevronRight size={14} className="ml-auto shrink-0" />}
      </button>
      {open && <div className="selectable message-body mt-0.5 ml-5 text-ui/[inherit] text-foreground" data-ask-revision-text=""><DelegationMarkdown text={revision.text} source={source} /></div>}
    </div>
  );
}

const RESULT_ICON = { answer: EVENT_ICONS.delegationAnswer, question: EVENT_ICONS.delegationQuestion, state: EVENT_ICONS.delegationState } as const;
const RESULT_VERB: Record<DelegationResultItem["kind"], MessageKey> = { answer: "delegation.resultFrom", question: "delegation.questionFrom", state: "delegation.stateFrom" };

function ResultLine({ item, sessionId, fromPeer, onToggle, open }: { item: DelegationResultItem; sessionId: string; fromPeer: boolean; onToggle(): void; open: boolean }) {
  const host = useAgentHost();
  const record = useDelegation(host, item.askId);
  const Icon = RESULT_ICON[item.kind];
  const name = record?.targetName ?? item.targetName ?? item.targetId ?? "";
  const peer = item.peerTarget ?? record?.remote;
  // Use the archived receipt's own target, or the matching target from the live delegation.
  const peerSessionId = item.peerTarget ? item.targetId : (item.targetId && item.targetId !== record?.target ? null : record?.target);
  const peerName = item.targetName ?? (peerSessionId === record?.target ? record?.targetName : null);
  const party = peer || fromPeer
    ? <PeerParty text={peer ? peerPartyText(peerName, peerSessionId, peer.label || "?") : name} label={peer ? peer.label || "?" : ""} size={16} hostId={host} peerId={peer?.peerId} sessionId={peerSessionId} />
    : <Who id={item.targetId} name={item.targetName} size={16} strong />;
  const ownerSteered = useOwnerSteered(item.askId, item.kind === "answer");
  const ctxOf = useDelegationContext();
  const { t } = useI18n();
  const menu = contextMenu(() => [{ label: t("delegation.jumpCard"), onSelect: () => focusDelegation(sessionId, item.askId, host) }, { label: t("delegation.copyId"), onSelect: () => copyText(delegationDisplayId(item.askId)) }]);
  return (
    <button onClick={onToggle} onContextMenu={menu} className="flex w-full max-w-full items-center gap-1.5 rounded-md text-left text-xs text-muted hover:text-foreground">
      <Icon size={13} className={`shrink-0 ${item.kind === "question" ? "text-warn" : "text-accent"}`} />
      <Sentence k={RESULT_VERB[item.kind]} who={<span className="inline-flex min-w-0 max-w-[16em] shrink-0">{party}</span>} />
      <span className="shrink-0 text-subtle">·</span>
      <DelegationTag askId={item.askId} onJump={() => openDelegationDetail(host, item.askId, { title: item.title })} />
      <span className="max-w-[40%] shrink-0 truncate text-foreground">{rowPreview(item.title)}</span>
      {ownerSteered && <OwnerSteeredBadge />}
      {/* r295: a State item with its own notice says what that notice recorded (a failed attempt, then the closure),
          not the record's current status. */}
      {/* A continuation notice (paused / resumed / old limit removed on upgrade): what it says, and who decided. */}
      {continuationResultState(item) ? (
        <ContinuationResultWord item={item} />
      ) : item.kind === "state" && item.notice ? (
        <span className={`shrink-0 ${isHandlerFailure(item.notice) ? "text-danger" : "text-muted"}`} data-result-notice={item.notice.ref}>{noticeWords(item.notice, t, { n: item.notice.attempt ?? "", name })}</span>
      ) : item.kind === "state" && record ? (
        <DelegationStatusMark status={delegationStatus(record, ctxOf(record))} name={name} className="shrink-0" />
      ) : (
        !open && item.preview && <span className="min-w-0 truncate text-subtle">{markdownRow(item.preview)}</span>
      )}
      {/* r295: this item's own notice (who / what ended it or failed the attempt), the sequence on hover. */}
      {item.kind === "state" && item.notice && <EndingBy notice={item.notice} targetName={name} />}
      {open ? <ChevronDown size={14} className="ml-auto shrink-0" /> : <ChevronRight size={14} className="ml-auto shrink-0" />}
    </button>
  );
}

/** The words of a continuation State item (delegation-continuation-stall-v1), plain like any other notice; a resume /
 *  stop says who decided it (「主人决定」 / 「Lead 决定」). */
function ContinuationResultWord({ item }: { item: DelegationResultItem }) {
  const { t } = useI18n();
  const nameOf = useAgentNames();
  const code = continuationResultState(item)!;
  const by = item.decidedBy;
  return <span className={`min-w-0 truncate ${code === "continuationPaused" ? "text-warn-text" : "text-muted"}`} data-result-continuation={code}>
    {t(`delegation.result.${code}` as MessageKey)}
    {by && <span className="text-subtle" data-result-decided-by={by.kind}> · {by.kind === "owner" ? t("delegation.cont.decidedByOwner") : t("delegation.cont.decidedByAgent", { name: nameOf(by.sessionId) })}</span>}
  </span>;
}

/** Requester side: answers / questions / state changes of this agent's delegations (one event). */
export function DelegationResultsRow({ items, message, sessionId }: { items: DelegationResultItem[]; message: ExternalMessage; sessionId: string }) {
  const [open, setOpen] = useState(false);
  // One delegation's message: its handler's words (lib/delegationTextSource); several delegations' at once: no one author, inert.
  const host = useAgentHost();
  const one = items.length > 0 && items.every((i) => i.askId === items[0]!.askId) ? items[0]!.askId : "";
  const record = useDelegation(host, one);
  const source = useDelegationTextSource(one ? record : null, host, "handler");
  const userToggle = useUserLayoutToggle();
  return (
    <div className="my-0.5">
      {items.map((item, i) => (
        <ResultLine key={`${item.askId}:${i}`} item={item} sessionId={sessionId} fromPeer={message.sourceKind === "peer"} open={open} onToggle={() => userToggle(() => setOpen(!open))} />
      ))}
      {open && (
        <div className={`selectable message-body mt-1 ml-6 ${MESSAGE_BUBBLE_WIDTH} rounded-2xl border border-border bg-peer px-4 py-2 text-ui/[inherit]`}>
          {/* Other agents' answers and questions (cutex's results message): links only for one delegation of this host's agents. */}
          <DelegationMarkdown text={message.text} source={source} />
        </div>
      )}
    </div>
  );
}

/**
 * Handler side: under the final reply of a turn a delegation started. Design 040 step 10: one quiet `text-meta` line —
 * 「↩ 已回复 [avatar] Lead 的委托 #11 · ✓ 已完成」 (a 16 px avatar, not a dot; #11 an accent link). `inline`: it sits at
 * the start of the reply's action row (components/MessageActions ReplyActions `status`), so it has no margins of its own.
 */
export function RepliedBadge({ row, inline = false }: { row: AskRowModel; inline?: boolean }) {
  const host = useAgentHost();
  const record = useDelegation(host, row.askId);
  const ctxOf = useDelegationContext();
  const { t } = useI18n();
  const jump = row.requesterId ? () => focusDelegation(row.requesterId!, row.askId, host) : undefined;
  const menu = contextMenu(() => [jump && { label: t("delegation.jumpCard"), onSelect: jump }, { label: t("delegation.copyId"), onSelect: () => copyText(delegationDisplayId(row.askId)) }]);
  return (
    <div className={`flex min-w-0 items-center gap-1.5 text-meta text-subtle ${inline ? "" : "-mt-1 mb-2"}`} data-replied-badge={inline ? "inline" : ""} onContextMenu={menu}>
      {/* The delegation's icon, not a ↵ arrow (owner 2026-12-05). */}
      <EVENT_ICONS.delegation size={13} className="shrink-0" data-event-icon="delegation" />
      <Sentence k="delegation.repliedTask" who={<YouOrWho row={row} host={host} realAvatar />} />
      <DelegationTag askId={row.askId} onJump={() => openDelegationDetail(host, row.askId, { title: row.title })} />
      {record && (
        <>
          <span aria-hidden>·</span>
          <DelegationStatusMark status={delegationStatus(record, ctxOf(record))} name={record.targetName ?? ""} className="min-w-0" />
        </>
      )}
    </div>
  );
}

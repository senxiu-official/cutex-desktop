// 成员请示 in the Director's conversation, drawn like a delegation's result (owner 2026-12-31: 「请示和委托 UI 差太多了」):
// one line per request the notice lists — ⇆ 收到 [avatar] Mika 的请示 · #f72d31 协助 preview 待答复 › — expanding to the
// member's words (with what they added later) and 打开成员请示. The notice names the requests in cutex's fixed lines
// (@cutex-desktop/cutex-client/memberRequests readMemberRequestInbox); who asked, the words and the state now come from the
// project's request list when this connection can read it, else from the notice itself. Past three, 「还有 N 条请示」.
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import type { MemberRequest, MemberRequestInbox, MemberRequestInboxItem } from "@cutex-desktop/cutex-client/memberRequests";
import { useI18n, type MessageKey } from "../i18n";
import { EVENT_ICONS } from "../lib/eventIcons";
import { MESSAGE_BUBBLE_WIDTH } from "../lib/bubbleStyle";
import { markdownRow } from "../lib/markdownLine";
import { hostPageParam } from "../lib/targetHost";
import { useConvHost, useConvSession } from "../lib/conversationScope";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";
import { sidebarOf, useApp } from "../store";
import { useMemberRequestRecords } from "../lib/memberRequestLookup";
import { DelegationTag } from "./DelegationParts";
import { Sentence } from "./DelegationRows";
import { Who } from "./Parties";
import { ScriptText } from "./ScriptText";

/** Requests shown before 「还有 N 条请示」 (owner's long-list rule). */
const INBOX_SHOWN = 3;

const KIND: Record<string, MessageKey> = { decision: "member-requests.kind.decision", staffing: "member-requests.kind.staffing", assistance: "member-requests.kind.assistance" };
const STATE: Record<string, MessageKey> = {
  pending: "member-requests.state.pending", needsDetails: "member-requests.state.needsDetails", coordinating: "member-requests.state.coordinating",
  answered: "member-requests.state.answered", declined: "member-requests.state.declined", withdrawn: "member-requests.state.withdrawn",
};
/** 项目 › 委托 › 成员请示 (module member-requests MEMBER_REQUESTS_TAB; shell code names the tab, not the module). */
const MEMBER_REQUESTS_TAB = "member-requests";
const OPEN_STATES = new Set(["pending", "needsDetails", "coordinating"]);

function RequestLine({ item, record, open, onToggle, onOpenPage }: { item: MemberRequestInboxItem; record: MemberRequest | undefined; open: boolean; onToggle(): void; onOpenPage: (() => void) | null }) {
  const { t } = useI18n();
  const kind = record?.kind ?? item.kind;
  const words = record ? record.supplements.at(-1) ?? record.text : item.summary;
  const state = record?.state;
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full max-w-full items-center gap-1.5 rounded-md text-left text-xs text-muted hover:text-foreground" data-member-request-line={item.requestId}>
      <EVENT_ICONS.delegation size={14} className="shrink-0 text-accent" data-event-icon="delegation" />
      <Sentence k="memberRequestInbox.from" who={<span className="inline-flex min-w-0 max-w-[16em] shrink-0"><Who id={record?.requesterSessionId ?? null} name={item.name} size={16} strong /></span>} />
      <span className="shrink-0 text-subtle">·</span>
      <DelegationTag askId={item.requestId} onJump={onOpenPage ?? undefined} />
      <span className="shrink-0 text-foreground" data-member-request-kind={kind}>{KIND[kind] ? t(KIND[kind]!) : kind}</span>
      {!open && words && <span className="min-w-0 truncate text-subtle">{markdownRow(words)}</span>}
      {state && <span className={`shrink-0 ${OPEN_STATES.has(state) ? "text-warn-text" : "text-muted"}`} data-member-request-state={state}>{STATE[state] ? t(STATE[state]!) : state}</span>}
      <Icon name={open ? "expand" : "collapsed"} size="xs" className="ml-auto shrink-0" />
    </button>
  );
}

export function MemberRequestInboxLines({ inbox, raw, onContextMenu }: { inbox: MemberRequestInbox; raw: string | null; onContextMenu?: React.MouseEventHandler }) {
  const { t } = useI18n();
  const hostId = useConvHost();
  const sessionId = useConvSession();
  const userToggle = useUserLayoutToggle();
  const projectId = useApp((s) => (sessionId ? sidebarOf(s, hostId)?.hostRows[sessionId]?.projectId ?? null : null));
  // 全部 (recent closed ones too): a request answered since the notice still shows, with its state now.
  const byId = useMemberRequestRecords(hostId, projectId);
  const [opened, setOpened] = useState<string | null>(null);
  const [original, setOriginal] = useState(false);
  const openPage = projectId ? () => useApp.getState().openPage("projects.page", { project: projectId, tab: MEMBER_REQUESTS_TAB, ...hostPageParam(hostId) }) : null;
  const shown = inbox.items.slice(0, INBOX_SHOWN);
  const total = Math.max(inbox.count ?? 0, inbox.items.length);
  const rest = total - shown.length;
  const current = opened ? inbox.items.find((i) => i.requestId === opened) : undefined;
  const record = current ? byId.get(current.requestId) : undefined;
  return (
    <div className="my-0.5" onContextMenu={onContextMenu} data-member-request-inbox={total}>
      {shown.map((item) => (
        <RequestLine key={item.requestId} item={item} record={byId.get(item.requestId)} open={opened === item.requestId} onOpenPage={openPage}
          onToggle={() => userToggle(() => setOpened(opened === item.requestId ? null : item.requestId))} />
      ))}
      {rest > 0 && (
        openPage
          ? <button type="button" onClick={openPage} className="press ml-5 rounded text-xs text-accent hover:underline" data-member-request-more={rest}>{t("memberRequestInbox.more", { n: rest })} ›</button>
          : <span className="ml-5 text-xs text-subtle" data-member-request-more={rest}>{t("memberRequestInbox.more", { n: rest })}</span>
      )}
      {current && (
        <div className={`selectable message-body mt-1 ml-6 ${MESSAGE_BUBBLE_WIDTH} rounded-2xl border border-border bg-peer px-4 py-2 text-ui/[inherit]`} data-member-request-body={current.requestId}>
          {original && raw !== null ? <div className="whitespace-pre-wrap text-xs text-muted"><ScriptText text={raw} /></div> : <>
            <p className="whitespace-pre-wrap break-words">{record?.text ?? current.summary}</p>
            {record?.supplements.map((text, i) => <p key={i} className="mt-2 border-l-2 border-border pl-3 whitespace-pre-wrap break-words" data-member-request-supplement={i + 1}>{text}</p>)}
          </>}
          <div className="mt-1.5 flex flex-wrap gap-3 text-caption">
            {openPage && <button type="button" onClick={openPage} className="press rounded text-accent hover:underline" data-testid="member-request-inbox-open">{t("memberRequestInbox.open")}</button>}
            {raw !== null && raw.trim() && <button type="button" onClick={() => setOriginal(!original)} aria-expanded={original} className="text-subtle underline-offset-2 hover:text-foreground hover:underline" data-testid="system-tip-original">{t(original ? "systemTip.hideRaw" : "systemTip.showRaw")}</button>}
          </div>
        </div>
      )}
    </div>
  );
}

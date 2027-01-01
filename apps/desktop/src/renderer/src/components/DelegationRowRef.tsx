// The delegation a tool row acts on, by name (owner 2026-11-18): 「放弃委托 · profile-a 额度调查 → [avatar] profile-a-quota-audit」.
// Resolved from what the desktop already holds — the host's delegation store, else what the transcript said
// (lib/taskRows delegationRef) — never a read per row. Unknown: the id itself. The title opens the delegation; the handler opens its agent.
// The handler has its avatar before its name, as on the 留言 rows (owner 2026-12-05). A 留言 sent as a revision of the
// delegation reads 补充委托「title」 (补充委托 when the title is not known): never its id, and no handler (the row names it).
import { useConvHost } from "../lib/conversationScope";
import { useDelegation } from "../lib/delegationStore";
import { useResolvedAskId, useResolvedSessionId } from "../lib/delegationsView";
import { openDelegationDetail } from "../lib/delegationOpen";
import { isSessionRef } from "../lib/shortIds";
import type { TaskRowDelegation } from "../lib/taskRows";
import { delegationRowLabel } from "../lib/delegationRowLabel";
import { useMemo } from "react";
import { sessionRow } from "../lib/sessionRefIndex";
import { rowByName } from "../lib/viewHost";
import { sidebarOf, useApp } from "../store";
import { useI18n } from "../i18n";
import { Avatar } from "./Avatar";
import { AgentLink } from "./AgentLink";
import { selectionIn } from "../lib/agentLink";

export function DelegationRowRef({ delegation, className = "min-w-0 shrink" }: { delegation: TaskRowDelegation; className?: string }) {
  const { t } = useI18n();
  const hostId = useConvHost();
  const askId = useResolvedAskId(delegation.id, hostId);
  const record = useDelegation(hostId, askId);
  // A session reference the transcript gave as the handler: its sidebar row (name and avatar).
  // The record's target (its session id) before any name (owner 2026-12-11: a renamed handler still resolves).
  const targetSession = useResolvedSessionId(delegation.target && isSessionRef(delegation.target) ? delegation.target : isSessionRef(record?.target) ? record!.target : null);
  // Else the handler's name (the record's, the transcript's) when one agent of this host has it.
  const named = record?.targetName?.trim() || (delegation.target && !isSessionRef(delegation.target) ? delegation.target : null);
  const exact = useApp((s) => targetSession ? sessionRow(sidebarOf(s, hostId), targetSession) : null);
  const names = useApp((s) => !targetSession && named ? sidebarOf(s, hostId) : null);
  const session = useMemo(() => exact ?? (names && named ? rowByName(named, names) : null), [exact, names, named]);
  const { text, title, name, handler } = delegationRowLabel(delegation, record, session?.displayName ?? null);
  const open = () => openDelegationDetail(hostId, askId, { title: record?.title ?? delegation.title ?? undefined });
  const shown = record?.title?.trim() || delegation.title?.trim() || null;
  const delegationLink = {
    role: "link",
    tabIndex: 0,
    onClick: (e: React.MouseEvent) => { e.stopPropagation(); if (!selectionIn(e.currentTarget)) open(); },
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.stopPropagation(); open(); } },
  } as const;
  // Two targets (owner 2026-12-07): the title opens the delegation, the handler opens that agent (components/AgentLink).
  return (
    <span
      data-delegation-row-ref={delegation.id}
      title={delegation.revision ? [shown, delegation.id].filter(Boolean).join("\n") : title}
      aria-label={delegation.revision ? undefined : text}
      className={`${className} inline-flex items-center gap-1 overflow-hidden text-foreground/80`}
    >
      {delegation.revision ? (
        <span {...delegationLink} className="cursor-pointer truncate hover:text-foreground hover:underline">{shown ? t("taskrow.revisionOf", { title: shown }) : t("taskrow.revisionBare")}</span>
      ) : (
        <>
          {name && <span {...delegationLink} data-delegation-row-open="" className="min-w-0 cursor-pointer truncate hover:text-foreground hover:underline">{name}</span>}
          {handler && (
            <span className="inline-flex min-w-[3em] shrink-[2] items-center gap-1" data-delegation-handler="">
              <span className="shrink-0 text-subtle">→</span>
              <AgentLink id={session?.cutexSessionId ?? null} name={handler} hostId={hostId} className="inline-flex min-w-0 items-center gap-1 hover:text-foreground">
                <Avatar name={handler} avatar={session?.avatar} seed={session?.cutexSessionId} agent={session ? null : { hostId }} size={16} />
                <span className="min-w-0 truncate">{handler}</span>
              </AgentLink>
            </span>
          )}
        </>
      )}
    </span>
  );
}

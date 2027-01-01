// A usage-ledger member's name (花费 / 统计; owner 2026-12-07): the agent's current name as an AgentLink when the lists
// know it (lib/spendMember), the ledger's name otherwise, and 未知成员 for a session ID that names no agent we know — the
// tooltip keeps the raw ID (AgentLink's unknown tooltip).
import { useI18n } from "../i18n";
import { AgentLink } from "./AgentLink";
import { EntityIcon } from "./EntityIcon";
import { isSessionKey, type SpendMember } from "../lib/spendMember";

export function SpendMemberName({ member, hostId, className }: { member: SpendMember; hostId: string; className?: string }) {
  const { t } = useI18n();
  const id = member.entry?.session.cutexSessionId ?? (isSessionKey(member.key) ? member.key : null);
  const label = member.name ?? t("mention.agentUnknownMember");
  const link = (
    <AgentLink id={id} name={id ? null : member.name} hostId={hostId} className={`${member.name ? "" : "text-muted"} ${className ?? ""}`}>
      {label}
    </AgentLink>
  );
  // A member the lists resolve shows its avatar (docs/ui/identity.md C4); the name truncates, the avatar stays.
  const entry = member.entry?.session;
  if (!entry) return link;
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1 align-bottom" data-spend-member-avatar={entry.cutexSessionId}>
      <EntityIcon entity={{ kind: "agent", id: entry.cutexSessionId, name: member.name ?? entry.cutexSessionId }} />
      <span className="min-w-0 truncate">{link}</span>
    </span>
  );
}

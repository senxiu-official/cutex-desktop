// A usage-ledger member's name (花费 / 统计; owner 2026-12-07): the agent's current name as an AgentLink when the lists
// know it (lib/spendMember), the ledger's name otherwise, and 未知成员 for a session ID that names no agent we know — the
// tooltip keeps the raw ID (AgentLink's unknown tooltip).
import { useI18n } from "../i18n";
import { AgentLink } from "./AgentLink";
import { isSessionKey, type SpendMember } from "../lib/spendMember";

export function SpendMemberName({ member, hostId, className }: { member: SpendMember; hostId: string; className?: string }) {
  const { t } = useI18n();
  const id = member.entry?.session.cutexSessionId ?? (isSessionKey(member.key) ? member.key : null);
  const label = member.name ?? t("mention.agentUnknownMember");
  return (
    <AgentLink id={id} name={id ? null : member.name} hostId={hostId} className={`${member.name ? "" : "text-muted"} ${className ?? ""}`}>
      {label}
    </AgentLink>
  );
}

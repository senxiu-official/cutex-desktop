// An agent's 花费 in its conversation header (line 2, owner 2026-12-03, as the phone shows a project's): today at API
// prices, else the last 7 days; the tooltip has both. Click: Settings → 用量 narrowed to this agent (lib/usageScope).
// Nothing when the host has no ledger or the agent used nothing this week.
import { Wallet } from "lucide-react";
import { TAG_BUTTON } from "./Button";
import { useI18n } from "../i18n";
import { spendAmount, useAgentSpend } from "../lib/spend";
import { openUsageFor } from "../lib/usageScope";

export function AgentSpendChip({ hostId, sessionId, name }: { hostId: string; sessionId: string; name: string }) {
  const { t } = useI18n();
  const spend = useAgentSpend(hostId, sessionId);
  if (!spend) return null;
  const amount = (line: typeof spend.today) => spendAmount(line, spend.currency, (n) => t("pane.spend.tokens", { amount: n }));
  const today = spend.today.tokens > 0 || (spend.today.cost ?? 0) > 0;
  const tip = [t("pane.spend.tip", { today: amount(spend.today), week: amount(spend.week) }), ...(spend.unpriced ? [t("pane.spend.unpriced")] : [])].join("\n");
  return (
    <button
      type="button"
      data-side-nodrag
      data-conv-item="spend"
      onClick={() => openUsageFor({ kind: "agent", hostId, id: sessionId, name })}
      data-tip={tip}
      aria-label={tip}
      // The same tag as 「N 个服务」 beside it (owner 2026-12-03: the two read as different kinds of thing).
      className={`press ${TAG_BUTTON} bg-surface-2 text-muted tabular-nums`}
    >
      <Wallet size={12} aria-hidden className="shrink-0" />
      <span>{today ? t("pane.spend.today", { amount: amount(spend.today) }) : t("pane.spend.week", { amount: amount(spend.week) })}</span>
      {spend.unpriced && <span className="text-warn">*</span>}
    </button>
  );
}

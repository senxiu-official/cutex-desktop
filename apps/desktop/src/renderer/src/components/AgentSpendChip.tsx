// An agent's 花费 in its conversation header (line 2, owner 2026-12-03, as the phone shows a project's): today at API
// prices, else the last 7 days; the tooltip has both. Click: Settings → 用量 narrowed to this agent (lib/usageScope).
// Nothing when the host has no ledger or the agent used nothing this week.
// How the agent pays (owner 2026-12-11, the ledger's `billingMode`, cutex r331): a subscription's amount is 「API 等价」,
// per-token billing's 「估算花费」; a host that does not say keeps 「按 API 价格估算」. Missing prices: nothing priced shows
// the tokens with *, partly priced the priced amount with * (cutex-client rowCost).
// Priced in another currency (owner 2026-12-11, cutex `originalCost`; a CNY DeepSeek account reads in ¥): when all the
// priced part of the window shown is in one non-USD currency, that currency is the amount (「估算花费 · 今天 ¥15.60」)
// and the tip adds the USD value and the rate; mixed or no original: USD as before.
// 峰谷 (owner 2026-12-11, cutex `usage-price-periods`): in the provider's off-peak period a moon beside the wallet; the
// tip says until when (or, in a standard period, when the next one starts). Nothing without the capability.
import { Wallet } from "lucide-react";
import { Icon } from "@cutex-desktop/ui-icons";
import { moneyText, type SpendLine } from "@cutex-desktop/cutex-client/spend";
import { TAG_BUTTON } from "./Button";
import { useI18n } from "../i18n";
import { spendAmount, useAgentSpend } from "../lib/spend";
import { openUsageFor } from "../lib/usageScope";
import { rateNote } from "../lib/originalCost";
import { periodNote, usePricePeriod } from "../lib/pricePeriod";
import { profileOf } from "../lib/agentList";
import { agentModelNow } from "../lib/modelModalities";
import { sidebarOf, useApp } from "../store";

export function AgentSpendChip({ hostId, sessionId, name }: { hostId: string; sessionId: string; name: string }) {
  const { t, locale } = useI18n();
  const spend = useAgentSpend(hostId, sessionId);
  const session = useApp((s) => sidebarOf(s, hostId)?.active.find((r) => r.cutexSessionId === sessionId) ?? null);
  const period = usePricePeriod(hostId, session ? profileOf(session) : null, session ? agentModelNow(session) : null);
  if (!spend) return null;
  // A line's own currency when all its priced part is in one non-USD currency (cutex-client SpendLine.original).
  const originalOf = (line: SpendLine) => (line.cost !== null && line.original && line.original.currency !== spend.currency ? line.original : null);
  const amount = (line: SpendLine) => {
    const o = originalOf(line);
    return o ? moneyText(o.amount, o.currency) : spendAmount(line, spend.currency, (n) => t("pane.spend.tokens", { amount: n }));
  };
  const today = spend.today.tokens > 0 || (spend.today.cost ?? 0) > 0;
  const shown = today ? spend.today : spend.week;
  const when = today ? t("pane.spend.today", { amount: amount(spend.today) }) : t("pane.spend.week", { amount: amount(spend.week) });
  const label = spend.billing === "subscription" ? t("pane.spend.labelSubscription", { when })
    : spend.billing === "api" ? t("pane.spend.labelApi", { when })
    : when;
  const tipKey = spend.billing === "subscription" ? "pane.spend.tipSubscription" : spend.billing === "api" ? "pane.spend.tipApi" : "pane.spend.tip";
  const nothingPriced = shown.cost === null && shown.tokens > 0;
  const original = originalOf(shown);
  const offPeak = period?.period === "offpeak";
  const periodLine = period ? periodNote(period, t, locale.startsWith("zh")) : null;
  const tip = [
    t(tipKey, { today: amount(spend.today), week: amount(spend.week) }),
    // The USD value of the amount shown, and the rate it was converted at.
    ...(original && shown.cost !== null ? [t("pane.spend.original", { amount: t("usage.original.approx", { amount: moneyText(shown.cost, spend.currency) }), rate: rateNote(original, t) })] : []),
    ...(periodLine ? [periodLine] : []),
    ...(spend.unpriced ? [t(nothingPriced ? "pane.spend.unpricedAll" : "pane.spend.unpriced")] : []),
  ].join("\n");
  return (
    <button
      type="button"
      data-side-nodrag
      data-conv-item="spend"
      data-spend-billing={spend.billing ?? "unknown"}
      data-spend-currency={original?.currency ?? spend.currency}
      data-spend-period={period?.period ?? undefined}
      onClick={() => openUsageFor({ kind: "agent", hostId, id: sessionId, name })}
      data-tip={tip}
      aria-label={tip}
      // The same tag as 「N 个服务」 beside it (owner 2026-12-03: the two read as different kinds of thing).
      className={`press ${TAG_BUTTON} bg-surface-2 text-muted tabular-nums`}
    >
      <Wallet size={12} aria-hidden className="shrink-0" />
      {offPeak && <Icon name="offPeak" size="xs" className="text-accent" label={t("pane.spend.offpeakMark")} data-spend-offpeak="" />}
      <span>{label}</span>
      {spend.unpriced && <span className="text-warn">*</span>}
    </button>
  );
}

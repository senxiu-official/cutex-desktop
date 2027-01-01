// The agent page's 用量 tab (owner 2026-12-21: 「如果载入了用量页面，是不是也可以给 Agent shelf page 加个用量」): this agent's
// usage from its host's ledger, as the 用量 page counts it — today / 近 7 天 / 近 30 天, a bar per day and the split by model —
// then 「在用量页打开」 (Settings → 用量 narrowed to the agent, lib/usageScope). The amounts follow the header's 花费
// (components/AgentSpendChip): 「API 等价」 for a subscription, 「估算花费」 for per-token billing, else 「按 API 价格估算」; one
// non-USD currency reads in it with the USD value on hover; unpriced usage is marked *; the off-peak note when the host has
// one. Nothing is priced here: cutex prices every row (lib/agentUsage only adds this agent's rows up).
// A host without a ledger keeps the tab with a short note (the tab bar does not change between agents of different hosts,
// and the owner sees why there is nothing). Few frames (owner 2026-12-21 「圆角边框太多」): sections apart by a rule and space.
import { moneyText, tokensText, type SpendLine } from "@cutex-desktop/cutex-client/spend";
import { useI18n, type MessageKey } from "../../i18n";
import { dayShares, type AgentUsage, type AgentUsageLine } from "../../lib/agentUsage";
import { profileOf } from "../../lib/agentList";
import { useModelName } from "../../lib/modelDisplay";
import { agentModelNow } from "../../lib/modelModalities";
import { rateNote } from "../../lib/originalCost";
import { periodNote, usePricePeriod } from "../../lib/pricePeriod";
import { spendAmount, useAgentUsage, useUsageLedger } from "../../lib/spend";
import { openUsageFor } from "../../lib/usageScope";
import { useModuleEnabled } from "../react";
import { sidebarOf, useApp } from "../../store";
import { Icon } from "@cutex-desktop/ui-icons";
import { useEffect, useRef, useState } from "react";
import { resizeObserverFor } from "../../lib/ownerWindow";

const PAGE = "h-full overflow-y-auto px-3 py-3";
const RULE = "border-t border-border pt-4";
/** Below this width the three windows are lines (label · amount · tokens), not three columns. */
const USAGE_STATS_COLUMNS_MIN = 300;

/** Whether the element is narrower than `min` (measured; no CSS container queries in the renderer). */
function useNarrow(min: number) {
  const ref = useRef<HTMLDListElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setNarrow(el.getBoundingClientRect().width < min);
    check();
    const observer = resizeObserverFor(el, check);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [min]);
  return [ref, narrow] as const;
}

const BILLING: Record<"subscription" | "api" | "unknown", { label: MessageKey; tip: MessageKey }> = {
  subscription: { label: "conversation.agentUsage.billingSubscription", tip: "conversation.agentUsage.billingSubscriptionTip" },
  api: { label: "conversation.agentUsage.billingApi", tip: "conversation.agentUsage.billingApiTip" },
  unknown: { label: "conversation.agentUsage.billingUnknown", tip: "conversation.agentUsage.billingUnknownTip" },
};

/** The agent's row, live or archived (an archived agent's page reads its name and model too). */
const useSessionRow = (hostId: string, sessionId: string) => useApp((s) => {
  const bar = sidebarOf(s, hostId);
  return bar?.active.find((r) => r.cutexSessionId === sessionId) ?? bar?.retired?.find((r) => r.cutexSessionId === sessionId) ?? null;
});

export function AgentUsageTab({ hostId, sessionId }: { hostId: string; sessionId: string }) {
  const { t } = useI18n();
  const ledger = useUsageLedger(hostId);
  const { usage, failed, retry } = useAgentUsage(hostId, sessionId);
  const usagePage = useModuleEnabled("usage");
  const name = useSessionRow(hostId, sessionId)?.displayName || sessionId;
  // A failed read is not 「没有用量」 (review of 71b1681ce P3-2): it says so, with 重试.
  const state = !ledger ? "no-ledger" : usage === undefined ? "loading" : usage === null ? (failed ? "failed" : "empty") : "data";
  const note = state === "no-ledger" ? t("conversation.agentUsage.noLedger") : state === "loading" ? t("conversation.agentUsage.loading") : state === "empty" ? t("conversation.agentUsage.empty") : state === "failed" ? t("conversation.agentUsage.failed") : null;
  return (
    <div className={PAGE} data-agent-page-tab-body="usage" data-agent-usage={state}>
      {note ? (
        <p className="text-ui/[inherit] text-subtle" data-agent-usage-note="">
          {note}
          {state === "failed" && <> · <button type="button" onClick={retry} className="press rounded-sm text-accent hover:underline" data-agent-usage-retry="">{t("conversation.agentUsage.retry")}</button></>}
        </p>
      ) : <UsageBody hostId={hostId} sessionId={sessionId} usage={usage!} />}
      {ledger && usagePage && (
        <button type="button" onClick={() => openUsageFor({ kind: "agent", hostId, id: sessionId, name })}
          className="press mt-4 rounded-sm text-xs text-accent hover:underline" data-agent-usage-open="">
          {t("conversation.agentUsage.openUsage")}<Icon name="go" size="xs" inline className="ml-1" />
        </button>
      )}
    </div>
  );
}

function UsageBody({ hostId, sessionId, usage }: { hostId: string; sessionId: string; usage: AgentUsage }) {
  const { t, locale } = useI18n();
  const modelName = useModelName();
  const session = useSessionRow(hostId, sessionId);
  const period = usePricePeriod(hostId, session ? profileOf(session) : null, session ? agentModelNow(session) : null);
  const periodLine = period ? periodNote(period, t, locale.startsWith("zh")) : null;
  const tokens = (n: number) => t("pane.spend.tokens", { amount: tokensText(n) });
  // A line's own currency when all its priced part is in one non-USD currency (as the header's 花费).
  const originalOf = (l: SpendLine) => (l.cost !== null && l.original && l.original.currency !== usage.currency ? l.original : null);
  const amount = (l: SpendLine) => {
    const o = originalOf(l);
    return o ? moneyText(o.amount, o.currency) : spendAmount(l, usage.currency, (n) => t("pane.spend.tokens", { amount: n }));
  };
  const amountTip = (l: SpendLine) => {
    const o = originalOf(l);
    return o && l.cost !== null ? t("pane.spend.original", { amount: t("usage.original.approx", { amount: moneyText(l.cost, usage.currency) }), rate: rateNote(o, t) }) : undefined;
  };
  const billing = BILLING[usage.billing ?? "unknown"];
  const [statsRef, narrow] = useNarrow(USAGE_STATS_COLUMNS_MIN);
  const shares = dayShares(usage);
  const monthCost = usage.month.cost ?? 0;
  const stats: [MessageKey, AgentUsageLine, string][] = [
    ["conversation.agentUsage.today", usage.today, "today"],
    ["conversation.agentUsage.week", usage.week, "week"],
    ["conversation.agentUsage.month", usage.month, "month"],
  ];
  return (
    <div className="flex flex-col gap-4" data-spend-billing={usage.billing ?? "unknown"}>
      <div>
        <div className="mb-2 flex min-w-0 flex-wrap items-baseline gap-x-2 text-meta/[inherit] text-subtle">
          <span className="cursor-help underline decoration-dotted underline-offset-2" data-tip={t(billing.tip)} data-agent-usage-billing="">{t(billing.label)}</span>
          {periodLine && <span data-agent-usage-period={period!.period}>· {periodLine}</span>}
        </div>
        {/* Three columns apart by a rule; narrow: one line each, apart by a rule (never a wrapped column with a stray rule). */}
        <dl ref={statsRef} className={narrow ? "divide-y divide-border" : "grid grid-cols-3"} data-agent-usage-stats={narrow ? "lines" : "columns"}>
          {stats.map(([label, l, id], i) => (
            <div key={id} className={narrow ? "flex min-w-0 items-baseline gap-2 py-1.5" : `min-w-0 ${i > 0 ? "border-l border-border pl-3" : ""}`} data-agent-usage-stat={id}>
              <dt className={`text-meta/[inherit] text-subtle ${narrow ? "shrink-0" : ""}`}>{t(label)}</dt>
              {narrow && <dd className="min-w-0 flex-1 truncate text-right text-meta/[inherit] text-subtle tabular-nums">{l.cost !== null ? tokens(l.tokens) : null}</dd>}
              <dd className={`${narrow ? "shrink-0 text-ui/[inherit]" : "truncate text-base"} font-semibold tabular-nums`} data-tip={amountTip(l)} data-agent-usage-amount="">
                {amount(l)}{l.unpriced && <span className="text-warn-text">*</span>}
              </dd>
              {!narrow && l.cost !== null && <dd className="truncate text-meta/[inherit] text-subtle tabular-nums">{tokens(l.tokens)}</dd>}
            </div>
          ))}
        </dl>
      </div>
      <section className={RULE} data-agent-usage-days="">
        <h3 className="mb-2 text-xs font-semibold">{t("conversation.agentUsage.byDay")}</h3>
        <div className="flex h-20 items-end gap-px" role="img" aria-label={t("conversation.agentUsage.byDay")}>
          {usage.days.map((d, i) => (
            <div key={d.key} className="flex h-full min-w-0 flex-1 items-end" data-tip={t("conversation.agentUsage.dayTip", { day: d.key.slice(5), amount: amount(d), tokens: tokens(d.tokens) })} data-agent-usage-day={d.key}>
              <div className={`w-full rounded-t-xs ${i === usage.days.length - 1 ? "bg-accent" : "bg-accent/45"}`} style={{ height: shares[i]! > 0 ? `max(2px, ${(shares[i]! * 100).toFixed(1)}%)` : "0" }} />
            </div>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-meta/[inherit] text-subtle tabular-nums">
          <span>{usage.days[0]?.key.slice(5)}</span>
          <span>{t("conversation.agentUsage.today")}</span>
        </div>
      </section>
      <section className={RULE} data-agent-usage-models="">
        <h3 className="mb-1 text-xs font-semibold">{t("conversation.agentUsage.byModel")}</h3>
        <ul className="divide-y divide-border">
          {usage.models.map((m) => {
            const share = monthCost > 0 ? (m.cost ?? 0) / monthCost : usage.month.tokens > 0 ? m.tokens / usage.month.tokens : 0;
            return (
              <li key={m.key} className="py-1.5" data-agent-usage-model={m.key}>
                <div className="flex min-w-0 items-baseline gap-2 text-ui/[inherit]">
                  <span className="min-w-0 flex-1 truncate" title={m.key || undefined}>{m.key ? modelName(m.key) || m.key : t("conversation.agentUsage.noModel")}</span>
                  <span className="shrink-0 text-meta/[inherit] text-subtle tabular-nums">{m.cost !== null ? tokens(m.tokens) : null}</span>
                  <span className="shrink-0 tabular-nums" data-tip={amountTip(m)}>{amount(m)}{m.unpriced && <span className="text-warn-text">*</span>}</span>
                </div>
                <div className="mt-1 h-0.5 bg-surface-2"><div className="h-full bg-accent/60" style={{ width: `${(share * 100).toFixed(1)}%` }} /></div>
              </li>
            );
          })}
        </ul>
      </section>
      {usage.unpriced && <p className="text-meta/[inherit] text-subtle" data-agent-usage-unpriced="">{t(usage.month.cost === null ? "pane.spend.unpricedAll" : "pane.spend.unpriced")}</p>}
    </div>
  );
}

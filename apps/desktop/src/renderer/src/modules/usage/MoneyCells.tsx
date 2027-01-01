// 美元 + 原币 on the 用量 page (owner 2026-12-11): a row's cost with its original currency under it, and a balance in its
// own currency with ≈ USD after it. Rates and days come from lib/originalCost.
import type { SpendOriginal } from "@cutex-desktop/cutex-client/spend";
import type { QuotaGauge } from "../../../../shared/ipc";
import { useI18n } from "../../i18n";
import { formatBalance } from "../../lib/quota";
import { balanceUsdOf, rateNote } from "../../lib/originalCost";
import { formatMoney } from "./chart";

/**
 * A series' cost (美元 + 原币, owner 2026-12-11; layout B chosen 2026-12-12): the report's amount (USD) on top; priced in
 * one other currency, that amount under it, small and grey (hover: the rate and its day) — so the column, its share
 * bars and its order all read in USD. Otherwise the report's amount alone. 「*」: part of the series has no price.
 */
export function CostCell({ cost, currency, original, unpriced }: { cost: number | undefined; currency: string; original: SpendOriginal | null | undefined; unpriced: boolean }) {
  const { t } = useI18n();
  if (cost === undefined) return <>—</>;
  const other = original && original.currency !== currency ? original : null;
  const lead = formatMoney(cost, currency);
  const sub = other ? formatMoney(other.amount, other.currency) : null;
  return (
    <span className="inline-flex flex-col items-end leading-tight" data-usage-cost="" data-usage-lead={currency}>
      {/* 「*」 hangs past the right edge, so the amounts of every row stay aligned. */}
      <span className="relative whitespace-nowrap">
        {lead}
        {unpriced && <span className="absolute left-full pl-px text-warn" data-usage-unpriced="" data-tip={t("pane.spend.unpriced")}>*</span>}
      </span>
      {sub && (
        <span className="whitespace-nowrap text-xs text-subtle" data-usage-original={other!.currency} data-tip={rateNote(other!, t)}>
          {sub}
        </span>
      )}
    </span>
  );
}

/**
 * A balance (owner 2026-12-11): its own currency first (¥45.20), then grey 「≈ $6.28」 when cutex gives the USD value
 * (`balanceUsd`; hover: the rate). Older hosts: the balance as before.
 */
export function BalanceText({ g }: { g: QuotaGauge }) {
  const { t } = useI18n();
  const usd = balanceUsdOf(g);
  const n = Number(g.balance);
  // cutex sends the balance as text, with or without its symbol (「¥45.22」): a bare number gets the currency's.
  const own = usd && g.balance !== null && Number.isFinite(n) && g.balance.trim() !== "" ? formatMoney(n, usd.currency) : formatBalance(g.balance);
  return (
    <span className="col-span-3 flex items-baseline gap-2 font-medium" data-usage-balance="">
      <span>{own}</span>
      {usd && (
        <span className="text-xs font-normal text-subtle" data-usage-balance-usd="" data-tip={rateNote(usd, t)}>
          {t("usage.original.approx", { amount: formatMoney(usd.amount, "USD") })}
        </span>
      )}
    </span>
  );
}

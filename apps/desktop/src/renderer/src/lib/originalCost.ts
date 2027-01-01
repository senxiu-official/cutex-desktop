// 美元 + 原币 (owner 2026-12-11): an amount priced in another currency (cutex `originalCost`, e.g. DeepSeek's CNY prices)
// shows in USD, with the original amount as a second, smaller line; the rate and its day are in a tip. Sums of several
// rows stay USD only. A balance is the other way round: its own currency first, ≈ USD after it. Non-component file.
import { originalRate, rateText, type SpendOriginal } from "@cutex-desktop/cutex-client/spend";
import type { QuotaGauge } from "../../../shared/ipc";

type T = (key: "usage.original.rate" | "usage.original.rateUndated" | "usage.original.rateConfig" | "usage.original.rateMixed", params?: Record<string, string>) => string;

/** "12-11" from "2026-12-11"; null when not a day. */
const dayText = (d: string | null | undefined): string | null => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(5, 10) : null);

/** 「按 1 USD = 7.20 CNY 换算（12-11 汇率）」: how an original amount and its USD relate. */
export function rateNote(o: Pick<SpendOriginal, "currency" | "rate" | "rateDate" | "rateSource">, t: T): string {
  const rate = originalRate(o as SpendOriginal);
  if (rate === null) return t("usage.original.rateMixed");
  const p = { rate: rateText(rate), currency: o.currency };
  if (o.rateSource === "config") return t("usage.original.rateConfig", p);
  const date = dayText(o.rateDate);
  return date ? t("usage.original.rate", { ...p, date }) : t("usage.original.rateUndated", p);
}

/** cutex usage-pricing: a balance's own currency and its USD value (`balanceUsd`), when the reader knows them. */
export interface BalanceUsd {
  currency: string;
  amount: number;
  rate: number;
  rateDate?: string | null;
  rateSource?: string | null;
}

/** The USD value of a balance gauge in another currency, or null (USD balances, older hosts). */
export function balanceUsdOf(g: QuotaGauge): BalanceUsd | null {
  const cur = g.balanceCurrency;
  const usd = g.balanceUsd;
  if (!cur || cur === "USD" || !usd || typeof usd.amount !== "number" || !Number.isFinite(usd.amount) || typeof usd.rate !== "number" || !(usd.rate > 0)) return null;
  return { currency: cur, amount: usd.amount, rate: usd.rate, rateDate: usd.rateDate ?? null, rateSource: usd.rateSource ?? null };
}

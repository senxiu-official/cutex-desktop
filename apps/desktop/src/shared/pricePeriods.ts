// cutex `usage-price-periods` (`GET /v2/usage/price-periods?profile=&model=`, owner 2026-12-11): whether a provider prices
// lower right now (DeepSeek's off-peak hours, half price) and until when. Empty `providers`: no time-of-day pricing
// applies to that profile / model. The conversation header's 花费 shows a 低价 mark from it (lib/pricePeriod).

export const PRICE_PERIODS_FEATURE = "usage-price-periods";

export interface PricePeriod {
  profileId?: string | null;
  profile?: string | null;
  provider: string;
  /** `offpeak`: the lower price applies now; `standard`: the usual price. */
  period: "offpeak" | "standard" | (string & {});
  /** The price multiplier now (0.5 = half price, 1 = standard). */
  discount?: number | null;
  /** When the current period ends (RFC 3339). */
  until?: string | null;
  /** In a standard period: when the next off-peak period starts (RFC 3339). */
  nextOffpeakAt?: string | null;
}

export interface PricePeriods {
  providers: PricePeriod[];
}

/** Profile / model of the query: what cutex accepts (1–200 characters, no control characters). */
export const pricePeriodParam = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 && v.length <= 200 && !/[\u0000-\u001f]/.test(v) ? v : undefined);

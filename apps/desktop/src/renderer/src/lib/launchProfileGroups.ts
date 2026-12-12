// The launch openings of New Agent and Quick chat (owner 2026-12-04: 「改成服务商下不同 profile，profile 最好还同时
// 显示额度」, replacing the provider portraits): Profiles grouped under their provider, each with its quota. Pure parts;
// components/LaunchProfileGroups draws them. Quota comes from the host (cutex per-profile quota, store / lib/targetHost),
// read through lib/quota — nothing is computed here beyond choosing what one line shows.
import type { ProfileItem, QuotaGauge } from "../../../shared/ipc";
import { PROVIDER_LABEL, profileProvider } from "./provider";
import { PORTRAIT_ORDER, portraitProvider } from "./launchPortraits";
import { formatBalance, gaugeShortLabel, quotaGaugeNow, quotaPercent, remainingRatio, resetsInCompact, type QuotaView } from "./quota";

export interface ProfileGroup {
  key: string;
  /** The provider's name; null = not known (the 其他 group). */
  label: string | null;
  profiles: ProfileItem[];
}

/** Groups: the launcher's provider order (GLM, Kimi, Gemini, Codex, Claude, DeepSeek), then any other provider in host
 *  order, unknown last; Profiles keep the host's (owner) order. */
export function profileGroups(profiles: readonly ProfileItem[]): ProfileGroup[] {
  const groups = new Map<string, ProfileGroup>();
  for (const p of profiles) {
    const provider = profileProvider(p);
    const known = portraitProvider(provider);
    const key = known ?? provider ?? "other";
    const group = groups.get(key) ?? { key, label: known ? PROVIDER_LABEL[known] : provider ? PROVIDER_LABEL[provider] : null, profiles: [] };
    group.profiles.push(p);
    groups.set(key, group);
  }
  const order = PORTRAIT_ORDER as readonly string[];
  const rank = (g: ProfileGroup) => (order.includes(g.key) ? order.indexOf(g.key) : g.key === "other" ? order.length + 1 : order.length);
  return [...groups.values()].sort((a, b) => rank(a) - rank(b));
}

/** What a Profile's row says about its quota. */
export type LaunchQuota =
  /** Not read yet (the host has not answered). */
  | { kind: "loading" }
  /** The host reports nothing usable for it (no reader, an error, every gauge unknown). */
  | { kind: "none" }
  /** The tightest window: its percentage in the owner's view, its reset countdown, and how low it is. */
  | { kind: "window"; percent: number; reset: string; tone: "ok" | "warn" | "danger"; title: string }
  /** Only a balance (API-key Profiles: DeepSeek, Moonshot …). */
  | { kind: "balance"; text: string; title: string };

/** The line's colour: by what is LEFT, the composer's and usage page's cut-offs (40 % / 15 %). */
export function quotaTone(remaining: number): "ok" | "warn" | "danger" {
  return remaining < 0.15 ? "danger" : remaining < 0.4 ? "warn" : "ok";
}

/**
 * One line for a Profile's gauges: the window gauge with the least left (past-reset ones count as unknown), else the
 * first balance; `title` lists every readable gauge. undefined gauges = still loading.
 */
export function launchQuota(gauges: readonly QuotaGauge[] | undefined, view: QuotaView, now = Date.now()): LaunchQuota {
  if (gauges === undefined) return { kind: "loading" };
  const live = gauges.filter((g) => !g.error).map((g) => quotaGaugeNow(g, now));
  const windows = live.filter((g) => g.kind === "window" && remainingRatio(g) !== null);
  const balances = live.filter((g) => g.kind === "balance" && g.balance !== null);
  const parts = [
    ...windows.map((g) => `${gaugeShortLabel(g)} ${quotaPercent(g, view)}%${g.resetAt ? ` · ${resetsInCompact(g.resetAt, now)}` : ""}`),
    ...balances.map((g) => `${gaugeShortLabel(g)} ${formatBalance(g.balance)}`),
  ];
  const title = parts.join("\n");
  if (windows.length) {
    const tight = windows.reduce((a, b) => (remainingRatio(b)! < remainingRatio(a)! ? b : a));
    return { kind: "window", percent: quotaPercent(tight, view)!, reset: resetsInCompact(tight.resetAt, now), tone: quotaTone(remainingRatio(tight)!), title };
  }
  if (balances.length) return { kind: "balance", text: formatBalance(balances[0]!.balance, true), title };
  return { kind: "none" };
}

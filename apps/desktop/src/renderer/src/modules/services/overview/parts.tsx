// Small pieces every part of the Services overview shares: the status mark, the state word, the stop policy, the
// purpose tag, the auto-sleep-paused note, the memory / CPU cell and the row's quiet facts.
import { Icon } from "@cutex-desktop/ui-icons";
import type { ServiceView } from "../../../../../shared/ipc";
import { InfoTip } from "../../../components/settings/Form";
import { useI18n } from "../../../i18n";
import { withCode } from "../../../lib/unknownCode";
import { purposeWords } from "./words";
import { relativeAt, absoluteAt } from "../serviceTime";
import { IDLE_PRESETS, kindHint, kindWords, lifecycleState, policyHint, policyWords, PRESET_WORDS, stateWords, stopPolicy, type IdlePreset } from "../lifecycle";
import { blockedReason, cpuText, formatBytes, isWaste, kindIconOf, markOf, neverStops, processUsage } from "../overview";
import { isWorker } from "../../../lib/serviceWorker";
import { Tag } from "../../../components/Tag";
import { WorkerBadge } from "../../../components/WorkerBadge";
import type { OverviewApi, Row } from "./api";
import { HostMark } from "../../../components/HostMark";
import type { HostLook } from "../../../lib/hostScope";

const DOT = { warn: "bg-warn", danger: "bg-danger" } as const;

/**
 * The leading mark (owner 2026-12-06): a fixed 16 px slot with the kind's icon (monochrome, one size), so names start at
 * one x. Normal is quiet: running shows the icon alone; sleeping or stopped dims it; only starting / waking (amber) and
 * failed / unreachable (red) carry a small dot on its corner — a static page a red one when it cannot be served, an
 * external link none (its state is in words).
 */
export function StatusMark({ s, dim = false }: { s: ServiceView; dim?: boolean }) {
  const m = markOf(s);
  const badge = m.glyph === "dot" ? (m.tone === "warn" || m.tone === "danger" ? m.tone : null) : m.glyph === "page" && m.tone === "danger" ? "danger" : null;
  const faded = dim || (m.glyph === "dot" && m.tone === "idle");
  return (
    <span aria-hidden data-service-mark={m.glyph === "dot" ? m.tone : `${m.glyph}-${m.tone}`} data-service-kind-icon={kindIconOf(s)}
      className={`relative inline-flex size-4 shrink-0 items-center justify-center text-foreground`}>
      <span className={`inline-flex ${faded ? "opacity-45" : ""}`}><Icon name={kindIconOf(s)} size="md" /></span>
      {badge && <span data-service-badge={badge} className={`absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-background ${DOT[badge]}`} />}
    </span>
  );
}

/** The state in words, never truncated; an unknown health keeps its code (lifecycle stateWords). Running is muted. */
export function StateWord({ s, className = "" }: { s: ServiceView; className?: string }) {
  const { t } = useI18n();
  const tone = markOf(s).tone;
  const color = tone === "danger" ? "text-danger" : tone === "warn" ? "text-warn-text" : tone === "ok" ? "text-muted" : "text-subtle";
  return <span data-service-state={lifecycleState(s)} className={`shrink-0 whitespace-nowrap ${color} ${className}`}>{stateWords(t, s)}</span>;
}

/**
 * The stop policy as plain text hugging its words (owner 2026-12-06): 永久 amber, others muted, and only 永久且闲置 (the
 * row to act on) a small tinted chip. Then its timing, muted: 「24 小时 · 19 小时后休眠」, 「临时 · 空闲 2 小时 · 2 小时后
 * 回收」 — without `timing` (narrow) that goes in the tooltip. Where the owner may change it, the words are a select.
 * Nothing for a static page or an external service (no 「不适用」).
 */
export function PolicyCell({ row, ov, timing = true }: { row: Row; ov: OverviewApi; timing?: boolean }) {
  const { t } = useI18n();
  const s = row.item;
  const p = stopPolicy(s, ov.idleOn(row.hostId));
  if (p.kind === "none") return null;
  const always = neverStops(s, ov.idleOn(row.hostId));
  const waste = isWaste(s, ov.now, ov.idleOn(row.hostId));
  const tone = waste ? "rounded-chip bg-warn/15 px-1.5 font-medium text-warn-text" : always ? "font-medium text-warn-text" : "text-muted";
  const when = ov.timing(row);
  const hint = [policyHint(t, p, isWorker(s)), !timing && when ? `${when.text} · ${when.title}` : when?.title].filter(Boolean).join("\n");
  const after = timing && when && (
    <>
      <span aria-hidden className="shrink-0 text-subtle">·</span>
      <span data-service-timing="" data-service-reclaim={when.reclaim ?? undefined} title={when.title} className={`min-w-0 truncate ${when.warn ? "text-warn-text" : "text-subtle"}`}>{when.text}</span>
    </>
  );
  const box = "inline-flex min-w-0 max-w-full items-baseline gap-1 whitespace-nowrap text-caption";
  if ((p.kind === "preset" || p.kind === "presetUnknown") && ov.policyEditable(row)) {
    // An unknown preset is the select's own shown value 「其他策略（code）」 (the raw code stays visible).
    const unknown = p.kind === "presetUnknown" ? policyWords(t, p) : null;
    return (
      <span className={box}>
        <select data-service-policy="" data-policy-code={unknown ? "" : undefined} data-forever={always || undefined} data-waste={waste || undefined} value={p.kind === "preset" ? p.preset : ""} title={unknown ? `${unknown} · ${hint}` : hint}
          aria-label={t("services.policy.change", { name: s.displayName || s.slug })}
          onClick={(e) => e.stopPropagation()} onChange={(e) => ov.setPreset([row], e.currentTarget.value as IdlePreset)}
          className={`min-w-0 max-w-full shrink-0 cursor-pointer appearance-none truncate border-0 bg-transparent text-caption outline-none [field-sizing:content] hover:underline hover:decoration-dotted focus-visible:ring-2 focus-visible:ring-accent/40 ${tone}`}>
          {unknown && <option value="" disabled>{unknown}</option>}
          {IDLE_PRESETS.map((preset) => <option key={preset} value={preset}>{t(PRESET_WORDS[preset])}</option>)}
        </select>
        {after}
      </span>
    );
  }
  return (
    <span className={box}>
      <span data-service-policy={p.kind} data-forever={always || undefined} data-waste={waste || undefined} title={`${policyWords(t, p)} · ${hint}`} className={`min-w-0 shrink-0 truncate ${tone}`}>{policyWords(t, p)}</span>
      {after}
    </span>
  );
}

/**
 * The kind as a filled tag after the name (后台应用 / 静态页 / 外部链接 / 集成; an unknown kind with its code); a web
 * service, the default, has none.
 */
export function KindTag({ s }: { s: ServiceView }) {
  const { t } = useI18n();
  if (s.runtime === "managed") return null;
  if (isWorker(s)) return <WorkerBadge />;
  const words = s.runtime === "external" ? t("services.ov.kindTag.external") : kindWords(t, s);
  return <Tag data-service-kind-tag={s.runtime} title={kindHint(t, s)} className="max-w-32 truncate">{words}</Tag>;
}

/** The purpose as a small outlined tag (the kind tag is filled) that filters the list by it. */
export function PurposeTag({ purpose, ov }: { purpose: string; ov: OverviewApi }) {
  const { t } = useI18n();
  const on = ov.purpose === purpose;
  return (
    <button type="button" data-service-purpose={purpose} aria-pressed={on} title={t("services.ov.purpose.filter")}
      onClick={(e) => { e.stopPropagation(); ov.setPurpose(on ? null : purpose); }}
      className={`shrink-0 whitespace-nowrap rounded-chip border px-1 text-caption ${on ? "border-accent/40 text-accent" : "border-border text-subtle hover:text-muted"}`}>
      {purposeWords(t, purpose)}
    </button>
  );
}

/** idleBlockedReason: a quiet warning; the known code's reason in (i), an unknown code inline. */
/** `compact`: the mark and its (i) only, the words on hover (the status column of a wide row; known codes only). */
export function BlockedNote({ s, compact = false }: { s: ServiceView; compact?: boolean }) {
  const { t } = useI18n();
  const code = blockedReason(s);
  if (!code) return null;
  const known = code === "usage_ledger_unreadable";
  return (
    <span data-service-blocked={code} className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap text-caption text-warn-text">
      {compact
        ? <span className="inline-flex" title={known ? t("services.ov.blocked") : withCode(t, t("services.ov.blocked"), code)} aria-label={t("services.ov.blocked")}><Icon name="paused" size="xs" /></span>
        : <><Icon name="paused" size="xs" />{known ? t("services.ov.blocked") : withCode(t, t("services.ov.blocked"), code)}</>}
      <InfoTip>{t(known ? "services.ov.blocked.ledger" : "services.ov.blocked.other")}</InfoTip>
    </span>
  );
}

/** Memory (and CPU) a running process reports; nothing when the host does not sample it (the strip says so). */
export function UsageCell({ s, now }: { s: ServiceView; now: number }) {
  const { t } = useI18n();
  const use = processUsage(s, now);
  if (!use) return null;
  const cpu = use.cpuPercent != null ? cpuText(use.cpuPercent) : null;
  const parts = [use.rssBytes != null ? formatBytes(use.rssBytes) : null, cpu ? t("services.ov.cpu", { n: cpu.percent }) : null].filter(Boolean);
  const title = [cpu && t("services.ov.cpu.cores", { n: cpu.cores }), use.sampledAt && t(use.stale ? "services.ov.sampledAt.stale" : "services.ov.sampledAt", { time: absoluteAt(use.sampledAt) ?? "" })].filter(Boolean).join("\n");
  return <span data-service-usage={use.stale ? "stale" : ""} title={title || undefined} className={`shrink-0 whitespace-nowrap text-caption tabular-nums ${use.stale ? "text-subtle opacity-60" : "text-muted"}`}>{parts.join(" · ")}</span>;
}

/** 上次访问 N 前 (cutex-forwarded visits); a background program has none to count. */
export function LastVisit({ s, now, warn = false, bare = false }: { s: ServiceView; now: number; warn?: boolean; bare?: boolean }) {
  const { t, locale } = useI18n();
  if (isWorker(s)) return null;
  const when = s.lastTrafficAt ? relativeAt(s.lastTrafficAt, now, locale) : "";
  return (
    <span data-service-visit={s.lastTrafficAt ? "" : "none"} title={[absoluteAt(s.lastTrafficAt), t("services.lastUsed.hint")].filter(Boolean).join("\n")}
      className={`shrink-0 whitespace-nowrap text-caption ${warn ? "font-medium text-warn-text" : "text-subtle"}`}>
      {when ? (bare ? when : t("services.ov.lastVisit", { time: when })) : t("services.ov.lastVisit.none")}
    </span>
  );
}

/**
 * Which host a row is on, only while the list holds rows of more than one host (ov.marks). Compact — the colour dot and
 * the host's name cut at 7rem, the whole name in the tooltip — and it gives way before the service name does (down to
 * the dot alone). Place it after the name.
 */
export function HostChip({ host }: { host: Pick<HostLook, "label" | "color" | "indicator"> }) {
  return (
    <span data-service-host={host.label} className="inline-flex min-w-[15px] max-w-28 shrink-[20] overflow-hidden">
      <HostMark host={host} className="max-w-full" />
    </span>
  );
}

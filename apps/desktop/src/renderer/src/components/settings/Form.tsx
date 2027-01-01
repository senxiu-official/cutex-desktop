// Form primitives shared by the Settings pages (docs/research/settings-audit-20261008.md §4).
//
// Save semantics — exactly three, one per field:
//   • immediate: Toggle / Segmented / Select apply on change;
//   • on commit: TextField / NumberField apply on Enter or blur (never per keystroke);
//   • draft + save bar: multi-field forms that validate together (Profile detail).
// Rows: every setting is a `SettingRow` (label + hint | control column | reset slot), so controls
// line up on one right edge on every page; entity lists use `ListRow` with click-twice removal.
import { Children, Component, cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ErrorInfo, type ReactElement, type ReactNode } from "react";
import { ReasonButton } from "../ReasonButton";
import { ArmedButton } from "../ArmedButton";
import { Icon } from "@cutex-desktop/ui-icons";
import { createPortal } from "react-dom";
import { bridge } from "../../bridge";
import { CARD_FLAGS } from "../../lib/narrowCard";
import { dataFlags, useSizeFlags } from "../../lib/sizeFlags";
import { Check } from "lucide-react";
import { useI18n } from "../../i18n";
import { isImeComposing } from "../../lib/ime";
import { graphemeCount } from "../../lib/graphemes";
import { usePending } from "../../lib/usePending";
import { FIELD_W } from "../../lib/fieldWidths";
import { parseClamped, radioKeyTarget, RowA11yContext, useRowA11y } from "../../lib/formA11y";
import { useLayoutView } from "../../lib/userLayoutView";
import { pageSynced, useSettingsSync } from "../../lib/settingsSync/view";
import type { SettingsAgents, SettingsSource } from "../../lib/settingsNav";
import { SETTINGS_EFFECT_EXEMPTIONS } from "../../lib/settingsEffectPolicy";
import { useTargetHostId } from "../../lib/targetHost";
import { useApp } from "../../store";
import { Tag } from "../../components/Tag";
import { btn, btnFace, btnShape, type ButtonSize } from "../Button";
import { AgentTimingIcon } from "./AgentTimingIcon";
import { EntitySelect } from "../EntitySelect";
import type { EntityRef } from "../../lib/entityIcon";
import { placeTip } from "../../lib/tips";
import { useOwnerWindow } from "../../lib/ownerContext";
import { ownerWindowOf, resizeObserverFor } from "../../lib/ownerWindow";
import { FILTER_FROM } from "../../lib/listFilter";
import { settingsControlChanged } from "../../lib/settingsDrafts";
import { ModuleSourceContext, PageHeadSlotContext, SettingsShellContext, ShellGroupContext } from "../../lib/settingsShellContext";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-1 focus-visible:ring-offset-surface";
const FIELD = "rounded-md border border-border bg-background px-2 py-1 text-ui outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-50";
/** A Select in a toolbar or filter row beside 28 px controls (search filters, a card's tab pick): FIELD's frame, caption text. */
const FIELD_SM = "h-7 rounded-md border border-border bg-background px-1.5 text-caption outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-50";

/** `data-*` attributes a Select passes to its native select (tests and page code find it by them). */
type DataAttrs = { [key: `data-${string}`]: string | undefined };

/** Where a page's (or section's) settings live: this machine, the target host's cutex (lib/targetHost: Settings' host), or its codex config. */
export function SourceTag({ source }: { source: SettingsSource }) {
  const { t } = useI18n();
  const hostId = useTargetHostId();
  const host = useApp((s) => s.hosts?.hosts.find((h) => h.id === hostId)?.label) ?? "—";
  const memoryHost = useLayoutView(s => s.memoryHost?.label) ?? "—";
  const label = source === "person" ? t("layoutMemory.scope", { host: memoryHost }) : source === "local" ? t("settings.source.local") : t(source === "host" ? "settings.source.host" : "settings.source.codex", { host });
  const title = source === "person" ? t("layoutMemory.hint") : source === "local" ? t("settings.source.localHint") : t(source === "host" ? "settings.source.hostHint" : "settings.source.codexHint", { host });
  const tone = source === "local" ? "bg-surface-2 text-muted" : "bg-accent/12 text-accent";
  return (
    <span title={title} className={`inline-flex h-5 shrink-0 items-center rounded px-1.5 text-caption/[inherit] whitespace-nowrap ${tone}`}>
      {label}
    </span>
  );
}

/** 「已同步」 (design 056 §12): some settings of this page follow the person on this computer; opens Settings → 你. */
function SyncedChip({ page }: { page: string }) {
  const { t } = useI18n();
  const synced = useSettingsSync((s) => pageSynced(s, page));
  const host = useSettingsSync((s) => s.memoryHost?.label ?? "");
  if (!synced) return null;
  return (
    <button type="button" data-settings-synced="" title={t("settingsSync.chip.hint", { host })} onClick={() => useApp.getState().openSettings("me", { anchor: "settings-sync" })} className={`inline-flex h-5 shrink-0 items-center gap-1 rounded bg-accent/12 px-1.5 text-caption/[inherit] whitespace-nowrap text-accent hover:bg-accent/20 ${FOCUS}`}>
      <Icon name="synced" size="xs" />{t("settingsSync.chip")}
    </button>
  );
}

/** Every field states its effect. Read-only values keep scope only; navigation contributes neither axis. */
export type SettingEffect = { agents: SettingsAgents; source: SettingsSource | readonly SettingsSource[]; allHosts?: boolean; readOnly?: boolean; navigation?: boolean };
type Timing = SettingsAgents | "mixed";
type Scope = string;
type RowMetadata = Partial<SettingEffect> & { hostId?: string; sourceKey?: string };
function sourceKey(source: SettingEffect["source"] | undefined): string | undefined {
  return Array.isArray(source) ? [...new Set(source)].sort().join("|") : source as SettingsSource | undefined;
}
function scopeOf(row: RowMetadata): Scope | undefined {
  if (row.allHosts) return "allHosts";
  return sourceKey(row.source)?.split("|").map(source => source === "local" || source === "person" ? source : `${source}:${row.hostId ?? ""}`).sort().join("|");
}

type MetadataReport = (id: string, value: RowMetadata | null) => void;
const PageMetadataReportContext = createContext<MetadataReport | null>(null);
const CardMetadataReportContext = createContext<readonly MetadataReport[]>([]);
/**
 * What an enclosing header already says (docs/design/settings-rules.md 「标签只说一次」): the timing, the place (or the
 * page's most common place, `scopeBaseline`), and `statedHost` — the host the page header's switcher names, so a place
 * on it leaves the host's name out.
 */
const EffectPlacementContext = createContext<{ timingStated: boolean; scopeStated: boolean; scopeBaseline?: Scope; statedHost?: string }>({ timingStated: false, scopeStated: false });
const FormFieldsContext = createContext(false);
/**
 * Markers beside a button in a toolbar (SettingsGroup around one button; owner 2026-12-23, 设置 › 账号): a place chip
 * is its icon alone, its words the app tip, so a marker never reads as one more button.
 */
const InlineMarkerContext = createContext(false);

/** One-shot drafts are form fields, not settings: no scope/effect badges or metadata summaries.
 * Labels sit above their controls so creation forms and dialogs fit narrow panes too. */
export function FormFields({ children }: { children: ReactNode }) {
  return <FormFieldsContext value={true}>{children}</FormFieldsContext>;
}

/**
 * A popup over a settings page whose controls confirm one action (e.g. 技能 → 复制到…'s dialog), not settings of the
 * page: its declarations stay off the page's and cards' summaries, so opening it never moves the place tags.
 */
export function DetachedSettings({ children }: { children: ReactNode }) {
  return <PageMetadataReportContext value={null}><CardMetadataReportContext value={[]}>{children}</CardMetadataReportContext></PageMetadataReportContext>;
}

function summarize(rows: ReadonlyMap<string, RowMetadata>) {
  const values = [...rows.values()];
  const editable = values.filter(row => !row.readOnly);
  const timings = new Set(editable.map(row => row.agents));
  const scopes = new Set(values.map(scopeOf));
  return {
    timing: !editable.length ? undefined : timings.size === 1 && !timings.has(undefined) ? editable[0]!.agents : "mixed" as const,
    scope: !values.length ? undefined : scopes.size === 1 && !scopes.has(undefined) ? scopes.values().next().value : "mixed" as const,
  };
}

function useMetadataRows() {
  const [rows, setRows] = useState<ReadonlyMap<string, RowMetadata>>(new Map());
  const report = useCallback<MetadataReport>((id, value) => {
    setRows(previous => {
      const old = previous.get(id);
      if (previous.has(id) === !!value && old?.agents === value?.agents && old?.readOnly === value?.readOnly && old?.sourceKey === value?.sourceKey && old?.allHosts === value?.allHosts && old?.hostId === value?.hostId) return previous;
      const next = new Map(previous);
      if (value) next.set(id, value); else next.delete(id);
      return next;
    });
  }, []);
  return [rows, report] as const;
}

function useRowMetadata(value: RowMetadata | null) {
  const form = useContext(FormFieldsContext);
  const id = useId();
  const page = useContext(PageMetadataReportContext);
  const card = useContext(CardMetadataReportContext);
  const memoryHost = useLayoutView(s => s.memoryHost?.label);
  const targetHostId = useTargetHostId();
  const key = sourceKey(value?.source);
  const hostId = key && key !== "local" && !value?.allHosts ? targetHostId : undefined;
  const active = !form && value !== null && !value.navigation;
  const agents = value?.agents, source = value?.source, allHosts = value?.allHosts, readOnly = value?.readOnly;
  useLayoutEffect(() => {
    const metadata = active ? { agents, source, allHosts, readOnly, hostId, sourceKey: key } : null;
    page?.(id, metadata); for (const report of card) report(id, metadata);
    return () => { page?.(id, null); for (const report of card) report(id, null); };
  }, [page, card, id, active, agents, key, allHosts, readOnly, hostId]);
  return hostId;
}
/** Host selection is navigation, never an effect declaration. */
const CHIP = "inline-flex h-[18px] shrink-0 items-center gap-1 rounded-chip px-1.5 text-caption leading-none whitespace-nowrap";
// warn / danger: Settings → 模块 tags (modules/moduleTags.ts): a risk or a failure, explained in the same popover.
const CHIP_TONE = { plain: "bg-surface-2 text-muted", quiet: "bg-surface-2 text-subtle", host: "bg-accent-soft text-accent", agents: "bg-attention-soft text-warn-text", warn: "bg-warn/15 text-warn-text", danger: "bg-danger/12 text-danger" } as const;

/** A scope chip: a click floats a short explanation under it; an outside click or Esc closes it. */
export function ScopeChip({ tone, icon, label, title, body, timing }: { tone: keyof typeof CHIP_TONE; icon: ReactNode; label: string; title: string; body: string; timing?: { kind: Timing; presentation: "header" | "row"; short: string } }) {
  const win = useOwnerWindow();
  const inline = useContext(InlineMarkerContext) && !timing;
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const visible = open || (!!timing && hovered);
  const ref = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const id = useId();
  useEffect(() => {
    if (!visible) return;
    const down = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node) && !pop.current?.contains(e.target as Node)) { setOpen(false); setHovered(false); }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); setHovered(false); }
    };
    win.document.addEventListener("mousedown", down);
    win.document.addEventListener("keydown", key);
    return () => {
      win.document.removeEventListener("mousedown", down);
      win.document.removeEventListener("keydown", key);
    };
  }, [visible, win]);
  // The popover lives in a portal, fixed under its chip (above it when there is no room below): each row's marker
  // strip is its own stacking context (relative z-10), so an in-row popover went under the next row's chips (owner
  // 2026-10-25: 「下次启动生效」's popover had 内置网页搜索's icon on top of it). In a modal <dialog> (the top layer) the
  // portal goes into that dialog, else into the body.
  useLayoutEffect(() => {
    setLayer(visible ? (ref.current?.closest("dialog") ?? win.document.body) : null);
  }, [visible, win]);
  useLayoutEffect(() => {
    if (!visible || !layer) { setAt(null); return; }
    const place = () => {
      const r = ref.current?.getBoundingClientRect();
      const box = pop.current;
      if (!r || !box) return;
      const w = box.offsetWidth;
      const h = box.offsetHeight;
      const left = Math.max(8, Math.min(r.left, win.innerWidth - w - 8));
      const below = r.bottom + 6;
      setAt({ left, top: below + h > win.innerHeight - 8 && r.top - 6 - h >= 8 ? r.top - 6 - h : below });
    };
    place();
    win.addEventListener("resize", place);
    win.addEventListener("scroll", place, true);
    return () => {
      win.removeEventListener("resize", place);
      win.removeEventListener("scroll", place, true);
    };
  }, [visible, layer, win]);
  return (
    // Not `relative`: the popover is a fixed portal, and a positioned chip inside a scroller that is not a stacking
    // context got a compositor layer of its own and trailed the text while scrolling (owner 2026-11-26, 设置 → 模块).
    <span ref={ref} className="inline-flex align-middle" onMouseEnter={timing ? () => setHovered(true) : undefined} onMouseLeave={timing ? () => setHovered(false) : undefined}>
      <button type="button" aria-label={timing || inline ? label : undefined} data-tip={inline ? label : undefined} data-scope-icon={inline ? "" : undefined} aria-expanded={visible} aria-controls={id} data-settings-agents={timing?.kind} data-timing-presentation={timing?.presentation} onClick={() => setOpen((v) => !v)} className={inline ? `inline-flex shrink-0 cursor-pointer items-center rounded p-0.5 ${tone === "host" ? "text-accent" : "text-subtle"} press hover:bg-hover ${FOCUS}` : timing ? `inline-flex shrink-0 cursor-pointer items-center gap-1 rounded p-0.5 text-xs font-normal ${timing.kind === "none" || timing.kind === "mixed" || timing.kind === "access" ? "text-subtle" : "text-warn-text"} press hover:bg-hover ${FOCUS}` : `${CHIP} ${CHIP_TONE[tone]} press-solid cursor-pointer hover:brightness-125 ${FOCUS}`}>
        {icon}
        {inline ? null : timing ? timing.presentation === "header" && <span className="text-muted">{timing.short}</span> : label}
      </button>
      {visible && layer && createPortal(
        // React events bubble through the portal to the chip: hovering the popover keeps it open.
        <span ref={pop} id={id} role="note" data-popover="" style={{ left: at?.left ?? 0, top: at?.top ?? 0, visibility: at ? "visible" : "hidden" }} className="float fixed z-[161] w-72 p-3 text-xs">
          <span className="mb-1 block font-medium text-foreground">{title}</span>
          <span className="block leading-relaxed text-muted">{body}</span>
        </span>,
        layer,
      )}
    </span>
  );
}

/**
 * Where the settings live (owner 2026-10-19, dev topic 标签设计): 本地桌面应用 / cutex 后端 · X /
 * Codex 运行时 · X — the place, never 「…设置」. On a page header, `except` (a card tagged elsewhere)
 * makes it 「混合：<place>」, and a page with no single place (each card tagged) says 混合设置.
 * A place on the host the page header's switcher names (EffectPlacementContext `statedHost`) leaves the host out
 * (「主机」, 「Codex 配置」): the header states the host once (owner 2026-11-28; docs/design/settings-rules.md).
 */
function WhereChip({ source, except, hostId: scopedHostId }: { source: SettingsSource | undefined; hostId?: string; except?: boolean }) {
  const { t } = useI18n();
  const memoryHost = useLayoutView(s => s.memoryHost?.label);
  const targetHostId = useTargetHostId();
  const { statedHost } = useContext(EffectPlacementContext);
  const hostId = scopedHostId ?? targetHostId;
  const short = !!statedHost && hostId === statedHost;
  const host = useApp((s) => s.hosts?.hosts.find((h) => h.id === hostId)?.label) ?? "—";
  if (except) source = undefined;
  if (source === "person") return <ScopeChip tone="plain" icon={<Icon name="local" size="xs" />} label={memoryHost ? t("layoutMemory.scope", { host: memoryHost }) : t("layoutMemory.local")} title={t("layoutMemory.title")} body={t("layoutMemory.hint")} />;
  if (source === "local") {
    // 「本地桌面应用」 (owner 2026-10-19: 「本机」 read oddly; it pairs with 「cutex 后端」). The same with or
    // without a local host in the list.
    return <ScopeChip tone="plain" icon={<Icon name="local" size="xs" />} label={t("settings.scope.local.label")} title={t("settings.scope.local.title")} body={t("settings.scope.local.body")} />;
  }
  if (source === "host" || source === "codex") {
    const label = short ? t(`settings.scope.${source}.short`) : t(`settings.scope.${source}.label`, { host });
    return <ScopeChip tone="host" icon={<Icon name="service" size="xs" />} label={label} title={t(`settings.scope.${source}.label`, { host })} body={t(`settings.scope.${source}.body`, { host })} />;
  }
  // A page whose cards each say where they live (通知).
  return <ScopeChip tone="plain" icon={<Icon name="mixed" size="xs" />} label={t("settings.scope.mixedTag")} title={t("settings.scope.mixedTag")} body={t("settings.scope.mixed")} />;
}

/**
 * Whether (and when) agents feel a setting. Uniform pages use one header label; mixed pages use row icons.
 * Behavior settings use the robot with a timing badge and a full popover. A setting agents do not feel
 * says nothing (owner 2026-11-07): the declaration stays, for the aggregation and the audit.
 */
function AgentsChip({ agents, presentation = "header" }: { agents: Timing; presentation?: "header" | "row" }) {
  const { t } = useI18n();
  if (agents === "none") return null;
  return <ScopeChip tone="plain" timing={{ kind: agents, presentation, short: t(`settings.scope.agents.${agents}.short`) }} icon={<AgentTimingIcon timing={agents} />} label={t(`settings.scope.agents.${agents}`)} title={t(`settings.scope.agents.${agents}.title`)} body={t(`settings.scope.agents.${agents}.body`)} />;
}

/** An MCP tool a card is about: its name and, optionally, one line of its own (what agents use it for). */
export interface CardTool {
  name: string;
  desc?: string;
}

/**
 * [MCP工具] (owner 2026-10-19): the popover's title names the tools, a fixed first line says the card holds
 * their settings, then each tool's own line (if it has one).
 */
function ToolsChip({ tools }: { tools: readonly CardTool[] }) {
  const { t } = useI18n();
  const title = tools.map((x) => x.name).join(" · ");
  const list = tools.map((x) => x.name).join(t("settings.scope.mcp.and"));
  const body = [t("settings.scope.mcp.body", { tools: list }), ...tools.flatMap((x) => (x.desc ? [x.desc] : []))].join(" ");
  return <ScopeChip tone="plain" icon={<Icon name="repaired" size="xs" />} label={t("settings.scope.mcp.label")} title={t("settings.scope.mcp.title", { tools: title })} body={body} />;
}

/** A marker is placed only by the shared renderer, using summarized row data. */
function EffectScope({ scope }: { scope: Scope }) {
  const { t } = useI18n();
  // A multi-place scope lists each place.
  if (scope.includes("|")) {
    return <span data-effect-scope-marker={scope} className="inline-flex flex-wrap items-center gap-1">
      {scope.split("|").map(part => <EffectScope key={part} scope={part} />)}
    </span>;
  }
  const [place, ...hostParts] = scope.split(":");
  const hostId = hostParts.join(":");
  const source = place === "host" || place === "codex" ? place : scope === "local" ? "local" : scope === "person" ? "person" : undefined;
  return <span data-effect-scope-marker={scope} className="inline-flex items-center">
    {scope === "allHosts" ? <ScopeChip tone="host" icon={<Icon name="service" size="xs" />} label={t("hostPicker.allHosts")} title={t("hostPicker.allHosts")} body={t("hostPicker.allHosts")} /> : <WhereChip hostId={hostId || undefined} source={source} />}
  </span>;
}

/** Whether `scope` is a place on `host` alone (cutex there or its Codex config). */
function onHost(scope: Scope | undefined, host: string | undefined): boolean {
  return !!scope && !!host && (scope === `host:${host}` || scope === `codex:${host}`);
}
function EffectMarkers({ agents, source, allHosts, readOnly, row = false }: RowMetadata & { row?: boolean }) {
  const form = useContext(FormFieldsContext);
  const placement = useContext(EffectPlacementContext);
  const hostId = useTargetHostId();
  const scope = scopeOf({source, allHosts, hostId});
  const showScope = !!scope && !placement.scopeStated && scope !== placement.scopeBaseline;
  const showTiming = !!agents && agents !== "none" && !placement.timingStated;
  if (form || readOnly || (!showScope && !showTiming)) return null;
  return <span className="relative z-10 col-span-full ml-1 inline-flex flex-wrap items-center gap-1 align-middle" data-effect-markers={row ? "row" : "card"}>
    {showScope && scope && <EffectScope scope={scope} />}
    {showTiming && agents && <AgentsChip agents={agents} presentation={row ? "row" : "header"} />}
  </span>;
}

/**
 * Shared page header: title, purpose and scope chips. `host`: the Settings host switcher (SettingsHostFrame
 * SettingsHostSwitcher) of a page with host settings: first in the scope row, and it states the host for the whole
 * page — the header's place chip and every card / row on that host leave the host's name out, and on a page whose
 * places differ the header names the most common place on that host (cards only tag what differs). `link`: a related page at the
 * header's end (the page item's `headerLink`, e.g. 运行时 → 后端更新). `back`: a way back above it all
 * (the page item's `backLink`, e.g. 主机 → ‹ 所有设备).
 */
export function SettingsPage({ page, title, hint, host, hostId, link, back, tabs, children }: { page?: string; title?: ReactNode; back?: ReactNode; /** The nav row's pages as tabs, above the title (lib/settingsNav NAV_TAB_SETS). */ tabs?: ReactNode; hint?: ReactNode; host?: ReactNode; /** The one host `host` shows (none while it shows 「全部主机」). */ hostId?: string; link?: ReactNode; children: ReactNode }) {
  const { t } = useI18n();
  const [rows, reportRows] = useMetadataRows();
  const summary = summarize(rows);
  const exemption = page ? SETTINGS_EFFECT_EXEMPTIONS[page] : undefined;
  const statedHost = host ? hostId : undefined;
  const statedLabel = useApp((s) => (statedHost ? s.hosts?.hosts.find((h) => h.id === statedHost)?.label : undefined));
  const scopes = new Map<Scope, number>();
  if ((exemption?.scope === "baseline" || statedHost) && summary.scope === "mixed") for (const row of rows.values()) {
    const scope = scopeOf(row);
    if (scope && (!statedHost || onHost(scope, statedHost))) scopes.set(scope, (scopes.get(scope) ?? 0) + 1);
  }
  const scopeBaseline = [...scopes].sort((a, b) => b[1] - a[1])[0]?.[0];
  const headerScope = scopeBaseline ?? summary.scope;
  const placement = { timingStated: !!summary.timing && summary.timing !== "mixed", scopeStated: !!summary.scope && summary.scope !== "mixed", scopeBaseline, statedHost };
  // In the settings column the header stays put above the page's nav row and scroller (components/Page PageBody `shell`).
  const headSlot = useContext(PageHeadSlotContext);
  const header = (
    <div data-settings-header data-settings-page={page} data-effect-exemption={exemption ? page : undefined} className={headSlot ? "space-y-1.5 pb-3" : "mb-5 space-y-1.5 border-b border-border/60 pb-3"}>
      {back && <div className="-mt-1 flex h-5 items-center">{back}</div>}
      {tabs}
      {title && <h1 className="text-base font-semibold text-foreground">{title}</h1>}
      {hint && <p className="text-ui/[inherit] text-muted">{hint}</p>}
      <div className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1.5">
        <div data-settings-scope={summary.scope} className="flex max-w-full flex-none flex-wrap items-center gap-1.5">
          {host && <span data-settings-header-host="" className="-ml-2 inline-flex min-w-0">{host}</span>}
          {/* The switcher picks what is edited, not what the window shows (feature inventory 2026-12-18, G): said once. */}
          {statedLabel && <span data-settings-header-host-note="" className="text-meta text-subtle">{t("settings.header.hostNote", { host: statedLabel })}</span>}
          <EffectPlacementContext value={{ timingStated: false, scopeStated: false, statedHost }}>{headerScope && <EffectScope scope={headerScope} />}</EffectPlacementContext>
          {summary.timing && <AgentsChip agents={summary.timing} />}
          {page && <SyncedChip page={page} />}
        </div>
        {link && <div data-settings-header-actions className="ml-auto flex min-w-0 max-w-full flex-[1_1_10rem] items-center justify-end">{link}</div>}
      </div>
    </div>
  );
  return <>
    {headSlot ? createPortal(header, headSlot) : header}
    <PageMetadataReportContext value={reportRows}><EffectPlacementContext value={placement}>{children}</EffectPlacementContext></PageMetadataReportContext>
  </>;
}

/**
 * Names the place once for a run of settings outside a SettingsPage (e.g. the 项目 page's 设置 tab): one scope chip on
 * top, and rows / sections whose scope is that place drop their own chip; a row that also lives elsewhere (e.g. host +
 * this device) keeps its full marker. Owner 2026-11-25: 「主机 · HOST」 on every row read as noise.
 */
export function ScopeBaseline({ source, children }: { source: SettingsSource; children: ReactNode }) {
  const parent = useContext(EffectPlacementContext);
  const hostId = useTargetHostId();
  const scope = scopeOf({ source, hostId });
  return <>
    {scope && !parent.scopeStated && <div data-scope-baseline={scope} className="mb-3 flex items-center"><EffectScope scope={scope} /></div>}
    <EffectPlacementContext value={{ ...parent, scopeBaseline: scope }}>{children}</EffectPlacementContext>
  </>;
}

/** Shared placement for styled settings sections and existing dashboard cards. */
function useCardEffects(hasTitle = true) {
  const [rowMetadata, reportMetadata] = useMetadataRows();
  const parentPlacement = useContext(EffectPlacementContext);
  const parentReports = useContext(CardMetadataReportContext);
  const reports = useMemo(() => [...parentReports, reportMetadata], [parentReports, reportMetadata]);
  const summary = summarize(rowMetadata);
  const timing = hasTitle && !parentPlacement.timingStated && summary.timing !== "mixed" ? summary.timing : undefined;
  const coveredScope = !!summary.scope && summary.scope === parentPlacement.scopeBaseline;
  const scope = hasTitle && !parentPlacement.scopeStated && !coveredScope && summary.scope !== "mixed" ? summary.scope : undefined;
  const placement = { ...parentPlacement, timingStated: parentPlacement.timingStated || !!timing, scopeStated: parentPlacement.scopeStated || coveredScope || !!scope };
  return { scope, timing, placement, reports };
}

/** Adds mechanical summaries to an existing card without changing its layout or making defaults. */
function hasCardTitle(node: ReactNode): boolean {
  return Children.toArray(node).some(child => isValidElement<{ children?: ReactNode }>(child) && (child.type === "h3" || hasCardTitle(child.props.children)));
}
function withCardMarkers(node: ReactNode, marker: ReactNode): ReactNode {
  let placed = false;
  const insert = (value: ReactNode): ReactNode => Children.map(value, child => {
    if (placed || !isValidElement<{ children?: ReactNode; className?: string }>(child)) return child;
    if (child.type === "h3") {
      placed = true;
      return cloneElement(child, { className: `${child.props.className ?? ""} inline-flex items-center gap-2`, children: <>{child.props.children}{marker}</> });
    }
    return child.props.children ? cloneElement(child, { children: insert(child.props.children) }) : child;
  });
  return insert(node);
}

export function SettingsEffectCard({ children }: { children: ReactElement<{ children?: ReactNode }> }) {
  const { scope, timing, placement, reports } = useCardEffects(hasCardTitle(children));
  const marker = scope || timing ? <span className="inline-flex flex-wrap items-center gap-1.5" data-effect-card-summary="">
    {scope && <EffectScope scope={scope} />}{timing && <AgentsChip agents={timing} />}
  </span> : null;
  return <EffectPlacementContext value={placement}><CardMetadataReportContext value={reports}>
    {withCardMarkers(children, marker)}
  </CardMetadataReportContext></EffectPlacementContext>;
}

/**
 * A card with a title row (title · scope chips · actions on the right) and a one-line hint. `source` /
 * storage scope only repeats when it differs from the page. Timing defaults describe the rows;
 * the page summarizes their metadata, with row icons only when the page is mixed.
 */
export function Section({ title, tabs, hint, info, children, actions, id, tag, tools, sub, collapsed, pin }: { /** In the settings shell, keep the title row pinned while the card scrolls by. Only for a button an edit needs
 * before it takes effect (保存, 放弃, 创建, 确认迁移); one-off actions (测试通知, 刷新, 添加, links) scroll with the card
 * (owner 2026-12-19). */ pin?: boolean; title?: ReactNode; /** A card whose views switch (e.g. 插件's 已安装 / 浏览 / 市场): the tab bar in the title's place. */ tabs?: ReactNode; collapsed?: boolean; hint?: ReactNode; /** The card's longer explanation, behind an ⓘ after the title (owner: one short line at most under a title). */ info?: ReactNode; /** None: a titled note (title + hint) with no card under it — a card holds settings, never just a sentence. */ children?: ReactNode; actions?: ReactNode; id?: string; /** A muted label after the title, e.g. 旧版 for a card that will be redone (title = tooltip). */ tag?: { label: string; title?: string }; /** The agents' MCP tools this card is about: an [MCP工具] tag naming them. */ tools?: readonly CardTool[]; /** A child card under a heading of its own (a smaller title). */ sub?: boolean }) {
  const { t } = useI18n();
  // 「只看你修改过的设置」 (owner 2026-10-18): per card, offered only while a row in it is modified.
  const [modified, setModified] = useState<ReadonlySet<string>>(() => new Set());
  const [only, setOnly] = useState(false);
  const report = useCallback((rowId: string, on: boolean) => {
    setModified((prev) => {
      if (prev.has(rowId) === on) return prev;
      const next = new Set(prev);
      if (on) next.add(rowId);
      else next.delete(rowId);
      return next;
    });
  }, []);
  const filter =
    modified.size > 0 || only ? (
      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted" data-settings-filter="">
        {t("settings.onlyModified", { n: modified.size })}
        <Toggle label={t("settings.onlyModified", { n: modified.size })} checked={only} onChange={setOnly} />
      </label>
    ) : null;
  const { scope, timing, placement, reports } = useCardEffects(!!(title || tabs));
  const inheritedDecoration = useSettingsRowDecoration(!!(title || tabs));
  const compact = useContext(CompactContext);
  const shell = useContext(SettingsShellContext);
  const grouped = useContext(ShellGroupContext);
  const moduleSource = useContext(ModuleSourceContext);
  const pinned = !!shell && !compact && !sub;
  // In the settings shell a top-level card with a plain title is a section of the page's nav row, by its title
  // (owner 2026-12-16); cards inside a declared section (ShellSection) or another card are not.
  const navLabel = pinned && !grouped && typeof title === "string" && title ? title : null;
  const navId = id ?? `card:${navLabel ?? ""}`;
  const [sectionEl, setSectionEl] = useState<HTMLElement | null>(null);
  const pinTitle = pinned && !!pin && !!actions;
  const [pinRow, setPinRow] = useState<HTMLDivElement | null>(null);
  const pinBg = useStuckBackground(pinTitle ? pinRow : null, sectionEl);
  useLayoutEffect(() => {
    if (!shell || !sectionEl || !navLabel) return;
    return shell.register({ id: navId, label: navLabel, el: sectionEl });
  }, [shell, sectionEl, navId, navLabel]);
  return (
    // Compact (a 在主界面调整 panel): the settings page may be mounted too, so the anchor is not an id there.
    <EffectPlacementContext value={placement}><CardMetadataReportContext value={reports}>
    <section ref={setSectionEl} className={compact ? "mb-3" : "mb-6"} id={compact ? undefined : id} data-settings-anchor={compact ? id : undefined} data-shell-card={navLabel ? navId : undefined}>
    <ShellGroupContext value><ModuleSourceContext value={title || tabs ? null : moduleSource}>
      {(title || tabs || actions || filter || tools?.length) && (
        // In the settings shell a card that says `pin` (保存, 放弃…) keeps its title row pinned while the card scrolls by.
        // It looks like any other card title until it is actually stuck at the top: then it takes the page's own
        // background, made opaque, and a hairline under it (owner 2026-12-17: no band at rest; 12-19: nothing shows
        // through it). The next card's title pushes it out: it is pinned only within its own section.
        <div ref={setPinRow} className={`${compact ? "mb-1" : "mb-2"}${pinTitle ? " sticky top-0 z-[5]" : ""}`} style={pinBg ? { background: pinBg, boxShadow: "0 1px 0 var(--color-border)" } : undefined} data-settings-card-pinned={pinTitle ? (pinBg ? "stuck" : "") : undefined}>
          {/* The title never truncates (owner 2026-10-25: 事件分级 showed as 「事...」 once the revamp's markers, the
              「只看你修改过的设置」 switch and a preset switch shared its row). Two groups that wrap: the title with its
              card-level markers and tag (inline with the title, never shrunk), then the controls — on the same line
              when they fit, else on a line of their own, right-aligned. At least one row tall whether or not there are
              controls / the switch, so one appearing on a roomy header never moves the page (owner 2026-10-18). */}
          <div className={`mb-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 ${compact ? "min-h-7" : "min-h-8"}`} data-settings-card-head="">
            <div className="flex max-w-full min-w-0 shrink-0 flex-wrap items-center gap-x-2 gap-y-1" data-settings-card-title="">
              {title && <h3 className={`min-w-0 break-words ${sub ? "text-ui/[inherit] font-medium" : `font-semibold ${compact ? "text-ui/[inherit]" : "text-title"}`}`}>{title}</h3>}
              {title && info && <InfoTip id={id ? `${id}-info` : undefined}>{info}</InfoTip>}
              {tabs && <div className="min-w-0" data-settings-card-tabs="">{tabs}</div>}
              {inheritedDecoration?.marker}
              {(title || tabs) && (scope || timing || tools?.length) && <span className="inline-flex flex-wrap items-center gap-1.5" data-effect-card-summary="">
                {scope && <EffectScope scope={scope} />}
                {timing && <AgentsChip agents={timing} />}
                {tools?.length ? <ToolsChip tools={tools} /> : null}
              </span>}
              {tag && (
                <Tag title={tag.title}>
                  {tag.label}
                </Tag>
              )}
              {(title || tabs) && moduleSource}
            </div>
            {(actions || filter) && (
              <div className="ml-auto flex max-w-full min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-1" data-settings-card-controls="">
                {filter}
                {actions}
              </div>
            )}
          </div>
          {hint && <p className="text-xs text-subtle">{hint}</p>}
        </div>
      )}
      {children != null && children !== false && <ModifiedContext value={{ only, report }}>
          <Card hidden={collapsed}>
            {children}
            {only && modified.size === 0 && <p className="py-3 text-xs text-subtle">{t("settings.noneModified")}</p>}
          </Card>
      </ModifiedContext>}
    </ModuleSourceContext></ShellGroupContext>
    </section>
    </CardMetadataReportContext></EffectPlacementContext>
  );
}

/**
 * A pinned card title's background while it is stuck at the top of its scroller (null: not stuck, so no background at
 * all): the page's own painted background, so it matches the page in every surface and theme — always opaque, since
 * the rows scroll under it (owner 2026-12-19: 「系统通知权限」 showed through a translucent surface).
 */
function useStuckBackground(row: HTMLElement | null, section: HTMLElement | null): string | null {
  const [bg, setBg] = useState<string | null>(null);
  useEffect(() => {
    if (!row || !section) return setBg(null);
    let scroller: HTMLElement | null = row.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    if (!scroller) return;
    const root = row.ownerDocument.documentElement;
    const view = ownerWindowOf(row);
    const media = typeof view.matchMedia === "function" ? view.matchMedia("(prefers-color-scheme: dark)") : null;
    // What the page's colours hang on: the theme, card material and appearance variables live on <html> (lib/theme,
    // lib/appearance); 跟随系统 also on the OS scheme. A stuck row whose colour was read under another one reads again.
    const look = () => `${media?.matches ? "dark" : "light"}|${[...root.attributes].map((a) => `${a.name}=${a.value}`).join("|")}`;
    let surface: { color: string; look: string } | null = null;
    const check = () => {
      const top = scroller!.getBoundingClientRect().top;
      const stuck = section.getBoundingClientRect().top < top - 0.5 && row.getBoundingClientRect().top <= top + 0.5;
      // Read when it gets stuck and when the look changes while stuck (sunset to dark, a theme shortcut, 亚克力 on or
      // off — review of 867bb04a7, P3-1), not on every scroll.
      if (!stuck) surface = null;
      else {
        const now = look();
        if (surface?.look !== now) surface = { color: opaqueSurface(scroller!), look: now };
      }
      setBg(surface?.color ?? null);
    };
    check();
    scroller.addEventListener("scroll", check, { passive: true });
    const watch = new MutationObserver(check);
    watch.observe(root, { attributes: true });
    media?.addEventListener("change", check);
    return () => {
      scroller!.removeEventListener("scroll", check);
      watch.disconnect();
      media?.removeEventListener("change", check);
    };
  }, [row, section]);
  return bg;
}

/** A computed colour's alpha (1 when it has none). */
function colorAlpha(c: string): number {
  if (c === "transparent") return 0;
  const m = /\/\s*([\d.]+)(%?)\s*\)$/.exec(c) ?? /^rgba\((?:[^,]+,){3}\s*([\d.]+)(%?)\s*\)$/.exec(c);
  return m ? Number(m[1]) / (m[2] ? 100 : 1) : 1;
}

/**
 * The background painted behind `from`, as one opaque colour: its own and its ancestors' background colours laid over
 * the nearest opaque one (else the theme's page colour) — a translucent surface is composited, never used as is.
 */
function opaqueSurface(from: HTMLElement): string {
  const layers: string[] = [];
  let base: string | null = null;
  for (let el: HTMLElement | null = from; el; el = el.parentElement) {
    const c = getComputedStyle(el).backgroundColor;
    const alpha = c ? colorAlpha(c) : 0;
    if (alpha >= 1) { base = c; break; }
    if (alpha > 0) layers.push(c);
  }
  if (!layers.length && base) return base;
  base ??= getComputedStyle(from.ownerDocument.documentElement).getPropertyValue("--color-background").trim() || null;
  const ctx = layers.length ? from.ownerDocument.createElement("canvas").getContext("2d", { willReadFrequently: true }) : null;
  if (!ctx) return base ?? "var(--color-background)";
  ctx.canvas.width = ctx.canvas.height = 1;
  for (const c of [base ?? "#fff", ...layers.reverse()]) { ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); }
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return `rgb(${r}, ${g}, ${b})`;
}

/** A custom control declares one logical row, with the same automatic placement as SettingRow. */
export type SettingsRowDecoration = { attributes: Record<string, string | boolean | undefined>; marker: ReactNode };
const RowDecorationContext = createContext<{ decoration: SettingsRowDecoration; claim(active: boolean): void } | null>(null);
export function useSettingsRowDecoration(enabled = true) {
  const inherited = useContext(RowDecorationContext);
  const claim = enabled ? inherited?.claim : undefined;
  useLayoutEffect(() => { claim?.(true); return () => claim?.(false); }, [claim]);
  return enabled ? inherited?.decoration : undefined;
}
/** What starts a toolbar action group (SettingsGroup): its markers then follow the group, icons only. */
const BUTTON_TYPES: unknown[] = ["button", Button, ReasonButton, HintAction, ArmedButton, ArmedRemove];
export function SettingsGroup({ agents, source, allHosts, readOnly, navigation, children }: SettingEffect & { children: ReactNode | ((decoration: SettingsRowDecoration) => ReactNode) }) {
  const hostId = useRowMetadata({ agents, source, allHosts, readOnly, navigation });
  const attributes = { "data-setting-row": "", "data-effect-timing": readOnly || navigation ? undefined : agents, "data-effect-read-only": readOnly || undefined, "data-effect-navigation": navigation || undefined, "data-effect-source": sourceKey(source), "data-effect-host": hostId, "data-effect-all-hosts": allHosts || undefined };
  const [claimed, setClaimed] = useState(false);
  const claim = useCallback((active: boolean) => setClaimed(active), []);
  const marker = <EffectMarkers agents={agents} source={source} allHosts={allHosts} readOnly={readOnly || navigation} row />;
  if (typeof children === "function") return children({ attributes, marker });
  const decoration = { attributes, marker };
  const visibleMarker = claimed ? null : marker;
  const decorate = (node: ReactNode) => <RowDecorationContext value={{ decoration, claim }}>{node}</RowDecorationContext>;
  // Keep the existing entity/DOM element as the row: list borders and direct-child
  // flex/grid layout must not change merely because a field declares its effect.
  // A button (a toolbar action), alone or with what goes with it (its dialog, a second button such as 撤销): its markers
  // follow the last of them, tight, icons only — they belong to that group, and the gap to the next button stays the
  // toolbar's (owner 2026-12-23: 「桌面应用」 between two buttons read as the left one's). A read-only or navigation group
  // has no markers, so it keeps the plain wrapper (its button's own margins and shrinking stay as they were).
  const parts = Children.toArray(children);
  const lead = parts[0];
  const leadProps = isValidElement<Record<string, unknown>>(lead) ? lead.props : null;
  // A sub-page row is a full-width button: it keeps the plain wrapper so its width isn't shrunk to fit.
  const subPage = leadProps?.["data-settings-subpage"] !== undefined;
  const buttonLead = isValidElement(lead) && BUTTON_TYPES.includes(lead.type);
  if (buttonLead && !subPage && !readOnly && !navigation) {
    // The wrapper takes the lead button's place in a flex row, so it shrinks as the button did: not at all (`shrink-0`),
    // down to nothing (`min-w-0`, a label that truncates) or, by default, to the button's own minimum.
    const own = typeof leadProps?.className === "string" ? leadProps.className.split(/\s+/) : [];
    const sizing = ["shrink-0", "min-w-0"].filter((c) => own.includes(c)).join(" ");
    // Several buttons (改权限 · 撤销) keep a toolbar's spacing between them; only the markers sit tight after the last.
    const group = parts.length > 1 ? <span className={`inline-flex max-w-full items-center gap-1.5 ${sizing}`.trim()} data-settings-group-parts="">{parts}</span> : parts;
    return decorate(<span className={`inline-flex max-w-full items-center gap-0.5 ${sizing}`.trim()} data-settings-group-button="" {...attributes}>{group}<InlineMarkerContext value={true}>{visibleMarker}</InlineMarkerContext></span>);
  }
  if (isValidElement(children)) {
    if (children.type === ListRow) return cloneElement(children as ReactElement<ListRowProps>, { effect: { attributes, marker } });
    if (typeof children.type === "string" && ["div", "span", "form", "fieldset"].includes(children.type)) {
      const child = children as ReactElement<{ children?: ReactNode }>;
      return decorate(cloneElement(child, { ...attributes, children: <>{visibleMarker}{child.props.children}</> }));
    }
  }
  return decorate(<span className="contents" {...attributes}>{visibleMarker}{children}</span>);
}

/**
 * The card frame of a section (and of loose cards like the skills archive): `group/card` with
 * `data-narrow` below 28rem (lib/narrowCard + lib/sizeFlags; deliberately no CSS size container, see there). A render
 * error inside shows in the card with a retry instead of taking the page down.
 */
export function Card({ children, className, hidden }: { children: ReactNode; className?: string; hidden?: boolean }) {
  const compact = useContext(CompactContext);
  // Owner 2026-12-18 D3: a top-level settings card has the shell cards' 16 px corners (040 §1, rounded-card).
  className ??= compact ? "rounded-lg border border-card-border bg-surface px-3" : "rounded-card border border-card-border bg-surface px-4 py-1";
  const [ref, flags] = useSizeFlags(CARD_FLAGS);
  return (
    <div ref={ref} hidden={hidden} {...dataFlags(flags)} className={`group/card ${className}`}>
      <CardBoundary>{children}</CardBoundary>
    </div>
  );
}

/** Catches a render error of one card's content: the error text + 重试, logged like an uncaught one (errors.jsonl). */
export class CardBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const stack = [error.stack, info.componentStack].filter(Boolean).join("\n");
    void bridge?.shell?.logError({ kind: "error", message: `[settings card] ${error.message}`, stack }).catch(() => {});
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <CardError message={this.state.error.message || String(this.state.error)} onRetry={() => this.setState({ error: null })} />;
  }
}

function CardError({ message, onRetry }: { message: string; onRetry(): void }) {
  const { t } = useI18n();
  return (
    <div role="alert" data-card-error="" className="flex items-start gap-2 py-2.5 text-xs text-danger">
      <span className="min-w-0 flex-1 break-words select-text">{t("settings.cardError", { message })}</span>
      <button type="button" onClick={onRetry} className={`press shrink-0 rounded px-1.5 py-0.5 text-muted hover:bg-surface-2 hover:text-foreground ${FOCUS}`}>
        {t("settings.cardRetry")}
      </button>
    </div>
  );
}

/**
 * Compact layout for the same cards outside the settings page: a 在主界面调整 panel (components/
 * CustomizeHost). Smaller titles, tighter rows and card padding; marks, 恢复默认 and 「只看你修改过的设置」
 * behave as on the page.
 */
const CompactContext = createContext(false);

export function CompactSettings({ children }: { children: ReactNode }) {
  return <CompactContext value={true}>{children}</CompactContext>;
}

/** True inside a 在主界面调整 panel: a page shared with it leaves out what the panel must not hold (host settings). */
export function useCompactSettings(): boolean {
  return useContext(CompactContext);
}

/** Which rows a card shows (Section's 「只看你修改过的设置」) and how its rows report being modified. */
const ModifiedContext = createContext<{ only: boolean; report(id: string, modified: boolean): void } | null>(null);

/**
 * A short "what this is" line as an ⓘ next to the label (owner 2026-10-23, settings-hints): the text shows in a tooltip on
 * hover and keyboard focus, and is the controls' description (`hintId`) for screen readers. Consequences / risks stay visible
 * text under the row (`hint`).
 */
export function InfoTip({ id, children }: { id?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ at: "above" | "side" | "outside" | "below"; shift: number; left?: number; top?: number }>({ at: "above", shift: 0 });
  const root = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  // Beside its trigger and never over the row's own control (owner rule): above the label line. With no room above: in a
  // dialog (the first row of 编辑信息…) outside the dialog's edge, level with the ⓘ (like a tip in a float, lib/tips);
  // elsewhere level with the ⓘ on its right when that fits the card; below only when nothing else does.
  // The room is what every clipping ancestor leaves visible (a scroller, and any overflow-hidden box around it), and the
  // note beside the ⓘ moves up or down to stay inside it (owner 2026-12-16, 个人助理 › 联络: a tall note centred on an ⓘ
  // near the top of its scroller ran under the tab bar and was cut off).
  useLayoutEffect(() => {
    const el = root.current;
    const bubble = tip.current;
    if (!open || !el || !bubble) return;
    const r = el.getBoundingClientRect();
    const bh = bubble.offsetHeight;
    const h = bh + 6;
    const win = ownerWindowOf(el);
    let top = 0;
    let bottom = win.innerHeight;
    let scrollRight = Infinity;
    for (let p = el.parentElement; p; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (style.overflowY === "visible" && style.overflowX === "visible") continue;
      const box = p.getBoundingClientRect();
      // jsdom (no layout) answers zero boxes: those say nothing about the room.
      if (!box.width && !box.height) continue;
      top = Math.max(top, box.top);
      bottom = Math.min(bottom, box.bottom);
      scrollRight = Math.min(scrollRight, box.right - 4);
    }
    const card = el.closest("[data-setting-row]")?.parentElement?.getBoundingClientRect();
    const w = bubble.offsetWidth;
    const right = Math.min(card ? card.right - 4 : win.innerWidth - 8, scrollRight);
    const left = card ? card.left + 4 : 8;
    let shift = -Math.max(0, r.left + w - right);
    if (r.left + shift < left) shift = left - r.left;
    const dialog = el.closest('dialog, [role="dialog"]');
    if (r.top - h >= top) setPlace({ at: "above", shift });
    else if (dialog) {
      const at = placeTip(r, { width: w, height: bubble.offsetHeight }, { width: win.innerWidth, height: win.innerHeight }, { float: dialog.getBoundingClientRect() });
      setPlace({ at: "outside", shift: 0, left: at.left, top: at.top });
    } else if (r.right + 6 + w <= right && bh <= bottom - top - 8) {
      // Level with the ⓘ, moved to stay within the visible room (top: from the ⓘ's own top).
      const want = r.top + r.height / 2 - bh / 2;
      setPlace({ at: "side", shift: 0, top: Math.round(Math.min(Math.max(want, top + 4), bottom - 4 - bh) - r.top) });
    } else setPlace({ at: "below", shift });
  }, [open]);
  return (
    <span ref={root} className="relative ml-1 inline-flex align-middle" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}>
      <button type="button" data-setting-info="" aria-describedby={id} aria-label={typeof children === "string" ? children : undefined} className={`flex size-4 items-center justify-center rounded-full text-subtle hover:text-muted ${FOCUS}`}>
        <Icon name="info" />
      </button>
      <span
        ref={tip}
        id={id}
        role="tooltip"
        data-setting-info-tip=""
        data-placed={place.at}
        style={place.at === "outside" ? { position: "fixed", left: place.left, top: place.top } : place.at === "side" ? { top: place.top ?? 0 } : { left: place.shift }}
        className={`tip pointer-events-none absolute z-[180] w-max ${place.at === "outside" ? "" : place.at === "side" ? "left-full ml-1.5" : place.at === "below" ? "top-full mt-1" : "bottom-full mb-1"} ${open ? "block" : "hidden"}`}
      >
        {children}
      </span>
    </span>
  );
}

/**
 * The one settings row: label (+ hint, + optional sample) | control column (right-aligned); the card's
 * right margin is as narrow as its left (owner 2026-10-18: no reset column). `reset` is a ResetButton:
 * while it is enabled the setting is modified, shown by a short bar at the card's inner left edge (our
 * mark for 「改过」), and 「↺ 恢复默认」 appears after the label on hover / keyboard focus, so the control
 * never moves. In a narrow card (< 28rem) the controls drop under the label, left-aligned.
 */
export function SettingRow({ label, hint, info, children, reset, sample, agents, source, allHosts, readOnly, navigation, anchorId }: SettingEffect & { label: ReactNode; hint?: ReactNode; info?: ReactNode; children?: ReactNode; reset?: ReactNode; sample?: ReactNode; /** A deep link's target (settingsAnchorId): one row revealed and flashed, e.g. an event's. */ anchorId?: string }) {
  const form = useContext(FormFieldsContext);
  const id = useId();
  const hostId = useRowMetadata({ agents, source, allHosts, readOnly, navigation });
  const labelId = `${id}l`;
  const hintId = hint || info ? `${id}h` : undefined;
  const reset$ = isValidElement<{ disabled?: boolean; onClick(): void; title?: string }>(reset) ? reset.props : null;
  const modified = !!reset$ && !reset$.disabled;
  const card = useContext(ModifiedContext);
  const compact = useContext(CompactContext);
  const report = card?.report;
  useEffect(() => {
    if (!report) return;
    report(id, modified);
    return () => report(id, false);
  }, [report, id, modified]);
  if (card?.only && !modified) return null;
  return (
    <div
      id={anchorId}
      data-setting-row=""
      data-form-field={form ? "" : undefined}
      data-effect-timing={readOnly || navigation ? undefined : agents}
      data-effect-read-only={readOnly || undefined}
      data-effect-navigation={navigation || undefined}
      data-effect-source={sourceKey(source)} data-effect-host={hostId}
      data-effect-all-hosts={allHosts || undefined}
      data-modified={modified ? "" : undefined}
      className={`group/row relative grid ${form ? "grid-cols-[minmax(0,1fr)]" : "grid-cols-[minmax(9rem,1fr)_auto] group-data-[narrow]/card:grid-cols-[minmax(0,1fr)]"} gap-x-3 border-b border-border/60 last:border-b-0 ${compact ? "gap-y-1 py-2" : "gap-y-1.5 py-3"} ${sample ? "items-start" : "items-center"}`}
    >
      <div className="relative min-w-0">
        {modified && <ModifiedMark compact={compact} />}
        {/* The label line (docs/design/settings-rules.md): label · ⓘ · effect markers · 恢复默认, one wrapping run in
            the label column. Whatever the label holds (a block, a flex span), the markers follow it on its line and
            wrap only when the column is full; never onto a line of their own under a short label (owner 2026-11-28). */}
        <div id={labelId} data-setting-label-line="" className="flex flex-wrap items-center gap-y-0.5 text-ui">
          <span data-setting-label="" className="min-w-0 break-words">{label}</span>
          {/* R7: a one-line hint and the rest in the ⓘ can both be present; the hint keeps the row's description id. */}
          {info && <InfoTip id={hint ? `${hintId}-info` : hintId}>{info}</InfoTip>}
          <EffectMarkers agents={agents} source={source} allHosts={allHosts} readOnly={readOnly || navigation} row />
          {/* In the label column's flow, its space kept while hidden: showing it on hover never reflows the row, and
              it can never sit over the row's control (owner 2026-11-28: it covered 只读 / 工作区可写 / 完全访问). */}
          {modified && <RestoreDefault onClick={reset$!.onClick} title={reset$!.title} />}
        </div>
        {hint && (
          <div id={hintId} className="text-xs text-subtle">
            {hint}
          </div>
        )}
        {sample}
      </div>
      <RowA11yContext value={{ labelId, hintId }}>
        <div className={`flex min-w-0 items-center gap-2 ${form ? "w-full flex-wrap justify-start [&_input]:min-w-0 [&_input]:max-w-full [&_select]:max-w-full" : "justify-end group-data-[narrow]/card:row-start-2 group-data-[narrow]/card:flex-wrap group-data-[narrow]/card:justify-start"}`}>
          {children}
        </div>
      </RowA11yContext>
    </div>
  );
}

/**
 * The 「改过」 mark: a short accent bar (14px) at the card's inner left edge, level with the label's first
 * line (owner 2026-10-18: H4 for now; diamond / triangle variants stay in /settings-variants.html).
 * Rows sit in the card's 1rem padding (compact: 0.75rem), so minus that is the inner edge.
 */
function ModifiedMark({ compact }: { compact: boolean }) {
  const { t } = useI18n();
  return <span role="img" aria-label={t("settings.modified")} title={t("settings.modified")} className={`absolute top-[3px] h-3.5 w-0.5 rounded-r bg-accent ${compact ? "-left-3" : "-left-4"}`} />;
}

/** 「↺ 恢复默认」 after a modified row's label: shown on row hover and while it has keyboard focus. */
function RestoreDefault({ onClick, title }: { onClick(): void; title?: string }) {
  const { t } = useI18n();
  const label = title ?? t("appearance.reset");
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      data-setting-restore=""
      className={`ml-1.5 inline-flex h-5 shrink-0 items-center gap-1 rounded px-1 text-caption/[inherit] whitespace-nowrap text-subtle press opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 hover:bg-surface-2 hover:text-foreground focus-visible:opacity-100 ${FOCUS}`}
    >
      <Icon name="retry" size="xs" />
      {t("appearance.reset")}
    </button>
  );
}

/**
 * Several rows under one name inside a card (留白里常驻: one switch per list): the name and its hint as a row of
 * their own, the rows under it indented. Never a bold line or a bare paragraph in the card.
 */
export function RowGroup({ title, hint, children }: { title: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div role="group" data-settings-row-group="" className="border-b border-border/60 pt-3 last:border-b-0">
      <div className="text-ui">{title}</div>
      {hint && <div className="text-xs text-subtle">{hint}</div>}
      <div className="pl-3">{children}</div>
    </div>
  );
}

/**
 * One choice among a few where each needs a line of explanation (a device's rights at pairing): radios with a hint each,
 * stacked. Short choices without explanations are a Segmented.
 */
/** `disabled` on an option: shown greyed, not choosable (still shown checked when it is the value). */
export function RadioList<T extends string>({ name, value, options, onChange, label }: { name: string; value: T; options: readonly { value: T; label: ReactNode; hint?: ReactNode; extra?: ReactNode; disabled?: boolean }[]; onChange(v: T): void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} data-settings-radio-list="" className="py-1.5">
      {options.map((o) => (
        <label key={o.value} className={`flex items-start gap-2 py-1 text-ui ${o.disabled ? "cursor-default opacity-60" : "cursor-pointer"}`}>
          <input type="radio" name={name} checked={value === o.value} disabled={o.disabled} data-settings-control="" onChange={(e) => settingsControlChanged(e.currentTarget, onChange(o.value))} className="mt-1 accent-[var(--color-accent)]" />
          <span className="min-w-0">
            {o.label}
            {o.extra}
            {o.hint && <span className="block text-xs text-subtle">{o.hint}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}

/** A link-styled text button with a trailing →, e.g. a page header's related page. */
export function TextLink({ children, onClick }: { children: ReactNode; onClick(): void }) {
  return (
    <button type="button" onClick={onClick} className={`press inline-flex min-w-0 max-w-full items-center gap-1 rounded text-xs text-accent hover:underline ${FOCUS}`}>
      <span className="truncate">{children}</span>
      <Icon name="go" size="xs" className="shrink-0" />
    </button>
  );
}

/** A long page's part heading (会话: 消息 / 输入 / 布局…; each part is a section of the settings shell's nav row): a quiet
 * label on a rule, a level above the cards' titles without competing with the page title. */
export function PartHeading({ children }: { children: ReactNode }) {
  return <h2 data-settings-part-heading="" className="mb-3 flex items-center gap-3 pt-2 text-xs font-medium text-muted after:h-px after:flex-1 after:bg-border/70">{children}</h2>;
}

/** The entry to a sub-page: its name, what is there (or how many), and ›. The whole row opens it. */
export function SubPageRow({ title, summary, effect, onOpen }: { title: ReactNode; summary?: ReactNode; /** What the card's rows do, so its header keeps its tags. */ effect?: Pick<SettingEffect, "agents" | "source">; onOpen(): void }) {
  return (
    <SettingsGroup navigation={!effect} agents={effect?.agents ?? "none"} source={effect?.source ?? "local"}><button type="button" data-settings-subpage="" onClick={onOpen} className={`-mx-4 flex w-[calc(100%+2rem)] min-w-0 items-center gap-3 border-b border-border px-4 py-2.5 text-left last:border-b-0 hover:bg-surface-2/60 press ${FOCUS}`}>
      <span className="shrink-0 text-ui text-foreground">{title}</span>
      {summary && <span className="min-w-0 flex-1 truncate text-xs text-subtle">{summary}</span>}
      <Icon name="collapsed" className="ml-auto shrink-0 text-subtle" />
    </button></SettingsGroup>
  );
}

/** The filter of a sub-page's list: normally once the list is long (lib/listFilter). */
export function ListFilter({ count, value, onChange, always }: { always?: boolean; count: number; value: string; onChange(value: string): void }) {
  const { t } = useI18n();
  if (!always && count <= FILTER_FROM && !value) return null;
  return <div className="py-2" data-settings-list-filter=""><TextInput search value={value} onChange={onChange} width="w-56" label={t("settings.filter")} placeholder={t("settings.filter")} /></div>;
}

/** A link-styled way back with a leading ‹, e.g. a host's page's 「‹ 主机」. */
export function BackLink({ children, onClick }: { children: ReactNode; onClick(): void }) {
  return (
    <button type="button" data-settings-back onClick={onClick} className={`press -ml-0.5 inline-flex items-center gap-0.5 rounded text-xs text-accent hover:underline ${FOCUS}`}>
      <Icon name="back" />
      {children}
    </button>
  );
}

/**
 * 「详细信息」: developer facts of a card (hashes, sequences, paths, channels) folded at its end, so the
 * card leads with what a person acts on. Collapsed by default; the rows inside are ordinary SettingRows.
 */
export function Details({ children, label, defaultOpen = false }: { defaultOpen?: boolean; children: ReactNode; label?: ReactNode }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className="border-b border-border/60 last:border-b-0" data-details={open ? "open" : "closed"}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className={`press -mx-1 my-1.5 flex items-center gap-1 rounded px-1 py-1 text-xs text-muted hover:text-foreground ${FOCUS}`}>
        {open ? <Icon name="expand" /> : <Icon name="collapsed" />}
        {label ?? t("settings.details")}
      </button>
      {open && (
        <div id={id} className="border-t border-border/60">
          {children}
        </div>
      )}
    </div>
  );
}

/** "Change this elsewhere →": a row whose whole right side is one link. */
export function LinkRow({ label, hint, link, onClick, agents, source, allHosts }: SettingEffect & { label: ReactNode; hint?: ReactNode; link: string; onClick(): void }) {
  return (
    <SettingRow label={label} hint={hint} agents={agents} source={source} allHosts={allHosts} readOnly navigation>
      <button onClick={onClick} className={`press rounded text-xs text-accent hover:underline ${FOCUS}`}>
        {link}
      </button>
    </SettingRow>
  );
}

/** A text action inside a SettingRow hint (「恢复官方地址」…): link-styled, so the control column never shifts. `reason`: why it
 *  cannot act now (ReasonButton: said on hover and focus; `disabled` is for a short busy state only). */
export function HintAction({ children, onClick, title, disabled, reason, onBlocked }: { children: ReactNode; onClick(): void; title?: string; disabled?: boolean; reason?: string | null; onBlocked?(): void }) {
  return (
    <ReasonButton title={title} disabled={disabled} reason={reason} onBlocked={onBlocked} onClick={onClick} className={`press ml-1.5 rounded text-accent hover:underline disabled:opacity-40 aria-disabled:opacity-40 aria-disabled:no-underline ${FOCUS}`}>
      {children}
    </ReasonButton>
  );
}

/** Reset-to-default for a SettingRow's reset slot (invisible while there is nothing to reset). */
export function ResetButton({ disabled, onClick, title }: { disabled?: boolean; onClick(): void; title?: string }) {
  const { t } = useI18n();
  const label = title ?? t("appearance.reset");
  return (
    <button type="button" data-tip={label} aria-label={label} disabled={disabled} onClick={onClick} className={`press rounded p-1 text-subtle hover:bg-surface-2 hover:text-foreground disabled:invisible ${FOCUS}`}>
      <Icon name="retry" />
    </button>
  );
}

/** Icon-only button (refresh / add / remove…): always has an accessible name and an app tip (`reason` replaces the tip
 *  while it cannot act; components/ReasonButton). */
export function IconButton({ label, onClick, disabled, children, danger, busy, reason, onBlocked }: { label: string; onClick(e: React.MouseEvent<HTMLButtonElement>): void; disabled?: boolean; children: ReactNode; danger?: boolean; busy?: boolean; reason?: string | null; onBlocked?(): void }) {
  return (
    <ReasonButton
      title={label}
      aria-label={label}
      aria-busy={busy || undefined}
      data-pending={busy ? "" : undefined}
      disabled={disabled}
      reason={reason}
      onBlocked={onBlocked}
      onClick={onClick}
      className={btn({ variant: "ghost", size: "sm", icon: true, danger: danger ? "hover" : false })}
    >
      {children}
    </ReasonButton>
  );
}

/**
 * ↻ for a card. A handler that returns its request (a promise) gets the pending state: the icon turns and the button
 * says it is busy until it settles (`pending` forces it, e.g. a load started elsewhere).
 */
/** `target`: what it reloads now (e.g. host + Profile), so a request for an earlier target never holds this one (lib/usePending). */
export function RefreshButton({ onClick, disabled, pending, label, target, reason }: { reason?: string; onClick(): unknown; disabled?: boolean; pending?: boolean; label?: string; target?: string }) {
  const { t } = useI18n();
  const own = usePending(target);
  const busy = !!pending || own.pending;
  return (
    <IconButton label={label ?? t("settings.reload")} reason={reason} disabled={disabled} busy={busy} onClick={() => !busy && own.run(onClick)}>
      <Icon name="refresh" className={busy ? "animate-spin" : undefined} />
    </IconButton>
  );
}

/**
 * Remove with click-twice confirmation on the shared ArmedButton (UI audit P0-1): the first click arms the same button —
 * same size, the danger face with the countdown — and a floating hint says what the second click does (`armedLabel`).
 * Turning `disabled` ends the confirmation (ArmedButton). One instance that follows a selection (a detail pane) gets
 * `key={item id}`, so the confirmation never carries over to the next item (review P0-1 P1).
 * `reason`: why it cannot remove now (a blocked ReasonButton instead; it never arms).
 */
export function ArmedRemove({ title, disabled, onRemove, armedLabel, label, reason, onBlocked }: { title: string; disabled?: boolean; onRemove(): void; armedLabel?: string; label?: string; reason?: string | null; onBlocked?(): void }) {
  const { t } = useI18n();
  // Busy wins over a reason (review P0-1 P3): `disabled` stays a native disable — no focus, no onBlocked — as on the
  // other form buttons; a reason alone keeps the focus and says why.
  if (reason) return label
    ? <Button title={title} disabled={disabled} reason={reason} onBlocked={onBlocked} onClick={() => {}}>{label}</Button>
    : <IconButton label={title} danger disabled={disabled} reason={reason} onBlocked={onBlocked} onClick={() => {}}><Icon name="close" /></IconButton>;
  const icon = !label;
  return (
    <ArmedButton
      shape={`${btnShape({ size: icon ? "sm" : "md", icon })} ${FOCUS}`}
      idle={btnFace({ variant: icon ? "ghost" : "secondary", danger: icon ? "hover" : false })}
      hint={armedLabel ?? t("settings.removeArmed")}
      title={title}
      disabled={disabled}
      onConfirm={onRemove}
    >
      {icon ? <><Icon name="close" /><span className="sr-only">{title}</span></> : label}
    </ArmedButton>
  );
}

/** Remove at once, ArmedRemove's look without the second click: for what the caller can put back (lib/undoToast
 *  offerUndo) or that costs nothing (owner 2026-12-05: no click-twice for recoverable actions). */
export function RemoveButton({ title, disabled, onRemove, label, reason, onBlocked }: { title: string; disabled?: boolean; onRemove(): void; label?: string; reason?: string | null; onBlocked?(): void }) {
  return label ? (
    <Button title={title} disabled={disabled} reason={reason} onBlocked={onBlocked} onClick={onRemove}>
      {label}
    </Button>
  ) : (
    <IconButton label={title} danger disabled={disabled} reason={reason} onBlocked={onBlocked} onClick={onRemove}>
      <Icon name="close" />
    </IconButton>
  );
}

/** "+ Add …" text button with the lucide Plus (`primary`: the main add action of a card). */
export function AddButton({ children, onClick, disabled, title, primary, reason, onBlocked }: { children: ReactNode; onClick(e: React.MouseEvent<HTMLButtonElement>): void; disabled?: boolean; title?: string; primary?: boolean; reason?: string | null; onBlocked?(): void }) {
  return (
    <Button onClick={onClick} disabled={disabled} title={title} primary={primary} reason={reason} onBlocked={onBlocked}>
      <Icon name="add" className="mr-1 -ml-0.5 inline align-[-2px]" />
      {children}
    </Button>
  );
}

/**
 * One entity in a list (host, MCP server, model, price, domain pair…): optional leading mark, a
 * name and one grey detail line, icon actions on the right; `below` for anything that expands.
 */
type ListRowProps = { onOpen?: () => void; leading?: ReactNode; title: ReactNode; detail?: ReactNode; actions?: ReactNode; below?: ReactNode; frame?: string; effect?: { attributes: Record<string, string | boolean | undefined>; marker: ReactNode } };
export function ListRow({ onOpen, leading, title, detail, actions, below, frame, effect }: ListRowProps) {
  return (
    <div {...effect?.attributes} className={`-mx-4 border-b border-border px-4 py-2 last:border-b-0 ${onOpen ? "cursor-pointer rounded-ctl hover:bg-surface-2 focus-within:bg-surface-2" : ""} ${frame ?? ""}`}
      onClick={onOpen && (event => {
        // The trailing open button remains the keyboard target. Leave row actions and their popovers alone.
        if (event.currentTarget.contains(event.target as Node) && !(event.target as Element).closest("button, a, input, select, textarea, [role=button], [role=switch], [aria-disabled=true]")) onOpen();
      })}>
      <div className="flex min-h-7 flex-wrap items-center gap-2.5">
        {leading}
        <div className="min-w-40 flex-1">
          <div className="flex min-w-0 items-center gap-1 text-ui" data-list-row-title><span className="min-w-0 truncate">{title}</span>{effect?.marker}</div>
          {detail && <div className="truncate text-xs text-subtle">{detail}</div>}
        </div>
        {actions && <div className="flex max-w-full flex-wrap items-center justify-end gap-1.5">{actions}</div>}
      </div>
      {below}
    </div>
  );
}

/** Skeleton rows while a page or section loads (instead of a bare "…"). */
export function Loading({ rows = 2 }: { rows?: number }) {
  const { t } = useI18n();
  return (
    <div role="status" aria-label={t("settings.loading")} data-settings-loading="" className="py-1">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-b border-border py-3 last:border-b-0">
          <div className="h-3 w-40 animate-skeleton rounded bg-surface-2" />
          <div className="ml-auto h-5 w-24 animate-skeleton rounded bg-surface-2" />
        </div>
      ))}
    </div>
  );
}

/** One failed action or read, in red. `onRetry`: a 重试 beside it (`retryLabel` for another word), so a page does not
 *  hand-build one or leave the owner without a way back (UI audit P0-1). */
export function ErrorNote({ children, onRetry, retryLabel }: { children: ReactNode; onRetry?: () => void; retryLabel?: string }) {
  const { t } = useI18n();
  return (
    <p role="alert" className="py-2 text-xs text-danger-text [overflow-wrap:anywhere]">
      {children}
      {onRetry && (
        <button type="button" data-error-retry="" onClick={onRetry} className={`press ml-2 rounded text-accent hover:underline ${FOCUS}`}>
          {retryLabel ?? t("hostAction.retry")}
        </button>
      )}
    </p>
  );
}

/**
 * A note about the whole page, above its cards (a new owner device, the host offline, devices waiting): one shape for
 * all of them — icon, text, actions on the right (under the text when there is no room). Inside a card use Notice.
 */
export function Banner({ tone = "warn", icon, children, actions, className = "", attrs }: { tone?: "warn" | "info"; icon?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string; /** role, data-testid, data-* of the caller. */ attrs?: Record<string, string | undefined> }) {
  return (
    <div {...attrs} data-settings-banner={tone} className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card border px-4 py-2.5 text-ui ${tone === "warn" ? "border-warn/40 bg-warn/10" : "border-border bg-surface-2/50 text-muted"} ${className}`}>
      {icon && <span className={`shrink-0 ${tone === "warn" ? "text-warn-text" : "text-subtle"}`}>{icon}</span>}
      <div className="min-w-[12rem] flex-1">{children}</div>
      {actions && <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2">{actions}</div>}
    </div>
  );
}

/** A warning / info line inside a card (restart needed, mode notes…). */
export function Notice({ children, tone = "warn" }: { children: ReactNode; tone?: "warn" | "info" }) {
  // Warn as text uses the text role (`text-warn-text`): plain `text-warn` reads about 3.2:1 on white (UI audit P0-1 / S3).
  return <p className={`py-2 text-xs ${tone === "warn" ? "text-warn-text" : "text-subtle"}`}>{children}</p>;
}

/**
 * A host whose cutex lacks a capability: a formal sentence, then the capability's raw name in small mono type (also the
 * hover), so the reason reads plainly and the exact code stays at hand. Used wherever a module or setting needs one.
 */
export function NeedsHostCapability({ text, capability }: { text: string; capability: string }) {
  return <span className="inline-flex flex-wrap items-baseline gap-x-1.5" title={capability} data-needs-capability={capability}>
    <span>{text}</span>
    <span className="font-mono text-caption text-subtle opacity-80">{capability}</span>
  </span>;
}

export function EmptyState({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-3">
      <p className="min-w-0 flex-1 text-xs text-subtle">{children}</p>
      {action}
    </div>
  );
}

/** A part that waits on a cutex route: what it will hold, and which API it needs. */
export function PlannedCard({ api, children }: { api: string; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="py-2.5">
      <p className="text-ui text-muted">{children}</p>
      <p className="mt-1 text-xs text-subtle">{t("settings.pendingCutex", { api })}</p>
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, disabled, label, accent, wrap, fit }: { value: T; options: { value: NoInfer<T>; label: string; /** What the choice means, as a tooltip (the row hint says what the setting is). */ title?: string; /** A small picture before the label (主管头饰's styles). */ icon?: ReactNode; /** `fit`: the picture shown alone when the labels do not fit on one row. */ compactIcon?: ReactNode }[]; onChange(v: NoInfer<T>): void; disabled?: boolean; label?: string; /** The choice in the accent colour (通知 → 事件分级 only, owner 2026-10-19: a column of choices reads at a glance). */ accent?: boolean; /** Long choices: whole choices wrap onto another row in a narrow card instead of scrolling (audit 2026-12-01: 浏览器身份 → 谁可以用 in English at 150 %). */ wrap?: boolean; /** Always one row across the width (docs/ui/choice-controls §4, owner 2026-12-18: 编辑信息's 头像方式): when the labels do not fit, each choice shows its `compactIcon` alone, the label as its tip and name. Never wraps or scrolls. */ fit?: boolean }) {
  const aria = useRowA11y(label);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const root = useRef<HTMLDivElement | null>(null);
  const probe = useRef<HTMLDivElement | null>(null);
  const [compact, setCompact] = useState(false);
  const labels = options.map((o) => o.label).join("\n");
  useLayoutEffect(() => {
    const el = root.current;
    const row = probe.current;
    if (!fit || !el || !row) return;
    // The labels' own width (an unseen copy) against the room: the same answer whichever look is showing.
    const check = () => setCompact(el.clientWidth > 0 && row.scrollWidth > el.clientWidth);
    check();
    // From the pane's own window (a popped-out pane is checked in its own rendering steps).
    const watch = resizeObserverFor(el, check);
    watch?.observe(el);
    return () => watch?.disconnect();
  }, [fit, labels]);
  const selected = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const iconOnly = fit && compact && options.every((o) => o.compactIcon);
  return (
    <div ref={root} role="radiogroup" {...aria} aria-disabled={disabled || undefined} data-segmented-compact={fit ? String(iconOnly) : undefined}
      className={`flex rounded-lg bg-surface-2 p-0.5 ${fit ? "relative w-full min-w-0 gap-0.5" : wrap ? "w-fit max-w-full flex-wrap gap-0.5" : "shrink-0"} ${disabled ? "opacity-50" : ""}`}>
      {fit && (
        // The unseen copy is clipped to the row: wider than the room, it would otherwise let a scrolling parent pan
        // sideways (review 73cbed130: 编辑信息 in English at 640 px moved about 27 px).
        <div aria-hidden data-segmented-probe-box="" className="pointer-events-none invisible absolute inset-0 overflow-hidden">
          <div ref={probe} data-segmented-probe="" className="flex w-max gap-0.5 p-0.5">
            {options.map((o) => <span key={o.value} className={`px-2 py-1 text-xs whitespace-nowrap ${o.icon ? "inline-flex items-center gap-1.5" : ""}`}>{o.icon}{o.label}</span>)}
          </div>
        </div>
      )}
      {options.map((o, i) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            // A choice, never a submit: Segmented also sits inside forms (分叉's 工作副本).
            type="button"
            role="radio"
            aria-checked={on}
            title={iconOnly ? undefined : o.title}
            aria-label={iconOnly ? o.label : undefined}
            data-tip={iconOnly ? o.title || o.label : undefined}
            tabIndex={i === selected ? 0 : -1}
            disabled={disabled}
            onClick={(e) => settingsControlChanged(e.currentTarget, onChange(o.value))}
            onKeyDown={(e) => {
              const next = radioKeyTarget(e.key, i, options.length);
              if (next === null) return;
              e.preventDefault();
              refs.current[next]?.focus();
              settingsControlChanged(e.currentTarget, onChange(options[next]!.value));
            }}
            className={`rounded-md py-1 text-xs whitespace-nowrap ${iconOnly ? "inline-flex min-w-0 flex-1 justify-center px-1" : fit ? "min-w-0 flex-auto px-2" : "px-2.5"} ${o.icon && !iconOnly ? "inline-flex items-center justify-center gap-1.5" : ""} ${FOCUS} ${on ? (accent ? "bg-accent text-on-accent shadow-sm" : "bg-raised text-foreground shadow-sm ring-1 ring-border") : "press text-muted hover:text-foreground"}`}
          >
            {iconOnly ? o.compactIcon : <>{o.icon}{o.label}</>}
          </button>
        );
      })}
    </div>
  );
}

/** Raw controlled text input, for draft forms (add host, add MCP server…) that save with a button. */
export function TextInput({ value, onChange, placeholder, mono, width = "w-64", disabled, invalid, type = "text", maxLength, label, onBlur, onKeyDown, autoFocus, search, inputRef, floatingCounter }: { value: string; onChange(v: string): void; placeholder?: string; mono?: boolean; width?: string; disabled?: boolean; invalid?: boolean; type?: "text" | "password"; maxLength?: number; label?: string; onBlur?(): void; onKeyDown?(e: React.KeyboardEvent<HTMLInputElement>): void; autoFocus?: boolean; /** A filter / search box: never an unsaved edit (lib/settingsDrafts). */ search?: boolean; /** The input (TextField; a field that is a Settings card of its own, lib/settingsDrafts). */ inputRef?: React.Ref<HTMLInputElement>; /** The `maxLength` counter as a small badge on the input's top edge, shown only while focused or near / over the
 *  limit; it never takes a line of its own, so a column of short fields stays compact (Settings → 术语, owner 2026-11-24). */ floatingCounter?: boolean }) {
  const aria = useRowA11y(label);
  const { t } = useI18n();
  const composing = useRef(false);
  const [compositionDraft, setCompositionDraft] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const shown = compositionDraft ?? value;
  const count = compositionDraft === null ? graphemeCount(value) : null;
  const tooLong = count !== null && maxLength !== undefined && count > maxLength;
  const problem = tooLong ? t("input.limitExceeded", { max: maxLength! }) : "";
  useEffect(() => { input.current?.setCustomValidity(problem); }, [problem]);
  const field = (
    <input
      ref={(el) => {
        input.current = el;
        if (typeof inputRef === "function") inputRef(el);
        else if (inputRef) inputRef.current = el;
      }}
      type={type}
      {...aria}
      data-settings-filter={search ? "" : undefined}
      autoComplete={type === "password" ? "off" : undefined}
      value={shown}
      autoFocus={autoFocus}
      disabled={disabled}
      aria-invalid={invalid || tooLong || undefined}
      aria-describedby={maxLength === undefined ? undefined : hintId}
      placeholder={placeholder}
      onCompositionStart={(e) => { composing.current = true; setCompositionDraft(e.currentTarget.value); }}
      onCompositionEnd={(e) => { composing.current = false; setCompositionDraft(null); onChange(e.currentTarget.value); }}
      onChange={(e) => { if (composing.current || isImeComposing(e)) setCompositionDraft(e.target.value); else onChange(e.target.value); }}
      onBlur={() => { if (!composing.current) onBlur?.(); }}
      onKeyDown={(e) => { if (!composing.current && !isImeComposing(e)) onKeyDown?.(e); }}
      className={`${width} ${FIELD} ${mono ? "font-mono text-xs" : ""}`}
    />
  );
  if (maxLength !== undefined && floatingCounter) {
    const near = count !== null && count >= maxLength - FLOATING_COUNTER_NEAR;
    return <span className="group/count relative inline-flex max-w-full">
      {field}
      <span id={hintId} aria-live="polite" data-floating-counter={near || tooLong ? "shown" : ""}
        className={`pointer-events-none absolute -top-2 right-1.5 rounded bg-surface px-1 text-caption leading-4 tabular-nums ${tooLong ? "text-danger" : "text-subtle"} ${near || tooLong ? "" : "opacity-0 group-focus-within/count:opacity-100"}`}>
        {count === null ? "…" : t("input.limitCounter", { n: count, max: maxLength })}{problem ? ` · ${problem}` : ""}
      </span>
    </span>;
  }
  return maxLength === undefined ? field : <span className="inline-flex max-w-full flex-col gap-1">
    {field}<span id={hintId} className={`text-caption/[inherit] ${tooLong ? "text-danger" : "text-subtle"}`} aria-live="polite">
      {count === null ? "…" : t("input.limitCounter", { n: count, max: maxLength })}{problem ? ` · ${problem}` : ""}
    </span>
  </span>;
}

/** A floating counter shows itself this close to the limit (TextInput `floatingCounter`). */
export const FLOATING_COUNTER_NEAR = 4;

/** Raw controlled multi-line input for draft forms (one value per line: MCP args…). */
export function TextArea({ value, onChange, placeholder, mono, width = "w-64", rows = 3, disabled, label }: { value: string; onChange(v: string): void; placeholder?: string; mono?: boolean; width?: string; rows?: number; disabled?: boolean; label?: string }) {
  const aria = useRowA11y(label);
  return (
    <textarea
      {...aria}
      value={value}
      rows={rows}
      disabled={disabled}
      placeholder={placeholder}
      spellCheck={false}
      wrap={mono ? "off" : "soft"}
      onChange={(e) => onChange(e.target.value)}
      className={`${width} resize-y ${FIELD} ${mono ? "font-mono text-xs" : ""}`}
    />
  );
}

/**
 * A text setting saved on commit (Enter or blur), never per keystroke; Esc restores the saved
 * value. After a successful commit "已保存" shows briefly next to the field.
 */
export function TextField({ value, onCommit, placeholder, mono, width = "w-64", disabled, maxLength, label, floatingCounter }: { value: string; onCommit(v: string): Promise<unknown> | void; placeholder?: string; mono?: boolean; width?: string; disabled?: boolean; maxLength?: number; label?: string; /** TextInput `floatingCounter`. */ floatingCounter?: boolean }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const box = useRef<HTMLInputElement | null>(null);
  // Each edit (typing, Esc) is a new revision; a save that failed gives back its text only if none came since (final
  // review 2026-11-18: a late failure never overwrites newer text or an Esc).
  const edits = useRef(0);
  const edit = (next: string | null) => {
    edits.current += 1;
    setDraft(next);
  };
  const commit = async () => {
    if (draft === null) return;
    const next = draft;
    if (maxLength !== undefined && graphemeCount(next) > maxLength) return;
    setDraft(null);
    if (next === value) return;
    const carried = edits.current;
    const run = (async () => {
      if ((await onCommit(next)) === false) throw new Error("not saved");
    })();
    settingsControlChanged(box.current, run);
    try {
      await run;
    } catch {
      if (edits.current === carried) setDraft(next);
      return;
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };
  return (
    <>
      {saved && <span className="text-xs text-subtle">{t("settings.saved")}</span>}
      <TextInput
        inputRef={box}
        label={label}
        mono={mono}
        width={width}
        disabled={disabled}
        maxLength={maxLength}
        floatingCounter={floatingCounter}
        placeholder={placeholder}
        value={draft ?? value}
        onChange={edit}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") void commit();
          if (e.key === "Escape") edit(null);
        }}
      />
    </>
  );
}

/**
 * A number setting: optional slider + a number box + unit suffix. The box keeps what is typed as a
 * draft and applies it (clamped) on Enter / blur, so typing "120" never applies 1 → 12 → 120.
 */
/**
 * A number with an optional slider. `commitOnRelease`: the slider applies only when let go (pointer up,
 * key up, blur) and shows the value it is dragged to meanwhile, for a value that moves the slider itself
 * while it applies (界面缩放 rescales the whole window, the thumb ran away from the pointer).
 */
export function NumberField({ value, range, unit, step = 1, slider, onCommit, disabled, label, placeholder, commitOnRelease }: { value: number | null; range: readonly [number, number]; unit?: string; step?: number; slider?: boolean; onCommit(v: number | null): void; disabled?: boolean; label?: string; placeholder?: string; commitOnRelease?: boolean }) {
  const aria = useRowA11y(label);
  const [draft, setDraft] = useState<string | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const box = useRef<HTMLInputElement | null>(null);
  const release = (e: { currentTarget: Element }) => {
    if (dragging === null) return;
    if (dragging !== value) settingsControlChanged(e.currentTarget, onCommit(dragging));
    setDragging(null);
  };
  const shown = dragging ?? value;
  const commit = () => {
    if (draft === null) return;
    const n = parseClamped(draft, range);
    if (n !== value && (n !== null || draft.trim() === "")) settingsControlChanged(box.current, onCommit(n));
    setDraft(null);
  };
  return (
    <>
      {slider && (
        <input
          type="range"
          {...aria}
          min={range[0]}
          max={range[1]}
          step={step}
          value={shown ?? range[0]}
          disabled={disabled}
          data-settings-control=""
          onChange={(e) => (commitOnRelease ? setDragging(Number(e.target.value)) : settingsControlChanged(e.currentTarget, onCommit(Number(e.target.value))))}
          onPointerUp={commitOnRelease ? release : undefined}
          onKeyUp={commitOnRelease ? release : undefined}
          onBlur={commitOnRelease ? release : undefined}
          className={`w-40 accent-[var(--accent)] ${FOCUS}`}
        />
      )}
      <input
        ref={box}
        type="text"
        inputMode="numeric"
        {...aria}
        disabled={disabled}
        placeholder={placeholder}
        value={draft ?? (shown === null ? "" : String(shown))}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, ""))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (isImeComposing(e)) return;
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setDraft(null);
        }}
        className={`w-16 text-right tabular-nums ${FIELD} py-0.5 text-xs`}
      />
      {unit !== undefined && <span className="w-6 text-xs text-subtle">{unit}</span>}
    </>
  );
}

/**
 * Colour palette picker (外观 → 浅色 / 深色配色): a wrapping row of choices, each a two-tone dot (page and
 * card colour) and its name; a radio group, arrow keys move the choice.
 */
export function SwatchPicker<T extends string>({ value, options, onChange, label, onPoint }: { value: T; options: { value: T; label: string; colors: readonly [string, string] }[]; onChange(v: T): void; label?: string; /** The option under the pointer / keyboard focus (null: none), for a live preview. */ onPoint?(v: T | null): void }) {
  const aria = useRowA11y(label);
  return (
    <div role="radiogroup" {...aria} className="flex max-w-[30rem] flex-wrap justify-end gap-1.5" onMouseLeave={onPoint && (() => onPoint(null))} onBlur={onPoint && ((e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onPoint(null); })}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={(e) => settingsControlChanged(e.currentTarget, onChange(o.value))}
            onMouseEnter={onPoint && (() => onPoint(o.value))}
            onFocus={onPoint && (() => onPoint(o.value))}
            onKeyDown={(e) => {
              const next = radioKeyTarget(e.key, i, options.length);
              if (next === null) return;
              e.preventDefault();
              settingsControlChanged(e.currentTarget, onChange(options[next]!.value));
              (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
            }}
            className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs ${on ? "border-accent bg-accent/10 text-foreground" : "press border-border text-muted hover:text-foreground"} ${FOCUS}`}
          >
            <span aria-hidden className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-border" style={{ background: `linear-gradient(135deg, ${o.colors[0]} 50%, ${o.colors[1]} 50%)` }} />
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

type SelectOption = { value: string; label: string; disabled?: boolean; group?: string; entity?: EntityRef | null; searchText?: string };
const renderOption = (o: SelectOption) => (
  <option key={o.value} value={o.value} disabled={o.disabled}>
    {o.label}
  </option>
);
/** Consecutive options with the same `group` as one run (ungrouped options are runs of their own). */
function optionRuns(options: readonly SelectOption[]): { group?: string; items: SelectOption[] }[] {
  const runs: { group?: string; items: SelectOption[] }[] = [];
  for (const o of options) {
    const last = runs[runs.length - 1];
    if (o.group && last?.group === o.group) last.items.push(o);
    else runs.push({ group: o.group, items: [o] });
  }
  return runs;
}

/**
 * Fixed-width select (`width`: a FIELD_W token, default generic); long labels truncate with a tooltip. Options that
 * name a project, agent or Profile (`entity`) make it an EntitySelect, so each shows its icon (owner 2026-11-24/25);
 * keyboard (↑ / ↓ / type-ahead on the closed trigger), labels and the changed-marker stay a select's.
 */
export function Select<T extends string>({ value, options, onChange, disabled, width = FIELD_W.generic, label, size, active = false, ...data }: { value: T; options: { value: NoInfer<T>; label: string; disabled?: boolean; group?: string; entity?: EntityRef | null; searchText?: string; pinned?: boolean; icon?: ReactNode }[]; onChange(v: NoInfer<T>): void; disabled?: boolean; width?: string; label?: string; size?: "sm";
  /** A filter set away from its default (search filters): accent text and border, so the set ones stand out (review P1-9 P3).
   *  The accent border replaces border-border rather than sitting beside it: the built CSS order let the default win. */
  active?: boolean } & DataAttrs) {
  const aria = useRowA11y(label);
  const current = options.find((o) => o.value === value)?.label;
  if (options.some((o) => o.entity)) {
    return <EntitySelect value={value} options={options} disabled={disabled} width={width} label={aria["aria-label"]} labelledBy={aria["aria-labelledby"]} describedBy={aria["aria-describedby"]}
      onChange={(next, trigger) => settingsControlChanged(trigger, onChange(next as T))} />;
  }
  return (
    <select {...data} {...aria} value={value} disabled={disabled} title={current} data-settings-control="" onChange={(e) => settingsControlChanged(e.currentTarget, onChange(e.target.value as T))} data-select-active={active ? "" : undefined} className={`${width} truncate ${active ? `${(size === "sm" ? FIELD_SM : FIELD).replace("border-border", "border-accent/60")} text-accent` : size === "sm" ? FIELD_SM : FIELD}`}>
      {/* `group`: consecutive options sharing it sit under one <optgroup>. */}
      {optionRuns(options).map((run) =>
        run.group ? (
          <optgroup key={`group:${run.group}`} label={run.group}>
            {run.items.map(renderOption)}
          </optgroup>
        ) : (
          run.items.map(renderOption)
        ),
      )}
    </select>
  );
}

/**
 * A switch while off, both sizes (Director 2026-12-23, after the switch sweep): the track's outline is drawn in the
 * subtle text colour at half strength, and at full strength while disabled / with a reason so it still reads through the
 * half opacity on a dark card, where the border colour vanished; the knob is the same muted dot in both sizes
 * (docs/ui/popover-style.md: no white dot).
 */
const TOGGLE_OFF_TRACK = "bg-surface-2 ring-1 ring-inset ring-subtle/50 disabled:ring-subtle aria-disabled:ring-subtle";
const TOGGLE_OFF_KNOB = "bg-subtle";

/**
 * The switch for one on/off option (owner 2026-12-23: a single on/off option is a switch, never a check box).
 * `size="sm"`: 16 × 28 for a popover row (docs/ui/popover-style.md §4), with a muted knob while off. `reason`: it
 * cannot be changed now and why — shown on hover and focus, read out, and the press does nothing (memory
 * feedback-disabled-button-reason; `disabled` is for a short wait such as a write on its way).
 */
export function Toggle({ checked, onChange, disabled, reason, label, size = "md", ...data }: {
  checked: boolean | null;
  onChange(v: boolean): void;
  disabled?: boolean;
  reason?: string | null;
  label?: string;
  size?: "md" | "sm";
  id?: string;
  "aria-describedby"?: string;
} & DataAttrs) {
  const aria = useRowA11y(label);
  return (
    <button
      type="button"
      role={checked === null ? "checkbox" : "switch"}
      {...aria}
      {...data}
      aria-checked={checked ?? "mixed"}
      disabled={disabled}
      aria-disabled={reason ? true : undefined}
      data-disabled-reason={reason || undefined}
      data-tip={reason || data["data-tip"] || undefined}
      aria-description={reason || undefined}
      onClick={(e) => { if (!reason) settingsControlChanged(e.currentTarget, onChange(!checked)); }}
      className={`press-solid relative ${size === "sm" ? "h-4 w-7" : "h-5 w-9"} shrink-0 rounded-full transition-colors disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 ${FOCUS} ${checked ? "bg-accent" : TOGGLE_OFF_TRACK}`}
    >
      <span className={checked === null ? "absolute top-1/2 left-1/2 h-0.5 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-muted" : size === "sm"
        ? `absolute top-0.5 size-3 rounded-full transition-all ${checked ? "left-[14px] bg-on-accent" : `left-0.5 ${TOGGLE_OFF_KNOB}`}`
        : `absolute top-0.5 h-4 w-4 rounded-full transition-all ${checked ? "left-[18px] bg-on-accent shadow" : `left-0.5 ${TOGGLE_OFF_KNOB}`}`} />
    </button>
  );
}

/**
 * A check box (several independent picks in a table or list: delivery channels, grants, "remember
 * this person"); one on/off setting in a row is a `Toggle`. Same look as the notification matrix.
 * Inside a `<label>` the label text toggles it too.
 */
export function Checkbox({ checked, onChange, disabled, label }: { checked: boolean; onChange(v: boolean): void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => settingsControlChanged(e.currentTarget, onChange(!checked))}
      className={`press-solid flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors disabled:opacity-40 ${FOCUS} ${checked ? "border-accent bg-accent text-on-accent" : "border-border bg-background hover:border-accent/70"}`}
    >
      {checked && <Check size={12} strokeWidth={3} />}
    </button>
  );
}

/**
 * A boolean setting that may be left at a default: one switch showing the effective value and a ↺
 * in the reset slot, visible only while a value is stored (`explicit`). Switching always stores a
 * value; ↺ clears it (`onReset`). `resetTitle` names the default (「恢复默认（开）」).
 */
export function DefaultableToggleRow({ label, hint, checked, explicit, onChange, onReset, disabled, resetTitle, agents, source, allHosts }: SettingEffect & { label: ReactNode; hint?: ReactNode; checked: boolean; explicit: boolean; onChange(v: boolean): void; onReset(): void; disabled?: boolean; resetTitle: string }) {
  return (
    <SettingRow label={label} hint={hint} agents={agents} source={source} allHosts={allHosts} reset={<ResetButton disabled={disabled || !explicit} onClick={onReset} title={resetTitle} />}>
      <Toggle checked={checked} disabled={disabled} onChange={onChange} />
    </SettingRow>
  );
}

/**
 * The settings button, on the shared faces (components/Button `btn`) through ReasonButton (UI audit P0-1): `reason` says
 * why it cannot act (hover / focus, `onBlocked` on a press), `disabled` stays for a short busy state; `danger` for a
 * destructive action, `size` "sm" in dense rows; `title` is an app tip, never a native one; `type` defaults to "button".
 */
export function Button({ children, onClick, primary, disabled, title, danger, size, wrap, reason, onBlocked, type = "button", className = "", ...data }: { children: ReactNode; onClick(e: React.MouseEvent<HTMLButtonElement>): void; primary?: boolean; disabled?: boolean; title?: string; danger?: boolean; size?: ButtonSize; /** A long label wraps inside the row (btnShape `wrap`). */ wrap?: boolean; reason?: string | null; onBlocked?(): void; type?: "button" | "submit"; className?: string } & DataAttrs) {
  return (
    <ReasonButton
      {...data}
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      reason={reason}
      onBlocked={onBlocked}
      className={`${btn({ variant: primary ? "primary" : "secondary", size, danger, wrap })} ${className}`}
    >
      {children}
    </ReasonButton>
  );
}

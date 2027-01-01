import { CORE_NAME } from "../../../shared/brand";
import { isImeComposing } from "../lib/ime";
// The composer's single 「规则」 chip. Option B (owner 2026-10-26): a header (the agent's avatar, a crown for
// a Director, one line of what the switches mean); Claude agents switch between the Cutex rules and their
// unchanged Claude permission rules with a pill; Codex agents get only the Cutex rules. The popover is as
// tall as its content (its shape is known before the rules arrive). The chip's tip says 「Cutex n · Claude n」.
// The Claude column contains:
// - which tools the agent can reach (its cutex write / command switches; a permission mode never
//   turns a disabled tool on) — a warn dot on the chip while one is off;
// - the persistent "always allow" rules of the agent's workspace (cutex `claude-permission-rules`):
//   listed, removable and addable here. cutex keeps them per working directory (shared by every
//   Claude agent there, never written into the repository) and hands them to running agents;
// - the Claude Code sources note (components/ClaudeCodeSourcesNote).
// The permission menu itself lists only the modes.
import { useEffect, useState, type ReactNode } from "react";
import { CircleHelp, Crown, ShieldCheck, SquareTerminal } from "lucide-react";
import { Icon, type IconName } from "@cutex-desktop/ui-icons";
import { btn } from "./Button";
import { InfoMark } from "./InfoMark";
import type { ClaudePermissionRules } from "../../../shared/ipc";
import { useI18n } from "../i18n";
import { CLAUDE_CODE_SOURCES_FEATURE } from "../lib/claudeCodeSources";
import { claudeRulesChipShown, claudeToolsOff } from "@cutex-desktop/cutex-client/permissions";
import { featuresOf, useApp } from "../store";
import { convApi, useConvScope } from "../lib/conversationScope";
import { ClaudeCodeSourcesNote } from "./ClaudeCodeSourcesNote";
import { Popover } from "./Menu";
import { CutexRulesPanel, type CutexRulesPanelProps } from "./CutexRulesChip";
import { cachedClaudeRules, loadApprovalRules, loadClaudeRules, rememberClaudeRules, watchApprovalRules } from "../lib/rulesSnapshot";
import { captureHostAction } from "../lib/hostSwitch";
import { useConvSession } from "../lib/workspaceRowView";
import { Avatar } from "./Avatar";

type Note = { kind: "live" | "nextStart" } | { kind: "failed"; error: string };

export function RulesChip({
  hostId,
  sessionId,
  claude,
  write,
  exec,
  rulesFeature,
  cutex,
  iconOnly = false,
  extra,
  openSignal,
}: {
  hostId: string | null | undefined;
  sessionId: string;
  claude: boolean;
  write: boolean | null;
  exec: boolean | null;
  rulesFeature: boolean;
  cutex?: CutexRulesPanelProps;
  /** A runtime's own block above the tabs (Gemini: who approves its tools, components/GeminiAuthority). */
  extra?: React.ReactNode;
  /** Opens the panel (e.g. the Gemini prompt's 「在规则面板中设置」). */
  openSignal?: number;
  /** A narrow toolbar: the icon (and the warn dot) only, so the permission chip keeps its width. */
  iconOnly?: boolean;
}) {
  const { t } = useI18n();
  const conv = useConvScope();
  const rulesHostId = hostId ?? conv?.hostId ?? "local";
  const sourcesFeature = useApp((s) => featuresOf(s, hostId).has(CLAUDE_CODE_SOURCES_FEATURE));
  const off = claudeToolsOff({ write, exec });
  // The count on the chip: read once per agent, then kept current by the popover's list.
  const [count, setCount] = useState<number | null>(null);
  const [cutexCount, setCutexCount] = useState<number | null>(null);
  const [tab, setTab] = useState<"cutex" | "claude">("cutex");
  const session = useConvSession(rulesHostId, sessionId);
  useEffect(() => {
    setCount(cachedClaudeRules(rulesHostId, sessionId)?.allow.length ?? null);
    if (!claude || !rulesFeature) return;
    let live = true;
    const load = () => { void loadClaudeRules(rulesHostId, sessionId, convApi(conv, sessionId)).then(
      (v) => live && v && setCount(v.allow.length),
      () => undefined, // Unreadable: no count; the popover shows the error.
    ); };
    load();
    const stop = watchApprovalRules(rulesHostId, (change) => {
      if (change === "reset") setCount(null);
      else if (change === "resync") load();
    });
    return () => {
      live = false;
      stop();
    };
  }, [claude, rulesFeature, sessionId, rulesHostId]);
  const cutexApi = cutex?.api;
  useEffect(() => {
    if (!cutexApi) { setCutexCount(null); return; }
    let live = true;
    const load = () => { void loadApprovalRules(rulesHostId, cutexApi).then((v) => {
      if (live && v) setCutexCount(v.rules.filter((rule) => rule.subject.cutexSessionId === sessionId && rule.enabled && !rule.expired).length);
    }, () => {}); };
    load();
    const stop = watchApprovalRules(rulesHostId, (change) => { if (change === "reset") setCutexCount(null); else load(); });
    return () => { live = false; stop(); };
  }, [cutexApi, rulesHostId, sessionId]);
  const showClaude = claudeRulesChipShown({ claude, rulesFeature, toolsOff: off, sourcesFeature });
  if (!showClaude && !cutex && !extra) return null;
  const offText = off.length ? t("composer.claude.toolsOff", { tools: off.map((k) => t(k === "write" ? "composer.claude.toolWrite" : "composer.claude.toolExec")).join(t("composer.claude.listSeparator")) }) : null;
  const total = (showClaude ? count ?? 0 : 0) + (cutexCount ?? 0);
  // The count on the chip is the sum; the tip says what it is made of (owner 2026-10-26).
  const parts = [cutex ? t("approvals.rules.chipPart", { name: CORE_NAME, n: cutexCount ?? 0 }) : null, showClaude ? t("approvals.rules.chipPart", { name: "Claude", n: count ?? 0 }) : null].filter(Boolean).join(" · ");
  const title = [t("composer.claude.rulesChip") + (parts ? `: ${parts}` : ""), showClaude ? offText : null, cutex ? t("approvals.rules.chip.hint") : null].filter(Boolean).join("\n");
  const tabs = !!cutex && showClaude;
  const shown = !cutex ? "claude" : !showClaude ? "cutex" : tab;
  const director = cutex?.identityRole === "director";
  const name = session?.displayName ?? cutex?.displayName ?? sessionId;
  return (
    <Popover
      openSignal={openSignal}
      triggerTitle={title}
      width={cutex ? "w-[40rem] max-w-[calc(100vw-2rem)]" : "w-80 max-w-[calc(100vw-2rem)]"}
      fitViewport
      panelScrolls
      trigger={
        <span className="relative flex items-center gap-1" data-testid="claude-rules-chip">
          <ShieldCheck size={13} className="shrink-0" aria-hidden />
          {!iconOnly && (
            <span className="trim-cap whitespace-nowrap">
              {t("composer.claude.rulesChip")}
              {total ? <span className="ml-1 tabular-nums">{total}</span> : null}
            </span>
          )}
          {off.length > 0 && <span className="absolute -top-0.5 left-2.5 h-1.5 w-1.5 rounded-full bg-warn" data-testid="claude-rules-tools-off" aria-hidden />}
        </span>
      }
    >
      {() => (
        <div data-rules-panel="" className="flex min-h-0 flex-col p-1.5">
          <div className="flex shrink-0 items-center gap-2.5 px-1 pb-2" data-rules-header="">
            <span className="relative shrink-0">
              <Avatar name={name} avatar={session?.avatar} seed={session?.cutexSessionId ?? sessionId} size={28} />
              {director && <span className="absolute -right-1 -bottom-1 flex size-3.5 items-center justify-center rounded-full bg-surface text-accent" data-rules-crown=""><Crown size={9} aria-hidden /></span>}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-ui font-semibold">{t("approvals.rules.title", { name })}</span>
              <span className="block truncate text-caption text-subtle">{t(shown === "claude" ? "approvals.rules.subtitleClaude" : "approvals.rules.subtitle")}</span>
            </span>
            {cutex && <span className="shrink-0 text-subtle" data-tip={t("approvals.rules.explainer")} aria-label={t("approvals.rules.explainer")}><CircleHelp size={14} aria-hidden /></span>}
          </div>
          {extra}
          {tabs && (
            <div role="tablist" className="mb-2 flex shrink-0 rounded-full bg-surface-2 p-0.5" data-rules-tabs="">
              {(["cutex", "claude"] as const).map((id) => (
                <button key={id} type="button" role="tab" aria-selected={shown === id} data-rules-tab={id} onClick={() => setTab(id)} className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-2 py-1 text-meta ${shown === id ? "bg-background text-foreground shadow-e1" : "text-muted hover:text-foreground"}`}>
                  {id === "cutex" ? <ShieldCheck size={13} aria-hidden /> : <SquareTerminal size={13} aria-hidden />}
                  {t(id === "cutex" ? "approvals.rules.tabCutex" : "approvals.rules.tabClaude")}
                  <span className={`rounded-full px-1.5 text-caption tabular-nums ${shown === id ? "bg-accent-soft text-accent" : "bg-background/60 text-subtle"}`}>{id === "cutex" ? cutexCount ?? 0 : count ?? 0}</span>
                  {id === "claude" && off.length > 0 && <span className="size-1.5 rounded-full bg-warn" aria-hidden />}
                </button>
              ))}
            </div>
          )}
          {/* Owner 2026-12-10: switching tabs never changes the panel's height. Both bodies share one grid cell, so it is
              as tall as the taller one; the other stays laid out but invisible and inert. Past the cap each scrolls inside.
              The popover itself does not scroll (Popover panelScrolls, owner 2026-12-15): one scroll bar, only on overflow. */}
          <div data-rules-bodies="" className="grid max-h-[min(30rem,60vh)] min-h-0 grid-rows-[minmax(0,1fr)]">
          {showClaude && (shown === "claude" || tabs) && <div data-testid="claude-rules-panel" {...tabBody(tabs, shown === "claude")} className={`flex min-w-0 flex-col gap-2 text-xs ${TAB_BODY}`}>
            <ClaudeToolsCard write={write} exec={exec} offText={offText} />
            {rulesFeature && <ClaudeAllowRules key={`${rulesHostId}:${sessionId}`} hostId={rulesHostId} sessionId={sessionId} onView={(v) => setCount(v.allow.length)} />}
            <ClaudeCodeSourcesNote hostId={hostId} sessionId={sessionId} compact />
          </div>}
          {cutex && <div data-rules-body="cutex" {...(tabs ? tabBody(true, shown === "cutex") : { hidden: shown !== "cutex" })} className={TAB_BODY}><CutexRulesPanel key={`${rulesHostId}:${sessionId}`} {...cutex} onCount={setCutexCount} /></div>}
          </div>
        </div>
      )}
    </Popover>
  );
}

/** A tab body in the shared cell: the shown one, or kept for its height (invisible, inert, hidden from readers). */
const TAB_BODY = "col-start-1 row-start-1 min-h-0 overflow-y-auto overscroll-contain";
function tabBody(tabs: boolean, active: boolean): { "data-tab-active"?: string; inert?: boolean; "aria-hidden"?: boolean; style?: React.CSSProperties } {
  if (!tabs) return {};
  return active ? { "data-tab-active": "" } : { inert: true, "aria-hidden": true, style: { visibility: "hidden" } };
}

// The Claude tab in the Cutex tab's look (owner 2026-12-11: 「好丑」 — plain stacked text): grouped cards, each with an
// icon tile, a title and one line under it; longer explanations behind an (i). Appearance only.

/** An icon tile in the Cutex tab's style (CutexRulesChip KindTile): the hue mixed with the surface, both themes. */
function Tile({ name, hue }: { name: IconName; hue: number }) {
  const color = `hsl(${hue} 60% 48%)`;
  return <span className="flex size-7 shrink-0 items-center justify-center rounded-ctl" style={{ color, background: `color-mix(in srgb, ${color} 15%, transparent)` }}><Icon name={name} size="sm" /></span>;
}

/** A card's head: tile, title (an optional count), one line under it, (i) and anything on the right. */
function CardHead({ tile, title, count, sub, subTone = "subtle", subTip, info, right }: { tile: ReactNode; title: string; count?: number; sub: ReactNode; subTone?: "subtle" | "warn"; subTip?: string; info?: string; right?: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5" data-card-head="">
      {tile}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-meta font-medium text-foreground">
          <span className="truncate">{title}</span>
          {count !== undefined && count > 0 && <span className="rounded-full bg-accent-soft px-1.5 text-caption tabular-nums text-accent">{count}</span>}
        </span>
        <span className={`block truncate text-caption ${subTone === "warn" ? "text-warn-text" : "text-subtle"}`} data-tip={subTip}>{sub}</span>
      </span>
      {right}
      {info && <InfoMark text={info} />}
    </div>
  );
}

const CARD = "rounded-inner bg-surface-2/40 px-2 py-2";

/** 工具: whether the agent can write files and run commands (its cutex switches; a permission mode never turns them on). */
function ClaudeToolsCard({ write, exec, offText }: { write: boolean | null; exec: boolean | null; offText: string | null }) {
  const { t } = useI18n();
  // Each tool a tag on the head's right: its name and whether it is on (warn when off).
  const tool = (key: "write" | "exec", on: boolean, icon: IconName) => {
    const label = t(key === "write" ? "composer.claude.toolWriteLabel" : "composer.claude.toolExecLabel");
    const state = t(on ? "composer.claude.toolStateOn" : "composer.claude.toolStateOff");
    return (
      <li key={key} data-claude-tool={key} data-on={on ? "" : undefined} data-tip={`${label}: ${state}`} className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-caption ${on ? "bg-surface-2 text-muted" : "bg-warn/15 text-warn-text"}`}>
        <Icon name={icon} size="xs" />
        <span>{label}</span>
        <span className={on ? "text-ok-text" : ""}>{state}</span>
      </li>
    );
  };
  return (
    <section className={offText ? "rounded-inner bg-warn/10 px-2 py-2" : CARD} data-testid="claude-tools-note">
      <CardHead
        tile={<Tile name="tool" hue={205} />}
        title={t("composer.claude.toolsTitle")}
        sub={offText ?? t("composer.claude.toolsAllOn")}
        subTone={offText ? "warn" : "subtle"}
        subTip={offText ?? undefined}
        info={t("composer.claude.toolsOn")}
        right={<ul className="flex shrink-0 items-center gap-1">{tool("write", write !== false, "edit")}{tool("exec", exec !== false, "toolCommand")}</ul>}
      />
    </section>
  );
}

/** Compatibility wrapper for the focused Claude-column tests and callers outside Composer. */
export function ClaudeRulesChip(props: Omit<Parameters<typeof RulesChip>[0], "claude" | "cutex">) {
  return <RulesChip {...props} claude />;
}

export function ClaudeAllowRules({ sessionId, hostId = "local", onView }: { sessionId: string; hostId?: string; /** Every list cutex answered (load / save). */ onView?(view: ClaudePermissionRules): void }) {
  const conv = useConvScope();
  const { t } = useI18n();
  const [view, setView] = useState<ClaudePermissionRules | null>(() => cachedClaudeRules(hostId, sessionId));
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    setView(cachedClaudeRules(hostId, sessionId));
    setError(null);
    const load = () => { void loadClaudeRules(hostId, sessionId, convApi(conv, sessionId)).then(
      (v) => live && v && setView(v),
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    ); };
    load();
    const stop = watchApprovalRules(hostId, (change) => {
      if (change === "reset") { setView(null); setError(null); }
      else if (change === "resync") load();
    });
    return () => {
      live = false;
      stop();
    };
  }, [sessionId, hostId]);

  const save = async (allow: string[]) => {
    if (!view) return;
    const current = captureHostAction(hostId);
    setSaving(true);
    try {
      const next = await convApi(conv, sessionId).setClaudePermissionRules(sessionId, allow, view.revision);
      if (!current()) return;
      setView(next);
      rememberClaudeRules(hostId, sessionId, next);
      const mine = next.sessions?.find((s) => s.cutexSessionId === sessionId);
      setNote({ kind: mine?.status === "live" ? "live" : "nextStart" });
    } catch (e) {
      if (!current()) return;
      setNote({ kind: "failed", error: e instanceof Error ? e.message : String(e) });
      // A conflict or refusal: show what cutex has now.
      void loadClaudeRules(hostId, sessionId, convApi(conv, sessionId), true).then(setView, () => {});
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (view) onView?.(view);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const add = () => {
    const rule = draft.trim();
    if (!rule || !view) return;
    if (!view.allow.includes(rule)) void save([...view.allow, rule]);
    setDraft("");
  };

  return (
    <section className={CARD} data-testid="claude-allow-rules">
      <CardHead
        tile={<Tile name="approvals" hue={150} />}
        title={t("composer.claude.rulesCardTitle")}
        count={view?.allow.length}
        sub={view ? t("composer.claude.rulesScope", { workspace: view.workspace }) : t("composer.claude.rulesTitle")}
        subTip={view?.workspace}
        info={t("composer.claude.rulesHint")}
      />
      {error && <p className="mt-1.5 px-1 text-caption text-danger">{t("composer.claude.rulesLoadFailed", { error })}</p>}
      {view && !view.supported && <p className="mt-1.5 rounded-ctl bg-warn/10 px-2 py-1 text-caption text-warn-text">{t("composer.claude.rulesUnsupported")}</p>}
      {view && (
        <>
          {view.allow.length === 0 ? (
            <div className="mt-1.5 rounded-inner border border-dashed border-border px-2.5 py-2" data-claude-rules-empty="">
              <p className="text-meta text-muted">{t("composer.claude.rulesEmpty")}</p>
              <p className="mt-0.5 text-caption text-subtle">{t("composer.claude.rulesEmptyHow")}</p>
            </div>
          ) : (
            <ul className="mt-1.5 flex max-h-36 flex-col gap-0.5 overflow-auto" data-claude-rules-list="">
              {view.allow.map((rule) => (
                <li key={rule} data-claude-rule={rule} className="group flex items-center gap-2 rounded-inner bg-surface-2/60 py-0.5 pr-0.5 pl-2.5">
                  <span className="min-w-0 flex-1 truncate font-mono text-caption text-foreground" data-tip={rule}>{rule}</span>
                  <button
                    type="button"
                    onClick={() => void save(view.allow.filter((r) => r !== rule))}
                    disabled={saving}
                    aria-label={t("composer.claude.ruleRemove", { rule })}
                    data-tip={t("composer.claude.ruleRemove", { rule })}
                    className={btn({ variant: "ghost", size: "sm", icon: true, danger: "hover" })}
                  >
                    <Icon name="close" size="xs" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2 flex items-center gap-1.5">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (isImeComposing(e)) return;
                // Keep Enter / digits for this field: the menu would pick an item otherwise.
                e.stopPropagation();
                if (e.key === "Enter") add();
              }}
              placeholder={t("composer.claude.rulePlaceholder")}
              aria-label={t("composer.claude.ruleAdd")}
              disabled={saving}
              // The app's field (settings/Form FIELD) with the rule in mono.
              className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1 font-mono text-xs outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/30 disabled:opacity-50"
            />
            <button type="button" onClick={add} disabled={saving || !draft.trim()} data-tip={t("composer.claude.ruleAdd")} aria-label={t("composer.claude.ruleAdd")} className={btn({ size: "sm" })} data-claude-rule-add="">
              <Icon name="add" size="xs" className="mr-1 -ml-0.5" />
              {t("composer.claude.ruleAddShort")}
            </button>
          </div>
        </>
      )}
      {note && (
        <p className={`mt-1.5 px-1 text-caption ${note.kind === "failed" ? "text-danger" : "text-ok-text"}`} role={note.kind === "failed" ? "alert" : "status"}>
          {note.kind === "failed" ? t("composer.claude.rulesFailed", { error: note.error }) : note.kind === "live" ? t("composer.claude.rulesLive") : t("composer.claude.rulesNextStart")}
        </p>
      )}
    </section>
  );
}

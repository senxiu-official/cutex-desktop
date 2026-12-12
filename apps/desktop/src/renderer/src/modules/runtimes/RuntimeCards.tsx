// Settings → 运行时 (owner 2026-12-10: 「重新设计这个控件」, option A chosen). One identical card per runtime from
// useRuntimeCard: name, the version new agents get, a status chip and one primary action; a 「在用」 line of version chips
// (active agents only) with the batch upgrade; one 「旧版本与清理」 row; technical facts, agent lists, the cleanup plan and
// component details in panels, outcomes as toasts. Nothing in a card mounts or unmounts while an action runs: labels swap
// in place inside fixed-size rows (no layout shift on 检查更新 / 更新 / 刷新 / 升级).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n, type MessageKey } from "../../i18n";
import { AgentLink } from "../../components/AgentLink";
import { AnchoredPanel } from "../../components/AnchoredPanel";
import { ComponentCard } from "../../components/ComponentCard";
import { ComponentIndexPanel } from "../../components/ComponentIndexPanel";
import { Tag } from "../../components/Tag";
import { Button, Section, SettingsGroup } from "../../components/settings/Form";
import { checkComponentIndex, loadComponents, requestComponent } from "../../lib/componentStore";
import { captureHostAction } from "../../lib/hostSwitch";
import { offerUndo } from "../../lib/undoToast";
import { SHELF_TOAST_MS } from "../../lib/shelves";
import { acpRepinPageOpen, previewAcpRepin, runAcpRepin, trackAcpRepin, type AcpRepinTarget } from "../../lib/acpRepinStore";
import { pruneOutcomeSummary, pruneVersionLabel, pruneVersionSize, runtimeBytes, runtimePruneReasonWords, shownPruneReasons } from "../../lib/runtimePruneView";
import { pruneRuntimeVersions, refreshRuntimePrune, useRuntimePruneStore, watchRuntimePrune } from "../../lib/runtimePruneStore";
import { refreshRuntimePackages, revertRuntimePackageRun, startRuntimePackageUpgrade } from "../../lib/runtimePackageStore";
import { useHostRuntimePackages, useOutdatedClaudeRuntimeAgents } from "../../lib/runtimePackagesView";
import { refreshRuntimes } from "../../lib/runtimesStore";
import { setSettingsHost } from "../../lib/settingsHost";
import { useTargetHostId } from "../../lib/targetHost";
import { services } from "../app";
import { useApp } from "../../store";
import { cardToast, reclaimText, useOutcomeToasts, useRuntimeCard, useShownRuntimes, type RuntimeCardData } from "./useRuntimeCard";
import type { RuntimeId, VersionUse } from "./runtimeCardModel";


const STATUS_KEY: Record<string, MessageKey> = {
  ready: "runtimes.card.status.ready", needsDeps: "runtimes.card.status.needsDeps", notInstalled: "runtimes.card.status.notInstalled",
  installing: "runtimes.card.status.installing", needsUser: "runtimes.card.status.needsUser", updateCutex: "runtimes.card.status.updateCutex",
  error: "runtimes.card.status.error", waiting: "runtimes.card.status.waiting", yanked: "runtimes.card.status.yanked", unknown: "runtimes.card.status.unknown",
};

export function RuntimeCards() {
  const { t } = useI18n();
  const hostId = useTargetHostId();
  const shown = useShownRuntimes();
  useUpgradeToasts(hostId);
  usePruneToasts(hostId);
  useEffect(() => watchRuntimePrune(hostId), [hostId]);
  useEffect(() => acpRepinPageOpen(), []);
  useEffect(() => void refreshRuntimePrune(hostId), [hostId]);
  // One 刷新 for the page (it was one per card): runtimes, cleanup plan, components and upgrades, read again in place.
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    setRefreshing(true);
    void Promise.allSettled([refreshRuntimes(hostId), refreshRuntimePrune(hostId), loadComponents(hostId), refreshRuntimePackages(hostId)]).then(() => setRefreshing(false));
  };
  const toolbar = (
    <SettingsGroup agents="none" source="host">
      <div className="mb-2 flex items-center justify-end">
        <Button disabled={refreshing} onClick={refresh}><span className="inline-flex min-w-[4.5rem] items-center justify-center gap-1.5"><Icon name="refresh" size="xs" className={refreshing ? "animate-spin" : undefined} />{t("runtimes.card.refresh")}</span></Button>
      </div>
    </SettingsGroup>
  );
  return <>{toolbar}{shown.map((id) => <RuntimeCard key={id} id={id} />)}</>;
}


function RuntimeCard({ id }: { id: RuntimeId }) {
  const { t } = useI18n();
  const card = useRuntimeCard(id);
  useOutcomeToasts(card);
  return (
    <Section title={<CardTitle card={card} />} actions={<PrimaryButton card={card} />}>
      <div className="min-w-0 py-1 text-xs" data-runtime-card={id}>
        <Row label={t("runtimes.card.newAgents")}>
          <span className="min-w-0 truncate font-mono text-foreground" title={card.current ?? undefined}>{card.current ?? t("runtimes.noCurrent")}</span>
        </Row>
        <Row label={t("runtimes.card.inUse")} end={<UpgradeButton card={card} />}>
          <VersionChips card={card} />
        </Row>
        {card.cleanup && <Row label={t("runtimes.card.cleanup")} end={<CleanupButton card={card} />}><CleanupSummary card={card} /></Row>}
      </div>
    </Section>
  );
}

/** A fixed-height row: label, value, an action at the end (its width reserved by the button itself). */
function Row({ label, children, end }: { label: string; children: ReactNode; end?: ReactNode }) {
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/60 py-1.5 first:border-t-0">
      <span className="w-28 shrink-0 text-muted">{label}</span>
      <span className="flex min-w-[12rem] flex-1 flex-wrap items-center gap-1.5">{children}</span>
      {end && <span className="ml-auto shrink-0">{end}</span>}
    </div>
  );
}

function CardTitle({ card }: { card: RuntimeCardData }) {
  const { t } = useI18n();
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span>{card.name}</span>
      <StatusChip card={card} />
      {card.experimental && <Tag tone="attention" title={t(card.experimental)} data-runtime-experimental={card.id}>{t("runtimes.card.experimental")}</Tag>}
      <FactsButton card={card} />
    </span>
  );
}

function StatusChip({ card }: { card: RuntimeCardData }) {
  const { t } = useI18n();
  const s = card.status;
  const words = t(STATUS_KEY[s.key] ?? "runtimes.card.status.unknown");
  // Fixed minimum width: 读取中 → 已就绪 swaps without moving the title.
  return <Tag tone={s.tone} fit className="min-w-[4.5em]" title={s.code ? `${words}（${s.code}）` : undefined} data-runtime-status={s.key}>{words}</Tag>;
}

/** The one button: 检查更新 / 正在检查… / 更新到 x / 安装 / 查看; the same width in every state. */
function PrimaryButton({ card }: { card: RuntimeCardData }) {
  const { t } = useI18n();
  const anchor = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const a = card.action;
  const checkToast = useCheckToast(card);
  const name = card.componentName;
  const label = a.kind === "check" ? t(a.running ? "runtimes.card.checking" : "runtimes.card.check")
    : a.kind === "update" ? t("runtimes.card.updateTo", { version: a.version })
    : a.kind === "useSafe" ? t("runtimes.card.useSafe", { version: a.version })
    : a.kind === "install" ? t("runtimes.card.install")
    : a.kind === "busy" ? t(card.status.key === "installing" ? "runtimes.card.updating" : "runtimes.card.reading")
    : a.kind === "view" ? t("runtimes.card.view")
    : a.kind === "backend" ? t("runtimes.card.check")
    : null;
  if (label === null) return null;
  const run = () => {
    if (a.kind === "check" && name) { checkToast.arm(); void checkComponentIndex(card.hostId, name); }
    else if ((a.kind === "update" || a.kind === "useSafe") && name) void requestComponent(card.hostId, name, "install", { version: a.version });
    else if (a.kind === "install" && name) void requestComponent(card.hostId, name, "install");
    else if (a.kind === "view") setOpen(true);
    else if (a.kind === "backend") { services.ui.openSettings("backend"); setSettingsHost(card.hostId); }
  };
  return (
    <SettingsGroup agents="newAgents" source="host">
      <span ref={anchor} className="inline-flex">
        <Button primary={a.kind === "update" || a.kind === "install" || a.kind === "useSafe"} disabled={a.kind === "busy" || (a.kind === "check" && a.running)} title={a.kind === "backend" ? t("runtimes.card.codexUpdateHint") : undefined} onClick={run}>
          <span className="inline-block w-[8.5rem] truncate text-center" title={label} data-runtime-action={a.kind}>{label}</span>
        </Button>
      </span>
      {open && name && card.state && card.state.kind !== "body" && card.state.kind !== "waiting" && card.entry && (
        <AnchoredPanel anchor={anchor} side="below" label={card.name} onClose={() => setOpen(false)} className="w-[26rem] max-w-[calc(100vw-2rem)]" data-runtime-view={card.id}>
          <div className="space-y-2 p-3 text-xs">
            <ComponentCard name={name} hostId={card.hostId} state={card.state} refusal={card.entry.refusal?.name === name && card.entry.refusal.action !== "indexCheck" ? card.entry.refusal.error : null} variant="compact" offerAbove />
            <ComponentIndexPanel name={name} hostId={card.hostId} component={card.component} entry={card.entry} title={card.name} />
          </div>
        </AnchoredPanel>
      )}
    </SettingsGroup>
  );
}

/** 检查更新 says what it found once, as a toast (it was a lasting 「已是推荐版本」 box). */
function useCheckToast(card: RuntimeCardData) {
  const { t } = useI18n();
  const armed = useRef(false);
  const op = card.entry?.list?.indexOperation ?? null;
  const refusal = card.entry?.refusal?.action === "indexCheck" && card.entry.refusal.name === card.componentName ? card.entry.refusal.error : null;
  useEffect(() => {
    if (!armed.current) return;
    if (refusal) { armed.current = false; cardToast(t("runtimes.card.toast.checkFailed", { name: card.name, error: `${refusal.message}（${refusal.code}）` }), "error"); return; }
    if (!op || op.state === "running") return;
    armed.current = false;
    if (op.state === "failed") return cardToast(t("runtimes.card.toast.checkFailed", { name: card.name, error: op.error ?? op.state }), "error");
    const offer = card.index?.offer;
    cardToast(offer?.kind === "adapterUpdate" ? t("runtimes.card.toast.updateFound", { name: card.name, version: offer.version }) : t("runtimes.card.toast.upToDate", { name: card.name, version: card.current ?? "—" }));
  }, [op, refusal, card.index, card.name, card.current, t]);
  return { arm: () => { armed.current = true; } };
}

/** (i) → the technical facts (dependencies, CLI / SDK, path, index source and times) and the way to a Profile. */
function FactsButton({ card }: { card: RuntimeCardData }) {
  const { t } = useI18n();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (!card.facts.length) return null;
  return (
    <>
      <button ref={anchor} type="button" aria-label={t("runtimes.card.details")} aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex size-5 items-center justify-center rounded text-subtle hover:bg-hover hover:text-foreground"><Icon name="info" size="sm" /></button>
      {open && (
        <AnchoredPanel anchor={anchor} side="below" label={t("runtimes.card.details")} onClose={() => setOpen(false)} className="w-[24rem] max-w-[calc(100vw-2rem)]" data-runtime-facts={card.id}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 p-3 text-xs font-normal">
            {card.facts.map((f) => <FactRow key={f.label} label={f.label} value={f.value} />)}
          </dl>
          {card.id !== "native" && card.id !== "claude" && (
            <div className="border-t border-border px-3 py-2 text-xs">
              <button className="text-accent hover:underline" onClick={() => { setOpen(false); useApp.getState().openSettings("profiles", { create: true }); setSettingsHost(card.hostId); }}>{t("runtimes.card.newProfile")}</button>
            </div>
          )}
        </AnchoredPanel>
      )}
    </>
  );
}

function FactRow({ label, value }: { label: string; value: string }) {
  return <><dt className="text-muted">{label}</dt><dd className="min-w-0 break-words text-foreground select-text">{value}</dd></>;
}

/** 「在用」: the current version, then older versions with their active agents; a chip opens its agent list. */
function VersionChips({ card }: { card: RuntimeCardData }) {
  const { t } = useI18n();
  if (!card.versions.length) return <span className="text-subtle">{t("runtimes.card.noVersions")}</span>;
  return <>{card.versions.map((v) => <VersionChip key={v.key} card={card} v={v} />)}</>;
}

function VersionChip({ card, v }: { card: RuntimeCardData; v: VersionUse }) {
  const { t } = useI18n();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const tone = v.missing ? "border-attention/50 text-attention" : v.current ? "border-accent/50 bg-accent/10 text-accent" : "border-border text-foreground";
  return (
    <>
      <button ref={anchor} type="button" onClick={() => setOpen(!open)} title={v.full} data-runtime-version={v.short} data-version-current={v.current ? "" : undefined}
        className={`inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 font-mono text-caption hover:bg-hover ${tone}`}>
        <span>{v.short}</span>
        {v.current && <span className="font-sans">{t("runtimes.card.current")}</span>}
        <span className="font-sans tabular-nums text-muted">· {v.active}</span>
      </button>
      {open && (
        <AnchoredPanel anchor={anchor} side="below" label={v.full} onClose={() => setOpen(false)} className="w-80 max-w-[calc(100vw-2rem)]" data-runtime-version-agents={v.short}>
          <div className="space-y-1.5 p-3 text-xs">
            <p className="font-mono text-foreground">{v.full}{v.missing && <span className="ml-2 font-sans text-attention">{t("runtimes.missing")}</span>}</p>
            <p className="text-muted">{t("runtimes.card.agentsOn", { n: v.active })}{v.archived > 0 && ` · ${t("runtimes.card.archivedOn", { n: v.archived })}`}</p>
            {v.agents.length > 0 && <p className="leading-relaxed">{v.agents.slice(0, 60).map((a, i) => <span key={a.id}>{i > 0 && "、"}<AgentLink id={a.id} name={a.name} hostId={card.hostId} quietUnknown /></span>)}{v.active > 60 && ` · ${t("runtimes.moreAgents", { n: v.active - 60 })}`}</p>}
          </div>
        </AnchoredPanel>
      )}
    </>
  );
}

/** 升级这些{{agent}}（n）: the batch upgrade where the runtime has one (Codex runtime packages, Claude repin). */
function UpgradeButton({ card }: { card: RuntimeCardData }) {
  const { t } = useI18n();
  const claude = useOutdatedClaudeRuntimeAgents();
  if (card.upgradable === null) return null;
  if (card.acpRepin) return <AcpUpgradeButton card={card} />;
  const n = card.upgradable;
  const start = () => {
    upgradeStarted.add(card.hostId);
    void startRuntimePackageUpgrade(card.hostId, { native: card.id === "native", claude: card.id === "claude" ? claude : [] });
  };
  return (
    <SettingsGroup agents="now" source="host">
      <Button disabled={!n || card.upgrading} title={t("runtimes.card.upgradeInfo")} onClick={start}>
        <span className="inline-block w-[9.5rem] truncate text-center" data-runtime-upgrade={card.id}>{card.upgrading ? t("runtimes.card.upgrading") : t("runtimes.card.upgrade", { n })}</span>
      </Button>
    </SettingsGroup>
  );
}

const CHANGE_WORDS: Record<string, MessageKey> = {
  dsh_workspace_commands_refused: "runtimes.acpRepin.change.dshRefused",
  dsh_workspace_commands_use_native_policy: "runtimes.acpRepin.change.dshNative",
  kimi_full_access_requests_approval: "runtimes.acpRepin.change.kimiAsks",
  kimi_full_access_uses_yolo: "runtimes.acpRepin.change.kimiYolo",
  antigravity_full_access_auto_approves: "runtimes.acpRepin.change.agyAuto",
  antigravity_full_access_refuses_tools: "runtimes.acpRepin.change.agyRefuses",
};
const FAIL_WORDS: Record<string, MessageKey> = {
  acp_repin_failed_rolled_back: "runtimes.acpRepin.fail.rolledBack",
  acp_repin_rollback_failed: "runtimes.acpRepin.fail.rollbackFailed",
};
/** Known codes in words with the raw code after them; unknown codes raw. */
const coded = (t: (k: MessageKey) => string, words: Record<string, MessageKey>, code: string) => (words[code] ? `${t(words[code]!)}（${code}）` : code);

/** 升级这些{{agent}} on an ACP card (r329): read each older agent, confirm only when approvals change, then a toast with 撤销 (back to each agent's previous component). */
function AcpUpgradeButton({ card }: { card: RuntimeCardData }) {
  const { t } = useI18n();
  const anchor = useRef<HTMLSpanElement>(null);
  const [reading, setReading] = useState(false);
  const [confirm, setConfirm] = useState<{ targets: AcpRepinTarget[]; changes: string[] } | null>(null);
  const n = card.upgradable ?? 0;
  const run = async (targets: AcpRepinTarget[], changes: string[]) => {
    setConfirm(null);
    const r = await runAcpRepin(card.hostId, card.id, targets);
    const waiting = r.moved.filter((m) => m.outcome === "deferred").length;
    const text = t("runtimes.acpRepin.done", { name: card.name, n: r.moved.length })
      + (waiting ? t("runtimes.acpRepin.waiting", { n: waiting }) : "")
      + (r.failed.length ? t("runtimes.acpRepin.failed", { n: r.failed.length, codes: [...new Set(r.failed.map((f) => coded(t, FAIL_WORDS, f.code)))].join("、") }) : "")
      + (changes.length ? t("runtimes.acpRepin.changes", { changes: changes.map((c) => coded(t, CHANGE_WORDS, c)).join("、") }) : "");
    if (!r.moved.length) return cardToast(text, "error");
    // Agents cutex restarts when idle: one more toast when they have all settled (restarted, or failed / rolled back).
    trackAcpRepin(card.hostId, r.moved, (done) => {
      const fails = done.failed.map((f) => coded(t, FAIL_WORDS, f.code) + (f.rollbackCode ? ` · ${f.rollbackCode}` : "") + (f.causeCode ? ` · ${f.causeCode}` : ""));
      const codes = fails.join("、");
      cardToast(!done.done.length ? t("runtimes.acpRepin.settledFailed", { name: card.name, n: fails.length, codes }) : t("runtimes.acpRepin.settled", { name: card.name, n: done.done.length }) + (fails.length ? t("runtimes.acpRepin.failed", { n: fails.length, codes }) : ""), fails.length ? "error" : "info");
    }, SHELF_TOAST_MS);
    offerUndo(text, async () => {
      const back = await runAcpRepin(card.hostId, card.id, r.moved.map((m) => ({ sessionId: m.sessionId, release: m.from })));
      if (back.failed.length) throw new Error(back.failed.map((f) => coded(t, FAIL_WORDS, f.code)).join("、"));
    });
  };
  const start = async () => {
    setReading(true);
    const p = await previewAcpRepin(card.hostId, card.olderAgentIds).finally(() => setReading(false));
    if (!p.targets.length) return cardToast(t("runtimes.acpRepin.nothing", { name: card.name }) + (p.unreadable.length ? t("runtimes.acpRepin.failed", { n: p.unreadable.length, codes: [...new Set(p.unreadable.map((f) => f.code))].join("、") }) : ""));
    if (p.approvalChanges.length) setConfirm({ targets: p.targets, changes: p.approvalChanges });
    else void run(p.targets, []);
  };
  const busy = reading || card.upgrading;
  return (
    <SettingsGroup agents="now" source="host">
      <span ref={anchor} className="inline-flex">
        <Button disabled={!n || busy} title={t("runtimes.card.upgradeInfo")} onClick={() => void start()}>
          <span className="inline-block w-[9.5rem] truncate text-center" data-runtime-upgrade={card.id}>{reading ? t("runtimes.acpRepin.reading") : card.upgrading ? t("runtimes.card.upgrading") : t("runtimes.card.upgrade", { n })}</span>
        </Button>
      </span>
      {confirm && (
        <AnchoredPanel anchor={anchor} side="below" label={t("runtimes.acpRepin.confirmTitle")} onClose={() => setConfirm(null)} className="w-[24rem] max-w-[calc(100vw-2rem)]" data-acp-repin-confirm={card.id}>
          <div className="space-y-2 p-3 text-xs">
            <p className="font-medium text-foreground">{t("runtimes.acpRepin.confirmTitle")}</p>
            <ul className="list-disc space-y-1 pl-4 text-muted">{confirm.changes.map((c) => <li key={c}>{coded(t, CHANGE_WORDS, c)}</li>)}</ul>
            <div className="flex justify-end gap-2 pt-1">
              <Button onClick={() => setConfirm(null)}>{t("runtimes.acpRepin.cancel")}</Button>
              <Button primary onClick={() => void run(confirm.targets, confirm.changes)}>{t("runtimes.acpRepin.confirmOk", { n: confirm.targets.length })}</Button>
            </div>
          </div>
        </AnchoredPanel>
      )}
    </SettingsGroup>
  );
}

function CleanupSummary({ card }: { card: RuntimeCardData }) {
  const { t } = useI18n();
  const c = card.cleanup!;
  if (!c.candidates.length && !c.kept.length) return <span className="text-subtle">{t(card.cleanupLoading ? "runtimes.card.cleanupReading" : "runtimes.card.nothingToReclaim")}</span>;
  return (
    <span className="text-foreground" data-runtime-reclaim={card.id}>
      {c.candidates.length ? t("runtimes.card.reclaim", { size: reclaimText(c), n: c.candidates.length }) : t("runtimes.card.nothingToReclaim")}
      {c.kept.length > 0 && <span className="text-subtle"> · {t("runtimes.card.keptN", { n: c.kept.length })}</span>}
    </span>
  );
}

/** 清理… → the plan in a panel: what goes (one permanent delete, the panel is its confirmation) and what stays, with why. */
function CleanupButton({ card }: { card: RuntimeCardData }) {
  const { t } = useI18n();
  const anchor = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const store = useRuntimePruneStore((s) => s.byHost[card.hostId]);
  const c = card.cleanup!;
  const plan = store?.plan ?? null;
  const pending = !!store?.pending;
  const remove = () => {
    if (!plan) return;
    setOpen(false);
    pruneStarted.add(card.hostId);
    void pruneRuntimeVersions(card.hostId, plan, c.candidates.map((v) => v.id), captureHostAction(card.hostId));
  };
  return (
    <SettingsGroup agents="none" source="host">
      <span ref={anchor} className="inline-flex">
        <Button disabled={(!c.candidates.length && !c.kept.length) || pending} onClick={() => setOpen(!open)}>
          <span className="inline-block min-w-[4.5rem] text-center" data-runtime-cleanup-open={card.id}>{pending ? t("runtimes.prune.pending") : t("runtimes.card.cleanupOpen")}</span>
        </Button>
      </span>
      {open && (
        <AnchoredPanel anchor={anchor} side="below" label={t("runtimes.card.cleanup")} onClose={() => setOpen(false)} className="w-[26rem] max-w-[calc(100vw-2rem)]" data-runtime-cleanup-panel={card.id}>
          <div className="space-y-3 p-3 text-xs">
            {c.candidates.length > 0 && (
              <div>
                <p className="mb-1 text-muted">{t("runtimes.card.canGo", { n: c.candidates.length })}</p>
                <ul className="max-h-40 space-y-0.5 overflow-auto">{c.candidates.map((v) => <li key={v.id} className="flex gap-2"><span className="min-w-0 flex-1 truncate font-mono">{pruneVersionLabel(v)}</span><span className="text-muted tabular-nums">{pruneVersionSize(v, t)}</span></li>)}</ul>
                <button className="mt-2 rounded border border-danger/40 px-2 py-1 text-danger hover:bg-danger/10 disabled:opacity-50" disabled={pending || !plan} onClick={remove} data-runtime-prune-delete="">{t("runtimes.card.deleteN", { n: c.candidates.length, size: reclaimText(c) })}</button>
              </div>
            )}
            {c.kept.length > 0 && (
              <div>
                <p className="mb-1 text-muted">{t("runtimes.card.keptTitle", { n: c.kept.length })}</p>
                <ul className="max-h-40 space-y-0.5 overflow-auto">{c.kept.map((v) => <li key={v.id} className="flex gap-2"><span className="min-w-0 flex-1 truncate font-mono">{pruneVersionLabel(v)}</span><span className="text-subtle">{v.blockedReasons.length ? shownPruneReasons(v.blockedReasons).map((r) => runtimePruneReasonWords(t, r)).join(" · ") : t("runtimes.prune.unknown")}</span></li>)}</ul>
              </div>
            )}
          </div>
        </AnchoredPanel>
      )}
    </SettingsGroup>
  );
}

// ---------------------------------------------------------------- toasts for page-wide outcomes

const upgradeStarted = new Set<string>();
const pruneStarted = new Set<string>();

/** A finished batch upgrade this page started: a toast with 撤销 (cutex reverts the run's agents). */
function useUpgradeToasts(hostId: string) {
  const { t } = useI18n();
  const packages = useHostRuntimePackages();
  const last = packages?.view?.lastRun ?? null;
  const seen = useRef(last?.runId ?? null);
  useEffect(() => {
    if (!last || last.runId === seen.current || last.state === "running") return;
    seen.current = last.runId;
    if (!upgradeStarted.delete(hostId) || last.kind !== "upgrade") return;
    const text = t("runtimes.card.toast.upgraded", { n: last.counts.moved }) + (last.counts.skipped ? t("runtimes.card.toast.skipped", { n: last.counts.skipped }) : "") + (last.counts.failed ? t("runtimes.card.toast.failed", { n: last.counts.failed }) : "");
    if (last.counts.moved > 0) offerUndo(text, () => revertRuntimePackageRun(last.runId, hostId));
    else cardToast(text, last.counts.failed ? "error" : "info");
  }, [last, hostId, t]);
}

/** A finished cleanup this page started: one summary toast (deleted / kept / failed). */
function usePruneToasts(hostId: string) {
  const { t } = useI18n();
  const outcome = useRuntimePruneStore((s) => s.byHost[hostId]?.outcome ?? null);
  const error = useRuntimePruneStore((s) => s.byHost[hostId]?.error ?? null);
  const seen = useRef(outcome);
  useEffect(() => {
    if (!pruneStarted.has(hostId)) return;
    if (error) { pruneStarted.delete(hostId); cardToast(`${t("runtimes.prune.error")}（${error}）`, "error"); return; }
    if (!outcome || outcome === seen.current) return;
    seen.current = outcome;
    pruneStarted.delete(hostId);
    const s = pruneOutcomeSummary(outcome.result.results);
    cardToast([t("runtimes.prune.summary", { n: s.deleted, size: runtimeBytes(s.freedBytes) }), s.kept > 0 && t("runtimes.prune.summaryKept", { n: s.kept }), s.failed > 0 && t("runtimes.prune.summaryFailed", { n: s.failed })].filter(Boolean).join(t("runtimes.prune.summarySep")), s.failed ? "error" : "info");
  }, [outcome, error, hostId, t]);
}

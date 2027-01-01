// Settings → 运行时 (owner 2026-12-10: 「重新设计这个控件」, option A chosen). One identical card per runtime from
// useRuntimeCard: name, the version new agents get, a status chip and one primary action; a 「在用」 line of version chips
// (active agents only) with the batch upgrade; one 「旧版本与清理」 row; technical facts, agent lists, the cleanup plan and
// component details in panels, outcomes as toasts. Nothing in a card mounts or unmounts while an action runs: labels swap
// in place inside fixed-size rows (no layout shift on 检查更新 / 更新 / 刷新 / 升级).
import { coreCommand } from "../../../../shared/brand";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ReportingStatus } from "./ReportingStatus";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n, type MessageKey } from "../../i18n";
import { AgentNameRun } from "../../components/AgentNameRun";
import { AnchoredPanel } from "../../components/AnchoredPanel";
import { ComponentCard } from "../../components/ComponentCard";
import { ComponentIndexPanel } from "../../components/ComponentIndexPanel";
import { Tag } from "../../components/Tag";
import { Button, Section, SettingsGroup } from "../../components/settings/Form";
import { checkComponentIndex, loadComponents, requestComponent } from "../../lib/componentStore";
import { captureHostAction } from "../../lib/hostSwitch";
import { offerUndo, withdrawUndo } from "../../lib/undoToast";
import { SHELF_TOAST_MS } from "../../lib/shelves";
import { acpRepinPageOpen, previewAcpRepin, runAcpRepin, trackAcpRepin, type AcpRepinFailure, type AcpRepinTarget } from "../../lib/acpRepinStore";
import { pruneOutcomeSummary, pruneVersionLabel, pruneVersionSize, runtimeBytes, runtimePruneReasonWords, shownPruneReasons } from "../../lib/runtimePruneView";
import { pruneRuntimeVersions, refreshRuntimePrune, RUNTIME_PRUNE_BATCH, runtimePruneRefusal, runtimePruneUndoEnabled, useRuntimePruneRead, undoOnly, useRuntimePruneStore, watchRuntimePrune } from "../../lib/runtimePruneStore";
import { hostSetup, loadRuntimeSetup, runtimeSetupAction } from "../../lib/runtimeSetupStore";
import { refreshRuntimePackages, revertRuntimePackageRun, startRuntimePackageUpgrade, useRuntimePackages } from "../../lib/runtimePackageStore";
import { useHostRuntimePackages, useOutdatedClaudeRuntimeAgents } from "../../lib/runtimePackagesView";
import { refreshRuntimes } from "../../lib/runtimesStore";
import { setSettingsHost } from "../../lib/settingsHost";
import { useTargetHostId } from "../../lib/targetHost";
import { messageWithCode } from "../../lib/unknownCode";
import { services } from "../app";
import { GeminiSetup, GeminiStage } from "../../components/GeminiSetup";
import { setupChoices } from "../../../../shared/runtimeSetup";
import { SetupDependencies } from "../../components/SetupDependencies";
import { platformName } from "../../lib/runtimePlatform";
import { useApp } from "../../store";
import { cardToast, reclaimText, useOutcomeToasts, useRuntimeCard, useShownRuntimes, type RuntimeCardData } from "./useRuntimeCard";
import { acpRepinDoneText, cleanupEmptyKeys, discardUndoBatch, keptRefs, keptWho, roundOfBuild, upgradeFirstKey, upgradeHeld, upgradeOutcomeToast, type RuntimeId, type VersionUse } from "./runtimeCardModel";
import type { RuntimePruneVersion } from "../../../../shared/runtimes";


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
  useRuntimePruneRead(hostId);
  // One 刷新 for the page (it was one per card): runtimes, cleanup plan, components and upgrades, read again in place.
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    setRefreshing(true);
    void Promise.allSettled([hostSetup(hostId).setup && loadRuntimeSetup(hostId, setupChoices()), refreshRuntimes(hostId), refreshRuntimePrune(hostId), loadComponents(hostId), refreshRuntimePackages(hostId)]).then(() => setRefreshing(false));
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
  const offer = card.index?.offer;
  useOutcomeToasts(card);
  return (
    <Section title={<CardTitle card={card} />} actions={(!card.gemini || (card.current && ["update", "useSafe", "check"].includes(card.action.kind))) && <PrimaryButton card={card} />}>
      <div className="min-w-0 py-1 text-xs" data-runtime-card={id}>
        <Row label={t("runtimes.card.newAgents")} agents="newAgents">
          <span className="min-w-0 truncate font-mono text-foreground" title={card.current ?? undefined}>{card.current ?? t("runtimes.noCurrent")}</span>
          {offer?.kind === "channelVersion" && (
            <span className="basis-full text-subtle" data-runtime-channel-version={offer.older ? "older" : ""}>
              {offer.older ? t("modules.component.index.sourceNewer", { current: roundOfBuild(card.current), version: offer.version })
                : t(offer.sourceBuild ? "modules.component.index.sourceBuildVersion" : "modules.component.index.channelVersion", { version: offer.version })}
              {card.index?.channel && <> {t("modules.component.index.channelInfo", { channel: card.index.channel, date: card.index.publishedAt ? new Date(card.index.publishedAt).toLocaleDateString() : "—" })}</>}
            </span>
          )}
          {/* Gemini's setup belongs to this row (it is what new agents get); its stage is the title's chip, and the version
              is the row's value (owner 2026-12-26: no second 「当前选用」, no marker on a line of its own). */}
          {card.gemini && <SettingsGroup agents="newAgents" source="host">{({ attributes }) => <span {...attributes} className="min-w-0 basis-full"><GeminiSetup key={card.hostId} hostId={card.hostId} inCard /></span>}</SettingsGroup>}
        </Row>
        {card.setup && <RuntimeSetupDetails card={card} />}
        <Row label={t("runtimes.card.telemetry")} agents="newAgents">
          <ReportingStatus status={card.telemetry} />
        </Row>
        <Row label={t("runtimes.card.inUse")} agents="now" end={<UpgradeButton card={card} />}>
          <VersionChips card={card} />
        </Row>
        {card.cleanup && <Row label={t("runtimes.card.cleanup")} end={<CleanupButton card={card} />}><CleanupSummary card={card} /></Row>}
      </div>
    </Section>
  );
}

function RuntimeSetupDetails({ card }: { card: RuntimeCardData }) {
  const { t } = useI18n();
  const name = card.componentName;
  if (!name || !card.setup) return null;
  const { entry, reason } = card.setup;
  const { setup, refusal } = entry;
  const op = setup?.operation?.name === name ? setup.operation : null;
  const failure = refusal?.name === name ? refusal.error
    : op?.state === "failed" ? { code: op.errorCode ?? "component_failed", message: op.error } : null;
  const needsUser = op?.result?.outcome === "needsUser";
  const dependencies = (entry.detected[name]?.dependencies ?? setup?.components.find((item) => item.name === name)?.dependencies ?? [])
    .filter((dependency) => dependency.status !== "ready");
  const reasonWords = reason && (reason.message ?? (
    reason.code === "component_index_not_checked" || reason.code === "notChecked" ? t("runtimes.card.setup.indexNotChecked")
      : reason.code === "component_requires_cutex_update" ? t("start.setup.update.what", { name: card.name })
      : reason.code === "runtime_platform_unsupported" ? t("start.setup.unsupported.whatNoPlatform")
      : reason.code === "unmanaged_install" ? t("start.setup.unmanaged")
      : t("runtimes.card.setup.noOffer")
  ));
  if (!reason && !failure && !needsUser) return null;
  return (
    <div className="space-y-1.5 border-t border-border/60 px-1 py-2" data-runtime-setup-detail>
      {reason && <p className="break-words text-muted" data-runtime-setup-reason={reason.code}>{messageWithCode(t, reasonWords, reason.code)}</p>}
      {failure && <p role="alert" className="break-words text-danger">{t("start.setup.failed", { error: messageWithCode(t, failure.message, failure.code) })}</p>}
      {needsUser && dependencies.length > 0 && (
        <SetupDependencies hostId={card.hostId} component={name} dependencies={dependencies} platform={platformName(setup?.platform ?? null)} choices={[]} />
      )}
      {needsUser && !!op.preparationSteps.length && (
        <ul className="list-disc space-y-0.5 break-words pl-5 text-muted">{op.preparationSteps.map((step, i) => <li key={i}>{step}</li>)}</ul>
      )}
      {needsUser && !dependencies.length && !op.preparationSteps.length && <p className="text-muted">{t("modules.component.needsUserNoSteps", { component: card.name })}</p>}
    </div>
  );
}

/**
 * A fixed-height row: label, value, an action at the end (its width reserved by the button itself). `agents`: when the
 * row's actions reach agents; its marker sits right after the label, the same place in every card (owner 2026-12-26: the
 * markers after the buttons landed on a line of their own and on the 「当前」 chip).
 */
function Row({ label, children, end, agents = "none" }: { label: string; children: ReactNode; end?: ReactNode; agents?: "newAgents" | "now" | "none" }) {
  return (
    <SettingsGroup agents={agents} source="host">
      {({ attributes, marker }) => (
        <div {...attributes} className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/60 py-1.5 first:border-t-0">
          <span className="inline-flex w-28 shrink-0 items-center text-muted" data-runtime-row-label="">{label}{marker}</span>
          <span className="flex min-w-[12rem] flex-1 flex-wrap items-center gap-1.5">{children}</span>
          {end && <span className="ml-auto shrink-0">{end}</span>}
        </div>
      )}
    </SettingsGroup>
  );
}

function CardTitle({ card }: { card: RuntimeCardData }) {
  const { t } = useI18n();
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span>{card.name}</span>
      {card.gemini ? <GeminiStage hostId={card.hostId} /> : <StatusChip card={card} />}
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
    : a.kind === "setupInstall" ? t("modules.component.installVersion", { version: a.version })
    : a.kind === "setupRefresh" ? t("runtimes.card.setup.refresh")
    : a.kind === "setupRead" ? t("modules.retry")
    : a.kind === "busy" ? t(card.status.key === "installing" ? "runtimes.card.updating" : "runtimes.card.reading")
    : a.kind === "view" ? t("runtimes.card.view")
    : a.kind === "backend" ? t(card.setup ? "modules.component.openBackend" : "runtimes.card.check")
    : null;
  if (label === null) return null;
  const run = () => {
    if (a.kind === "check" && name) { checkToast.arm(); void checkComponentIndex(card.hostId, name); }
    else if ((a.kind === "update" || a.kind === "useSafe") && name) void requestComponent(card.hostId, name, "install", { version: a.version });
    else if (a.kind === "install" && name) void requestComponent(card.hostId, name, "install");
    else if (a.kind === "setupInstall" && name) void runtimeSetupAction(card.hostId, "install", { name, version: a.version }, []);
    else if (a.kind === "setupRefresh") void runtimeSetupAction(card.hostId, "refresh", {}, []);
    else if (a.kind === "setupRead") void loadRuntimeSetup(card.hostId, [], false);
    else if (a.kind === "view") setOpen(true);
    else if (a.kind === "backend") { services.ui.openSettings("backend"); setSettingsHost(card.hostId); }
  };
  // Declared for new agents; its marker is the 「新{{agent}}使用」 row's (the version this button changes), not one more
  // after the button in the title row.
  return (
    <SettingsGroup agents="newAgents" source="host">{({ attributes }) => <span {...attributes} className="contents">
      <span ref={anchor} className="inline-flex">
        <Button primary={a.kind === "update" || a.kind === "install" || a.kind === "setupInstall" || a.kind === "useSafe"} disabled={a.kind === "busy" || (a.kind === "check" && a.running)} title={a.kind === "backend" && !card.setup ? t("runtimes.card.codexUpdateHint") : undefined} onClick={run}>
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
    </span>}</SettingsGroup>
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
    const channel = card.component?.index?.channel;
    if (!offer && channel && card.id !== "claude") return cardToast(t("runtimes.card.toast.notInChannel", { name: card.name, channel }));
    if (offer?.kind === "channelVersion" && offer.older) return cardToast(t("runtimes.card.toast.channelOlder", { name: card.name, version: offer.version }));
    if (offer?.kind === "channelVersion") return cardToast(t("runtimes.card.toast.channelVersion", { name: card.name, version: offer.version }));
    cardToast(offer?.kind === "adapterUpdate" ? t("runtimes.card.toast.updateFound", { name: card.name, version: offer.version }) : t("runtimes.card.toast.upToDate", { name: card.name, version: card.current ?? "—" }));
  }, [op, refusal, card.index, card.component, card.id, card.name, card.current, t]);
  return { arm: () => { armed.current = true; } };
}

/** (i) → the technical facts (dependencies, CLI / SDK, path, index source and times) and the way to a Profile. */
function FactsButton({ card }: { card: RuntimeCardData }) {
  const { t } = useI18n();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const offer = card.index?.offer;
  const name = card.componentName;
  if (!card.facts.length) return null;
  return (
    <>
      <button ref={anchor} type="button" aria-label={t("runtimes.card.details")} aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex size-5 items-center justify-center rounded text-subtle hover:bg-hover hover:text-foreground"><Icon name="info" size="sm" /></button>
      {open && (
        <AnchoredPanel anchor={anchor} side="below" label={t("runtimes.card.details")} onClose={() => setOpen(false)} className="w-[24rem] max-w-[calc(100vw-2rem)]" data-runtime-facts={card.id}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 p-3 text-xs font-normal">
            {card.facts.map((f) => <FactRow key={f.label} label={f.label} value={f.value} />)}
          </dl>
          {name && offer?.kind === "channelVersion" && card.state?.kind === "body" && (
            <div className="flex justify-end border-t border-border px-3 py-2">
              <SettingsGroup agents="newAgents" source="host">
                <Button disabled={card.entry?.pending?.name === name} title={offer.older ? t("modules.component.index.downgradeHint", { command: coreCommand(), version: offer.version, name }) : undefined} onClick={() => {
                  setOpen(false);
                  void requestComponent(card.hostId, name, "install", { version: offer.version });
                }}><span data-runtime-downgrade={offer.older ? "" : undefined}>{t(offer.older ? "modules.component.index.downgradeTo" : "modules.component.index.useChannelVersion", { version: offer.version })}</span></Button>
              </SettingsGroup>
            </div>
          )}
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
        className={`inline-flex h-6 min-w-0 max-w-full items-center gap-1.5 whitespace-nowrap rounded-full border px-2 font-mono text-caption hover:bg-hover ${tone}`}>
        {/* A long label (a source build without a round of its own) gives way, not the words after it (owner 2026-12-26). */}
        <span className="min-w-0 truncate">{v.short}</span>
        {v.current && <span className="shrink-0 font-sans">{t("runtimes.card.current")}</span>}
        <span className="shrink-0 font-sans tabular-nums text-muted">· {v.active}</span>
      </button>
      {open && (
        <AnchoredPanel anchor={anchor} side="below" label={v.full} onClose={() => setOpen(false)} className="w-80 max-w-[calc(100vw-2rem)]" data-runtime-version-agents={v.short}>
          <div className="space-y-1.5 p-3 text-xs">
            <p className="font-mono text-foreground">{v.full}{v.missing && <span className="ml-2 font-sans text-attention">{t("runtimes.missing")}</span>}</p>
            <p className="text-muted">{t("runtimes.card.agentsOn", { n: v.active })}{v.archived > 0 && ` · ${t("runtimes.card.archivedOn", { n: v.archived })}`}</p>
            {v.agents.length > 0 && <p className="leading-relaxed"><AgentNameRun agents={v.agents.slice(0, 60)} hostId={card.hostId} separator="、" />{v.active > 60 && ` · ${t("runtimes.moreAgents", { n: v.active - 60 })}`}</p>}
          </div>
        </AnchoredPanel>
      )}
    </>
  );
}

/** 升级这些{{agent}}（n）: the batch upgrade where the runtime has one (Codex runtime packages, Claude repin). */
function UpgradeButton({ card, marker = false }: { card: RuntimeCardData; /** In the cleanup panel: its own marker (in its row, the row's label carries it). */ marker?: boolean }) {
  const { t } = useI18n();
  const claude = useOutdatedClaudeRuntimeAgents();
  if (card.upgradable === null) return null;
  // Nothing to move: no 升级这些{{agent}}（0） (owner 2026-12-26). Agents left on older versions the batch cannot move
  // are said behind an (i) instead.
  if (!card.upgradable && !card.upgrading) return <UpgradeHeld card={card} />;
  if (card.acpRepin) return <AcpUpgradeButton card={card} marker={marker} />;
  const n = card.upgradable;
  const start = () => void startRuntimePackageUpgrade(card.hostId, { native: card.id === "native", claude: card.id === "claude" ? claude : [] }, { announce: true });
  // What this batch really does differs per runtime (audit3 P2-10): both skip busy agents; only the native run can be undone.
  const info = card.id === "claude" ? t("runtimes.card.upgradeInfoClaude") : t("runtimes.card.upgradeInfoNative");
  return (
    <NowGroup marker={marker}>
      <Button disabled={card.upgrading} title={info} onClick={start}>
        <span className="inline-block w-[9.5rem] truncate text-center" data-runtime-upgrade={card.id}>{card.upgrading ? t("runtimes.card.upgrading") : t("runtimes.card.upgrade", { n })}</span>
      </Button>
    </NowGroup>
  );
}

/** The batch upgrade's declaration (it reaches running agents now). */
function NowGroup({ marker, children }: { marker: boolean; children: ReactNode }) {
  return <SettingsGroup agents="now" source="host">{marker ? children : ({ attributes }) => <span {...attributes} className="contents">{children}</span>}</SettingsGroup>;
}

/** Agents on older versions the batch upgrade cannot move (none: nothing at all). */
function UpgradeHeld({ card }: { card: RuntimeCardData }) {
  const { t } = useI18n();
  const n = upgradeHeld(card.upgradable, card.versions, card.archivedToo);
  if (!n) return null;
  const words = t("runtimes.card.upgradeNoneMovable", { n });
  return <span role="img" tabIndex={0} aria-label={words} data-tip={words} data-runtime-upgrade-held={card.id} className="inline-flex size-6 items-center justify-center rounded text-subtle hover:bg-hover hover:text-foreground"><Icon name="info" size="sm" /></span>;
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
function AcpUpgradeButton({ card, marker }: { card: RuntimeCardData; marker: boolean }) {
  const { t } = useI18n();
  const anchor = useRef<HTMLSpanElement>(null);
  const [reading, setReading] = useState(false);
  // The preview's unreadable agents stay with the run through the confirmation into its result (audit3 P2-11).
  const [confirm, setConfirm] = useState<{ targets: AcpRepinTarget[]; changes: string[]; unreadable: AcpRepinFailure[] } | null>(null);
  const n = card.upgradable ?? 0;
  const run = async (targets: AcpRepinTarget[], changes: string[], unreadable: AcpRepinFailure[]) => {
    setConfirm(null);
    const r = await runAcpRepin(card.hostId, card.id, targets);
    const text = acpRepinDoneText(t, card.name, r, unreadable, changes, { fail: (c) => coded(t, FAIL_WORDS, c), change: (c) => coded(t, CHANGE_WORDS, c) });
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
    }, runtimeUndoKey(card.hostId));
  };
  const start = async () => {
    setReading(true);
    const p = await previewAcpRepin(card.hostId, card.olderAgentIds).finally(() => setReading(false));
    if (!p.targets.length) return cardToast(t("runtimes.acpRepin.nothing", { name: card.name }) + (p.unreadable.length ? t("runtimes.acpRepin.unchecked", { n: p.unreadable.length, codes: [...new Set(p.unreadable.map((f) => f.code))].map((c) => coded(t, FAIL_WORDS, c)).join("、") }) : ""), p.unreadable.length ? "error" : "info");
    if (p.approvalChanges.length) setConfirm({ targets: p.targets, changes: p.approvalChanges, unreadable: p.unreadable });
    else void run(p.targets, [], p.unreadable);
  };
  const busy = reading || card.upgrading;
  return (
    <NowGroup marker={marker}>
      <span ref={anchor} className="inline-flex">
        <Button disabled={busy} title={t("runtimes.card.upgradeInfo")} onClick={() => void start()}>
          <span className="inline-block w-[9.5rem] truncate text-center" data-runtime-upgrade={card.id}>{reading ? t("runtimes.acpRepin.reading") : card.upgrading ? t("runtimes.card.upgrading") : t("runtimes.card.upgrade", { n })}</span>
        </Button>
      </span>
      {confirm && (
        <AnchoredPanel anchor={anchor} side="below" label={t("runtimes.acpRepin.confirmTitle")} onClose={() => setConfirm(null)} className="w-[24rem] max-w-[calc(100vw-2rem)]" data-acp-repin-confirm={card.id}>
          <div className="space-y-2 p-3 text-xs">
            <p className="font-medium text-foreground">{t("runtimes.acpRepin.confirmTitle")}</p>
            <ul className="list-disc space-y-1 pl-4 text-muted">{confirm.changes.map((c) => <li key={c}>{coded(t, CHANGE_WORDS, c)}</li>)}</ul>
            {confirm.unreadable.length > 0 && <p className="text-attention" data-acp-repin-unchecked="">{t("runtimes.acpRepin.uncheckedConfirm", { n: confirm.unreadable.length, codes: [...new Set(confirm.unreadable.map((f) => f.code))].map((c) => coded(t, FAIL_WORDS, c)).join("、") })}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <Button onClick={() => setConfirm(null)}>{t("runtimes.acpRepin.cancel")}</Button>
              <Button primary onClick={() => void run(confirm.targets, confirm.changes, confirm.unreadable)}>{t("runtimes.acpRepin.confirmOk", { n: confirm.targets.length })}</Button>
            </div>
          </div>
        </AnchoredPanel>
      )}
    </NowGroup>
  );
}

function CleanupSummary({ card }: { card: RuntimeCardData }) {
  const { t } = useI18n();
  const c = card.cleanup!;
  if (!c.candidates.length && !c.kept.length) {
    const words = <span className="text-subtle" data-runtime-cleanup-read={card.cleanupRead}>{t(cleanupEmptyKeys(card.cleanupRead).summary)}</span>;
    if (card.cleanupRead !== "failed" && card.cleanupRead !== "unread") return words;
    return <span className="inline-flex items-center gap-2">{words}<button type="button" className="text-accent hover:underline" onClick={() => void refreshRuntimePrune(card.hostId)} data-runtime-cleanup-retry={card.id}>{t("runtimes.prune.retry")}</button></span>;
  }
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
  // Decision 2026-12-26: versions only undo records keep can go once the owner gives the undo up (not reversible: a
  // second confirmation with the consequence spelled out).
  const undoOnlyVersions = runtimePruneUndoEnabled(card.hostId) ? c.kept.filter(undoOnly) : [];
  const [discarding, setDiscarding] = useState(false);
  // Step 2 replaces the step-1 button: focus moves into it (its Cancel), not back to the page (review C P3-1).
  const confirmRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (discarding) confirmRef.current?.querySelector<HTMLButtonElement>("button")?.focus(); }, [discarding]);
  // One request names at most 100 versions: the confirmation counts and lists exactly the batch it sends (audit3 P2-09).
  const { batch: discardBatch, rest: discardRest } = discardUndoBatch(undoOnlyVersions, RUNTIME_PRUNE_BATCH);
  // The panel closes (and the 撤销 toast goes) only for a request the store accepts; otherwise it stays and says why.
  const send = (ids: string[], options: { discardUndo?: boolean }) => {
    const current = captureHostAction(card.hostId);
    const refusal = plan ? runtimePruneRefusal(card.hostId, plan, ids, current, options) : "stale";
    if (refusal || !plan) { cardToast(refusal === "tooMany" ? t("runtimes.card.pruneTooMany", { n: RUNTIME_PRUNE_BATCH }) : t("runtimes.card.pruneRefused"), "error"); return false; }
    setOpen(false);
    setDiscarding(false);
    pruneStarted.add(card.hostId);
    void pruneRuntimeVersions(card.hostId, plan, ids, current, options);
    return true;
  };
  const remove = () => void send(c.candidates.map((v) => v.id), {});
  const discardUndo = () => {
    // Withdrawn after the request is underway: giving the undo records up makes that toast's 撤销 fail.
    if (send(discardBatch.map((v) => v.id), { discardUndo: true })) withdrawUndo(runtimeUndoKey(card.hostId));
  };
  const undoAgents = [...new Map(discardBatch.flatMap((v) => keptRefs(v)?.undo ?? []).map((a) => [a.id, a])).values()];
  return (
    <SettingsGroup agents="none" source="host">
      <span ref={anchor} className="inline-flex">
        <Button disabled={pending} reason={pending || c.candidates.length || c.kept.length ? null : t(cleanupEmptyKeys(card.cleanupRead).reason)} onClick={() => setOpen(!open)}>
          <span className="inline-block min-w-[4.5rem] text-center" data-runtime-cleanup-open={card.id}>{pending ? t("runtimes.prune.pending") : t("runtimes.card.cleanupOpen")}</span>
        </Button>
      </span>
      {open && (
        <AnchoredPanel anchor={anchor} side="below" clear label={t("runtimes.card.cleanup")} onClose={() => { setOpen(false); setDiscarding(false); }} className="w-[26rem] max-w-[calc(100vw-2rem)]" data-runtime-cleanup-panel={card.id}>
          <div className="space-y-3 p-3 text-xs">
            {!!card.upgradable && c.kept.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded border border-attention/40 bg-attention/5 p-2" data-runtime-cleanup-upgrade-first={card.id}>
                <p className="min-w-0 flex-1 text-foreground">{t(upgradeFirstKey(card.versions, card.archivedToo))}</p>
                <UpgradeButton card={card} marker />
              </div>
            )}
            {!c.candidates.length && c.kept.length > 0 && !card.upgradable && !undoOnlyVersions.length && <p className="text-muted">{t("runtimes.card.keptAllProtected")}</p>}
            {c.candidates.length > 0 && (
              <div>
                <p className="mb-1 text-muted">{t("runtimes.card.canGo", { n: c.candidates.length })}</p>
                <ul className="max-h-40 space-y-0.5 overflow-auto">{c.candidates.map((v) => <li key={v.id} className="flex gap-2"><span className="min-w-0 flex-1 truncate font-mono">{pruneVersionLabel(v)}</span><span className="text-muted tabular-nums">{pruneVersionSize(v, t)}</span></li>)}</ul>
                {/* One request names at most 100: the button deletes exactly the listed batch (audit3 review P3). */}
                {c.rest > 0 && <p className="mt-1 text-muted" data-runtime-prune-rest="">{t("runtimes.card.cleanupRest", { n: c.candidates.length, rest: c.rest })}</p>}
                <button className="mt-2 rounded border border-danger/40 px-2 py-1 text-danger hover:bg-danger/10 disabled:opacity-50" disabled={pending || !plan} onClick={remove} data-runtime-prune-delete="">{t("runtimes.card.deleteN", { n: c.candidates.length, size: reclaimText(c) })}</button>
              </div>
            )}
            {c.kept.length > 0 && (
              <div>
                <p className="mb-1 text-muted">{t("runtimes.card.keptTitle", { n: c.kept.length })}</p>
                <ul className="max-h-60 space-y-1 overflow-auto">{c.kept.map((v) => <KeptVersion key={v.id} card={card} v={v} />)}</ul>
              </div>
            )}
            {undoOnlyVersions.length > 0 && (
              <div className="space-y-2 rounded border border-border p-2" data-runtime-discard-undo={card.id}>
                <p className="text-muted">{t("runtimes.card.undoOnlyTitle", { n: undoOnlyVersions.length })}</p>
                {!discarding ? (
                  <Button danger disabled={pending || !plan} onClick={() => setDiscarding(true)} data-runtime-discard-undo-open="">{t("runtimes.card.discardUndo", { n: discardBatch.length })}</Button>
                ) : (
                  <div ref={confirmRef} className="space-y-2" data-runtime-discard-undo-confirm="">
                    <p className="leading-relaxed text-foreground">{t("runtimes.card.discardUndoConsequence")}</p>
                    {undoAgents.length > 0 && <p className="text-muted">{t("runtimes.card.keptUndoBy")}<AgentNameRun agents={undoAgents.slice(0, 8)} hostId={card.hostId} separator="、" />{undoAgents.length > 8 && ` · ${t("runtimes.moreAgents", { n: undoAgents.length - 8 })}`}</p>}
                    <ul className="max-h-40 space-y-0.5 overflow-auto font-mono">{discardBatch.map((v) => <li key={v.id}>{pruneVersionLabel(v)}</li>)}</ul>
                    {discardRest > 0 && <p className="text-muted" data-runtime-discard-undo-rest="">{t("runtimes.card.discardUndoRest", { n: discardBatch.length, rest: discardRest })}</p>}
                    <div className="flex justify-end gap-2">
                      <Button onClick={() => setDiscarding(false)}>{t("runtimes.prune.cancel")}</Button>
                      <Button primary danger disabled={pending || !plan} onClick={discardUndo} data-runtime-discard-undo-ok="">{t("runtimes.card.discardUndoConfirm", { n: discardBatch.length })}</Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </AnchoredPanel>
      )}
    </SettingsGroup>
  );
}

/** One kept version: cutex's reasons in words, then who keeps it (names where cutex lists them). */
function KeptVersion({ card, v }: { card: RuntimeCardData; v: RuntimePruneVersion }) {
  const { t } = useI18n();
  const pins = card.pins[v.release];
  const reasons = v.blockedReasons;
  const names = (agents: readonly { id: string; name: string }[], total: number) => (
    <><AgentNameRun agents={agents.slice(0, 8)} hostId={card.hostId} separator="、" />{total > 8 && ` · ${t("runtimes.moreAgents", { n: total - 8 })}`}</>
  );
  const refs = keptRefs(v);
  const w = refs ? null : keptWho(reasons, pins);
  // No agent pins it (cutex's references list none, or r350's pins count none): `pinned` must not read 有智能体固定使用.
  const noPinningAgent = refs ? !refs.pins.length && !refs.archived.length && !refs.more : w?.kind === "reference";
  const byRefs = refs && (refs.pins.length || refs.archived.length || refs.undo.length) ? (
    <>
      {refs.pins.length > 0 && <p className="pl-2 text-muted" data-runtime-kept-who="">{t("runtimes.card.keptPinnedBy")}{names(refs.pins, refs.pins.length)}</p>}
      {refs.archived.length > 0 && <p className="pl-2 text-muted" data-runtime-kept-who="archived">{t("runtimes.card.keptArchivedBy")}{names(refs.archived, refs.archived.length)}</p>}
      {refs.undo.length > 0 && <p className="pl-2 text-muted" data-runtime-kept-who="undo">{t("runtimes.card.keptUndoBy")}{names(refs.undo, refs.undo.length)}</p>}
      {refs.more > 0 && <p className="pl-2 text-muted">{t("runtimes.moreAgents", { n: refs.more })}</p>}
    </>
  ) : null;
  const who = !w ? null
    : w.kind === "agents" ? <>{t("runtimes.card.keptPinnedBy")}{names(w.agents, w.total)}</>
    : w.kind === "archived" ? <>{t("runtimes.card.keptArchivedBy")}{names(w.agents, w.total)}</>
    : w.kind === "count" ? t("runtimes.card.keptPinnedCount", { n: w.n })
    : w.kind === "archivedCount" ? t("runtimes.archivedAgents", { n: w.n })
    : t("runtimes.card.keptPinnedNone");
  return (
    <li className="space-y-0.5" data-runtime-kept={v.release}>
      <div className="flex gap-2">
        <span className="min-w-0 flex-1 truncate font-mono">{pruneVersionLabel(v)}</span>
        <span className="text-subtle">{reasons.length ? shownPruneReasons(reasons, { noPinningAgent }).map((r) => runtimePruneReasonWords(t, r)).join(" · ") : t("runtimes.prune.unknown")}</span>
      </div>
      {byRefs ?? (who && <p className="pl-2 text-muted" data-runtime-kept-who="">{who}</p>)}
    </li>
  );
}

// ---------------------------------------------------------------- toasts for page-wide outcomes

/** The key of a host's batch-upgrade 撤销 toast: 放弃撤销并删除 withdraws it (review C P3-3: it would only fail now). */
const runtimeUndoKey = (hostId: string) => `runtime-upgrade-undo:${hostId}`;
const pruneStarted = new Set<string>();

/**
 * A settled batch upgrade a click on this page started (audit3 P1-01): only that click's own native run or Claude batch
 * (the store matches the run id and connection), never a run another window or device finished on the same host. 撤销
 * only when cutex still lists that run as revertable.
 */
function useUpgradeToasts(hostId: string) {
  const { t } = useI18n();
  const outcome = useRuntimePackages((s) => s.byHost[hostId]?.outcome ?? null);
  const seen = useRef({ hostId, seq: outcome?.seq ?? 0 });
  useEffect(() => {
    const seq = outcome?.seq ?? 0;
    if (seen.current.hostId !== hostId) { seen.current = { hostId, seq }; return; }
    if (!outcome || seq <= seen.current.seq) return;
    seen.current.seq = seq;
    const toast = upgradeOutcomeToast(t, outcome);
    if (!toast) return;
    const runId = toast.revertRunId;
    if (runId) offerUndo(toast.text, () => revertRuntimePackageRun(runId, hostId), runtimeUndoKey(hostId));
    else cardToast(toast.text, toast.tone);
  }, [outcome, hostId, t]);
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

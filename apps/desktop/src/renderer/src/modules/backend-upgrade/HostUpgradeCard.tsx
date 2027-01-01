// Settings → 主机后端更新 → 升级主机 (Everflow U4, cutex host-upgrade-v1): the one upgrade action of a managed host. The
// host checks and prepares on its own; the card shows target, signature, space, the agents it touches, the expected
// interruption and rollback, and offers ONE main button. One confirmation starts the host's operation; the desktop
// keeps the operation id, so closing the window, a dropped connection or a restart shows the same operation again.
// A start whose answer did not arrive is looked up by its request id, never sent again. Finished: release check,
// back online and earlier pauses, each on its own line. needsOwner: the host stopped and waits for the owner on the
// host; the card keeps the recovery hint, stops polling and offers no retry and no new start until the host moves on. The anchor is `update` (the earlier 更新 card's, which this card
// replaces on such a host), so deep links and 快捷导航 (`backend#update`) land here on old and new hosts alike.
import { useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { upgradeNoteText } from "../../../../shared/backendUpgrade";
import { contractMismatch, HOST_UPGRADE_CONTRACT, HOST_UPGRADE_ROLLING_BACK, type HostUpgradeOperation, type HostUpgradeView } from "../../../../shared/hostUpgrade";
import { Tag } from "../../components/Tag";
import { IdCopy } from "../../components/IdCopy";
import { Who } from "../../components/Parties";
import { Button, ErrorNote, InfoTip, Loading, Notice, Section, SettingRow, TextInput } from "../../components/settings/Form";
import { useI18n, type MessageKey } from "../../i18n";
import { useApp } from "../../store";
import { confirmDialog } from "../../lib/contextMenu";
import { settingsAnchorId } from "../../lib/settingsNav";
import { formatAt, formatWhen, useNow } from "../../lib/time";
import { knownOr } from "../../lib/unknownCode";
import { bytesText, cardState, confirmBlock, isOperationActive, minutesText, newUpgradeRequestId, minimumDesktopVersion, operationSteps, resultTone, shownOperation, type ConfirmBlock, type StepKey } from "./hostUpgradeModel";
import { cancelHostUpgrade, checkHostUpgrade, forgetWatched, lookUpAgain, parkWatched, reloadHostUpgrade, startHostUpgrade, useHostUpgradeView } from "./hostUpgradeStore";

type T = ReturnType<typeof useI18n>["t"];
const unix = (iso: string | null) => (iso ? Math.floor(Date.parse(iso) / 1000) : null);

/** The anchor this card owns (the earlier 更新 card's). */
export const HOST_UPGRADE_ANCHOR = "update";

const BLOCK_KEY: Record<Exclude<ConfirmBlock, "desktopTooOld">, MessageKey> = {
  unknownOutcome: "backend-upgrade.host.block.unknownOutcome",
  contract: "backend-upgrade.host.block.contract",
  needsOwner: "backend-upgrade.host.block.needsOwner",
  spaceUnknown: "backend-upgrade.host.block.spaceUnknown",
  prepareFailed: "backend-upgrade.host.block.prepareFailed",
  signature: "backend-upgrade.host.block.signature",
  space: "backend-upgrade.host.block.space",
  blocker: "backend-upgrade.host.block.blocker",
  noPlan: "backend-upgrade.host.block.noPlan",
  maintenance: "backend-upgrade.host.block.maintenance",
};

export function HostUpgradeCard({ hostId }: { hostId: string }) {
  const { t, locale } = useI18n();
  const s = useHostUpgradeView(hostId);
  const view = s.view;
  const op = view ? shownOperation(view, s.watched, s.fetched) : null;
  const now = useNow(isOperationActive(op));
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  if (!s.supported || view === null) return null;
  const title = t("backend-upgrade.host.title");
  if (view === undefined) {
    return (
      <Section id={settingsAnchorId(HOST_UPGRADE_ANCHOR)} title={title} info={t("backend-upgrade.host.info")}>
        {s.error ? <ErrorNote>{s.error}</ErrorNote> : <Loading rows={3} />}
      </Section>
    );
  }
  const state = cardState(view, op, s.watched, s.lookup);
  // Folded unknown outcome: the one-line note above what the card would show without the watched start; a new start
  // stays disabled (unknownOutcome) until the lookup gets a result or an authoritative 404.
  const parked = state === "parked";
  const base = parked ? cardState(view, null, null, "idle") : state;
  const doCheck = async () => {
    setChecking(true);
    setCheckError(await checkHostUpgrade(hostId));
    setChecking(false);
  };
  const canCheck = base === "upToDate" || base === "checkFailed" || base === "ready" || base === "preparing";
  return (
    <div data-host-upgrade="" data-state={state}>
      <Section
        id={settingsAnchorId(HOST_UPGRADE_ANCHOR)}
        title={title}
        info={t("backend-upgrade.host.info")}
        actions={canCheck ? <Button size="sm" disabled={checking || view.check.state === "checking"} onClick={() => void doCheck()} data-host-upgrade-check="">{t(checking || view.check.state === "checking" ? "backend-upgrade.host.checking" : "backend-upgrade.host.check")}</Button> : undefined}
      >
        <div className="space-y-3 py-2.5">
          {s.error && (state === "running" || state === "lookup" || state === "reading") && (
            <Notice>
              <span data-host-upgrade-stale="">{t("backend-upgrade.host.stale", { at: s.readAt ? formatAt(Math.floor(s.readAt / 1000), now) : "—" })}</span>
            </Notice>
          )}
          {parked && (
            <p className="flex flex-wrap items-center gap-2 text-meta text-muted" data-host-upgrade-parked={s.watched?.operationId ?? s.watched?.requestId ?? ""}>
              <Icon name="warning" size="xs" className="text-warn-text" />
              <span>{t("backend-upgrade.host.parked")}</span>
              <Button size="sm" onClick={() => lookUpAgain(hostId)} data-host-upgrade-reload="">{t("backend-upgrade.host.reload")}</Button>
            </p>
          )}
          {checkError && <ErrorNote>{t("backend-upgrade.host.checkFailed", { error: checkError })}</ErrorNote>}
          {base === "checking" && <p className="text-meta text-muted">{t("backend-upgrade.host.checking")}</p>}
          {base === "checkFailed" && <ErrorNote>{t("backend-upgrade.host.checkFailed", { error: view.check.error ? `${view.check.error.code}${view.check.error.message ? `: ${view.check.error.message}` : ""}` : "—" })}</ErrorNote>}
          {base === "upToDate" && (
            <p className="text-meta text-muted" data-host-upgrade-uptodate="">
              {view.check.at ? t("backend-upgrade.host.upToDateAt", { release: view.installed.release ?? "—", time: formatWhen(unix(view.check.at)!, now, locale) }) : t("backend-upgrade.host.upToDate", { release: view.installed.release ?? "—" })}
            </p>
          )}
          {(base === "ready" || base === "preparing") && <Offer hostId={hostId} view={view} preparing={base === "preparing"} unknownOutcome={parked} />}
          {state === "lookup" && <Lookup hostId={hostId} error={s.lookupError} pending={s.lookup === "pending"} />}
          {state === "reading" && (
            <div className="space-y-2" data-host-upgrade-reading="">
              <p className="flex items-center gap-1.5 text-meta text-foreground">
                <Icon name="loading" size="xs" className="animate-spin" />
                {t(s.lookup === "pending" ? "backend-upgrade.host.lookupPending" : "backend-upgrade.host.reading")}
              </p>
              {s.lookupError && <ErrorNote>{t("backend-upgrade.host.lookupFailed", { error: s.lookupError })}</ErrorNote>}
              {s.lookupError && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => lookUpAgain(hostId)} data-host-upgrade-lookup-again="">{t("backend-upgrade.host.lookupAgain")}</Button>
                  <ParkButton hostId={hostId} />
                </div>
              )}
            </div>
          )}
          {state === "gone" && (
            <div className="space-y-2" data-host-upgrade-gone="">
              <p className="text-meta text-foreground">{t("backend-upgrade.host.gone", { id: s.watched?.operationId ?? s.watched?.requestId ?? "—" })}</p>
              <Button size="sm" onClick={() => forgetWatched(hostId)} data-host-upgrade-dismiss="">{t("backend-upgrade.host.dismiss")}</Button>
            </div>
          )}
          {state === "notReceived" && (
            <div className="space-y-2" data-host-upgrade-not-received="">
              <p className="text-meta text-foreground">{t("backend-upgrade.host.notReceived")}</p>
              <Button size="sm" onClick={() => forgetWatched(hostId)}>{t("backend-upgrade.host.notReceivedAgain")}</Button>
            </div>
          )}
          {state === "running" && op && <Running hostId={hostId} op={op} now={now} />}
          {(state === "finished" || state === "needsOwner") && op && <Finished hostId={hostId} op={op} stuck={state === "needsOwner"} />}
          {contractMismatch(view.contract) && <p className="text-caption text-warn-text" data-host-upgrade-contract={view.contract}>{t("backend-upgrade.host.contractOther", { contract: view.contract ?? "—", expected: HOST_UPGRADE_CONTRACT })}</p>}
        </div>
      </Section>
    </div>
  );
}

// ---------- the offer: facts + the one main action ----------

function Fact({ label, children, tone, data }: { label: string; children: React.ReactNode; tone?: "ok" | "warn" | "bad"; data: string }) {
  const icon = tone === "ok" ? <Icon name="ok" size="xs" className="text-ok" /> : tone === "warn" ? <Icon name="warning" size="xs" className="text-warn-text" /> : tone === "bad" ? <Icon name="warning" size="xs" className="text-danger-text" /> : null;
  return (
    <>
      <dt className="pt-px text-subtle">{label}</dt>
      <dd className="flex min-w-0 items-start gap-1.5 text-foreground" data-host-upgrade-fact={data} data-tone={tone ?? ""}>
        {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
        <span className="min-w-0">{children}</span>
      </dd>
    </>
  );
}

function sessionStateLabel(t: T, state: string): string {
  return knownOr(t, "backend-upgrade.host.session", state, "backend-upgrade.host.session.other");
}

function Offer({ hostId, view, preparing, unknownOutcome = false }: { hostId: string; view: HostUpgradeView; preparing: boolean; unknownOutcome?: boolean }) {
  const { t, locale } = useI18n();
  const target = view.target!;
  const [list, setList] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const im = view.impact;
  const oneWay = view.rollback.oneWay || target.migrationClass === "one-way";
  const notes = upgradeNoteText(target.notes, locale);
  const block: ConfirmBlock | null = unknownOutcome ? "unknownOutcome" : confirmBlock(view);
  const typedOk = !oneWay || typed.trim() === target.release;
  const reason = preparing
    ? t("backend-upgrade.host.block.prepare")
    : block
      ? block === "desktopTooOld"
        ? desktopText(t, minimumDesktopVersion(view), true)
        : t(BLOCK_KEY[block])
      : !typedOk
        ? t("backend-upgrade.host.block.oneWay", { release: target.release })
        : null;
  const waitMin = minutesText(im.waitIdleMaxSecs);
  const downMin = minutesText(im.downtimeSecs);
  const rollbackText = oneWay
    ? t("backend-upgrade.host.rollback.oneWay", { release: view.installed.release ?? "—" })
    : view.rollback.automatic
      ? view.rollback.to
        ? t("backend-upgrade.host.rollback.automatic", { release: view.rollback.to })
        : t("backend-upgrade.host.rollback.automaticNoTarget")
      : t("backend-upgrade.host.rollback.manual");
  const start = async () => {
    const kept = im.paused + im.offline;
    const message = t("backend-upgrade.host.confirm", {
      jobs: im.jobs > 0 ? `\n· ${t("backend-upgrade.host.confirm.jobs", { n: im.jobs })}` : "",
      release: target.release,
      wait: waitMin !== null ? t("backend-upgrade.host.confirm.wait", { min: waitMin }) : t("backend-upgrade.host.confirm.waitUnknown"),
      online: im.online + im.busy > 0 ? t("backend-upgrade.host.confirm.online", { n: im.online + im.busy }) : t("backend-upgrade.host.confirm.onlineNone"),
      paused: kept > 0 ? t("backend-upgrade.host.confirm.paused", { n: kept }) : t("backend-upgrade.host.confirm.pausedNone"),
      rollback: rollbackText,
    });
    const yes = await confirmDialog(message, oneWay, { ok: t("backend-upgrade.host.confirm.ok", { release: target.release }), cancel: t("backend-upgrade.host.confirm.back") });
    if (!yes || !view.planId) return;
    setBusy(true);
    setRefusal(null);
    const out = await startHostUpgrade(hostId, { requestId: newUpgradeRequestId(), planId: view.planId, expectedRelease: target.release, ...(oneWay ? { confirmOneWay: target.release } : {}) });
    setBusy(false);
    // An unknown outcome is not an error here: the card switches to the lookup by itself.
    if (!out.ok && !out.uncertain) setRefusal(knownOr(t, "backend-upgrade.host.refusal", out.error.code, "backend-upgrade.host.refusal.other"));
  };
  const sig = view.signature;
  return (
    <div className="space-y-3" data-host-upgrade-offer="">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-ui font-semibold text-foreground">{t("backend-upgrade.host.fromTo", { from: view.installed.release ?? "—", to: target.release })}</span>
        <Tag tone={oneWay ? "danger" : "neutral"}>{knownOr(t, "backend-upgrade.host.class", target.migrationClass, "backend-upgrade.host.class.safe")}</Tag>
        {target.publishedAt && <span className="text-caption text-subtle">{t("backend-upgrade.host.published", { when: formatWhen(unix(target.publishedAt)!, Date.now(), locale) })}</span>}
      </div>
      {notes && <p className="selectable text-meta whitespace-pre-wrap text-muted">{notes}</p>}
      {preparing && (
        <p className="flex items-center gap-1.5 text-meta text-accent" data-host-upgrade-preparing="">
          <Icon name="loading" size="xs" className="animate-spin" />
          {view.prepare.progress !== null ? t("backend-upgrade.host.preparingProgress", { release: target.release, pct: Math.round(view.prepare.progress * 100) }) : t("backend-upgrade.host.preparing", { release: target.release })}
        </p>
      )}
      {view.prepare.state === "failed" && <ErrorNote>{t("backend-upgrade.host.prepareFailed", { release: target.release, error: view.prepare.error ? `${view.prepare.error.code}${view.prepare.error.message ? `: ${view.prepare.error.message}` : ""}` : "—" })}</ErrorNote>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-meta">
        <Fact label={t("backend-upgrade.host.fact.signature")} data="signature" tone={sig.state === "verified" ? "ok" : sig.state === "failed" ? "bad" : undefined}>
          {sig.state === "verified" && sig.keyId ? t("backend-upgrade.host.signature.verifiedKey", { key: sig.keyId }) : knownOr(t, "backend-upgrade.host.signature", sig.state, "backend-upgrade.host.signature.unknown")}
          {sig.detail && <InfoTip>{sig.detail}</InfoTip>}
        </Fact>
        <Fact label={t("backend-upgrade.host.fact.space")} data="space" tone={view.space.state === "ok" ? "ok" : view.space.state === "short" ? "bad" : undefined}>
          {knownOr(t, "backend-upgrade.host.space", view.space.state, "backend-upgrade.host.space.unknown")}
          {view.space.volumes.map((v) => (
            <span key={v.label} className={`block ${v.freeBytes < v.requiredBytes ? "text-danger-text" : "text-muted"}`} data-host-upgrade-volume={v.label}>
              {t("backend-upgrade.host.space.volume", { label: v.label, need: bytesText(v.requiredBytes), free: bytesText(v.freeBytes) })}
            </span>
          ))}
        </Fact>
        <Fact label={t("backend-upgrade.host.fact.affected")} data="affected">
          {im.agents === 0 ? (
            t("backend-upgrade.host.affected.none")
          ) : (
            <>
              <span className="block">{t("backend-upgrade.host.affected.agents", { n: im.agents })}</span>
              {im.busy > 0 && <span className="block text-muted">{t("backend-upgrade.host.affected.busy", { n: im.busy })}</span>}
              {im.online > 0 && <span className="block text-muted">{t("backend-upgrade.host.affected.online", { n: im.online })}</span>}
              {im.paused > 0 && <span className="block text-muted">{t("backend-upgrade.host.affected.paused", { n: im.paused })}</span>}
              {im.offline > 0 && <span className="block text-muted">{t("backend-upgrade.host.affected.offline", { n: im.offline })}</span>}
            </>
          )}
          {im.jobs > 0 && <span className="block text-muted">{t("backend-upgrade.host.affected.jobs", { n: im.jobs })}</span>}
          {im.sessions.length > 0 && (
            <button type="button" className="mt-0.5 text-caption text-accent hover:underline" aria-expanded={list} onClick={() => setList((v) => !v)} data-host-upgrade-list-toggle="">
              {t(list ? "backend-upgrade.host.affected.hide" : "backend-upgrade.host.affected.show")}
            </button>
          )}
          {list && (
            <ul className="mt-1 max-h-48 space-y-0.5 overflow-y-auto" data-host-upgrade-sessions="">
              {im.sessions.map((row) => (
                <li key={row.sessionId} className="flex items-center gap-2">
                  <span className="min-w-0 truncate"><Who id={row.sessionId} name={row.name ?? row.sessionId} hostId={hostId} /></span>
                  <Tag tone={row.state === "busy" ? "attention" : row.state === "online" ? "accent" : "neutral"}>{sessionStateLabel(t, row.state)}</Tag>
                </li>
              ))}
            </ul>
          )}
        </Fact>
        <Fact label={t("backend-upgrade.host.fact.interruption")} data="interruption">
          <span className="block">{downMin !== null ? t("backend-upgrade.host.interruption.downtime", { min: downMin }) : t("backend-upgrade.host.interruption.downtimeUnknown")}</span>
          {waitMin !== null && <span className="block text-muted">{t("backend-upgrade.host.interruption.wait", { min: waitMin })}</span>}
        </Fact>
        <Fact label={t("backend-upgrade.host.fact.rollback")} data="rollback" tone={oneWay ? "warn" : view.rollback.automatic ? "ok" : undefined}>
          {rollbackText}
        </Fact>
      </dl>
      {view.blockers.length > 0 && (
        <ul className="space-y-1 rounded-inner border border-border px-3 py-2 text-meta" data-host-upgrade-blockers="">
          {view.blockers.map((b, i) => (
            <li key={`${b.code}:${i}`} className="flex flex-wrap items-center gap-2" data-blocker={b.code}>
              <Icon name="warning" size="xs" className="text-warn-text" />
              <span className="text-foreground">{b.code === "desktop_too_old" ? desktopText(t, b.minimumDesktopVersion, false) : knownOr(t, "backend-upgrade.host.blocker", b.code, "backend-upgrade.host.blocker.other")}</span>
              {b.detail && <span className="text-subtle">{b.detail}</span>}
              {b.code === "desktop_too_old" && <UpdateDesktopLink />}
            </li>
          ))}
        </ul>
      )}
      {oneWay && !preparing && !block && (
        <div className="space-y-1.5" data-host-upgrade-oneway="">
          <p className="text-meta font-medium text-danger-text">{t("backend-upgrade.host.oneWay.warning", { release: target.release })}</p>
          <SettingRow agents="none" source="host" label={t("backend-upgrade.host.oneWay.type", { release: target.release })}>
            <TextInput value={typed} onChange={setTyped} placeholder={t("backend-upgrade.host.oneWay.placeholder")} mono width="w-40" label={t("backend-upgrade.host.oneWay.type", { release: target.release })} />
          </SettingRow>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 border-t border-border/60 pt-3">
        <Button primary reason={reason} disabled={busy} onClick={() => void start()} data-host-upgrade-start="">
          {busy && <Icon name="loading" size="xs" className="animate-spin" />}
          {t("backend-upgrade.host.button", { release: target.release })}
        </Button>
        <span className="text-caption text-subtle">{t("backend-upgrade.host.buttonNote")}</span>
      </div>
      {refusal && <ErrorNote>{refusal}</ErrorNote>}
    </div>
  );
}

// ---------- after the confirmation ----------

/** desktop_too_old in words: the version the host names, or the general sentence without one. */
function desktopText(t: T, version: string | null, asReason: boolean): string {
  if (version) return t(asReason ? "backend-upgrade.host.block.desktopTooOld" : "backend-upgrade.host.blocker.desktopTooOldVersion", { version });
  return t(asReason ? "backend-upgrade.host.block.desktopTooOldUnknown" : "backend-upgrade.host.blocker.desktop_too_old");
}

/** The desktop's own updates (Settings → 桌面更新与诊断). */
function UpdateDesktopLink() {
  const { t } = useI18n();
  const openSettings = useApp((s) => s.openSettings);
  return (
    <Button size="sm" onClick={() => openSettings("updates")} data-host-upgrade-update-desktop="">
      {t("backend-upgrade.host.updateDesktop")}
    </Button>
  );
}

function Lookup({ hostId, error, pending }: { hostId: string; error: string | null; pending: boolean }) {
  const { t } = useI18n();
  return (
    <div className="space-y-2" data-host-upgrade-lookup="" data-pending={pending ? "" : undefined}>
      <p className="flex items-center gap-1.5 text-meta text-foreground">
        <Icon name="loading" size="xs" className="animate-spin" />
        {t(pending ? "backend-upgrade.host.lookupPending" : "backend-upgrade.host.lookup")}
      </p>
      {error && <ErrorNote>{t("backend-upgrade.host.lookupFailed", { error })}</ErrorNote>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => lookUpAgain(hostId)} data-host-upgrade-lookup-again="">{t("backend-upgrade.host.lookupAgain")}</Button>
        {error && <ParkButton hostId={hostId} />}
      </div>
    </div>
  );
}

/** 收起 for a lookup that keeps failing: folds it into one line; the record and the lookups stay (no new start). */
function ParkButton({ hostId }: { hostId: string }) {
  const { t } = useI18n();
  return (
    <>
      <Button size="sm" onClick={() => parkWatched(hostId)} data-host-upgrade-park="">{t("backend-upgrade.host.park")}</Button>
      <InfoTip>{t("backend-upgrade.host.parkInfo")}</InfoTip>
    </>
  );
}

function phaseLabel(t: T, phase: string): string {
  return knownOr(t, "backend-upgrade.host.phase", phase, "backend-upgrade.host.phase.other");
}

const STEP_KEY: Record<StepKey, MessageKey> = {
  waitingIdle: "backend-upgrade.host.step.waitingIdle",
  quiescing: "backend-upgrade.host.step.quiescing",
  switching: "backend-upgrade.host.step.switching",
  restoring: "backend-upgrade.host.step.restoring",
  verifying: "backend-upgrade.host.step.verifying",
  completed: "backend-upgrade.host.step.completed",
  rollingBack: "backend-upgrade.host.step.rollingBack",
};

function Steps({ op }: { op: HostUpgradeOperation }) {
  const { t } = useI18n();
  return (
    <ol className="flex flex-wrap gap-1" aria-label={t("backend-upgrade.host.title")} data-host-upgrade-steps="">
      {operationSteps(op).map(({ step, state }) => (
        <li key={step} data-step={step} data-state={state} className={`flex items-center gap-1 rounded-chip border px-1.5 py-0.5 text-caption ${state === "current" ? "border-accent bg-accent/10 text-foreground" : state === "failed" ? "border-danger/50 bg-danger/10 text-danger-text" : state === "done" ? "border-border text-muted" : "border-border text-subtle"}`}>
          {state === "done" && <Icon name="ok" size="xs" className="text-ok" />}
          {state === "current" && <Icon name="loading" size="xs" className="animate-spin" />}
          {t(STEP_KEY[step])}
        </li>
      ))}
    </ol>
  );
}

function OpBlockers({ op }: { op: HostUpgradeOperation }) {
  const { t } = useI18n();
  if (op.blockers.length === 0) return null;
  const waiting = op.phase === "waitingIdle";
  return (
    <ul className="space-y-1 text-meta" data-host-upgrade-op-blockers="">
      {op.blockers.map((b, i) => (
        <li key={`${b.code}:${i}`} className="flex flex-wrap items-center gap-2">
          <Icon name={waiting ? "schedule" : "warning"} size="xs" className={waiting ? "text-subtle" : "text-warn-text"} />
          {waiting && b.code === "agent_busy"
            ? t("backend-upgrade.host.blocker.waitingForTurn")
            : knownOr(t, "backend-upgrade.host.blocker", b.code, waiting ? "backend-upgrade.host.blocker.waitingOther" : "backend-upgrade.host.blocker.other")}
          {b.detail && <span className="text-subtle">{b.detail}</span>}
        </li>
      ))}
    </ul>
  );
}

function Running({ hostId, op, now }: { hostId: string; op: HostUpgradeOperation; now: number }) {
  const { t, locale } = useI18n();
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const started = unix(op.startedAt);
  const rolling = op.phase === HOST_UPGRADE_ROLLING_BACK;
  const cancel = async () => {
    setCancelling(true);
    const err = await cancelHostUpgrade(hostId, op.operationId, newUpgradeRequestId());
    setCancelling(false);
    setCancelError(err ? t("backend-upgrade.host.cancelFailed", { error: knownOr(t, "backend-upgrade.host.refusal", err, "backend-upgrade.host.refusal.other") }) : null);
  };
  return (
    <div className="space-y-2.5" data-host-upgrade-running={op.operationId} data-phase={op.phase}>
      <div className="flex flex-wrap items-center gap-2">
        <Tag tone={rolling ? "danger" : "accent"}>{phaseLabel(t, op.phase)}</Tag>
        <span className="text-ui font-semibold text-foreground">{rolling ? t("backend-upgrade.host.rollingBack", { release: op.fromRelease ?? "—" }) : t("backend-upgrade.host.running", { release: op.toRelease ?? "—" })}</span>
        {started !== null && <span className="text-caption text-subtle">{formatWhen(started, now, locale)}</span>}
      </div>
      <Steps op={op} />
      {op.error && <p className="font-mono text-caption text-subtle select-text">{op.error.code}{op.error.message ? `: ${op.error.message}` : ""}</p>}
      <OpBlockers op={op} />
      <p className="text-meta text-muted">{t("backend-upgrade.host.runningNote")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-caption text-subtle select-text" data-host-upgrade-operation-id="">{t("backend-upgrade.host.operationId", { id: op.operationId })}</span>
        {/* Only the host's cancellable says whether a cancel is still accepted. */}
        {op.cancellable && (
          <>
            <Button size="sm" danger disabled={cancelling} onClick={() => void cancel()} data-host-upgrade-cancel="">{t("backend-upgrade.host.cancel")}</Button>
            <InfoTip>{t("backend-upgrade.host.cancelInfo")}</InfoTip>
          </>
        )}
      </div>
      {cancelError && <ErrorNote>{cancelError}</ErrorNote>}
    </div>
  );
}

const TONE_ICON = {
  ok: <Icon name="ok" size="xs" className="text-ok" />,
  warn: <Icon name="warning" size="xs" className="text-warn-text" />,
  bad: <Icon name="warning" size="xs" className="text-danger-text" />,
  pending: <Icon name="loading" size="xs" className="animate-spin text-muted" />,
} as const;

function ResultRow({ label, tone, text, data }: { label: string; tone: keyof typeof TONE_ICON; text: string; data: string }) {
  return (
    <>
      <dt className="text-subtle">{label}</dt>
      <dd className="flex items-center gap-1.5 text-foreground" data-host-upgrade-result={data} data-tone={tone}>
        {TONE_ICON[tone]}
        {text}
      </dd>
    </>
  );
}

/** A finished operation, or (stuck) a needsOwner one: the same report, but no dismiss and the recovery hint stays. */
function Finished({ hostId, op, stuck }: { hostId: string; op: HostUpgradeOperation; stuck: boolean }) {
  const { t } = useI18n();
  const hostLabel = useApp((s) => s.hosts?.hosts.find((h) => h.id === hostId)?.label || hostId);
  const r = op.result;
  const outcomeRelease = op.phase === "rolledBack" ? (op.fromRelease ?? "—") : (op.toRelease ?? "—");
  const outcome = knownOr(t, "backend-upgrade.host.outcome", op.phase, "backend-upgrade.host.outcome.other", { release: outcomeRelease });
  const tone = op.phase === "completed" ? "ok" : op.phase === "cancelled" || op.phase === "deferred" ? "neutral" : "danger";
  const PART_OTHER = { version: "backend-upgrade.host.result.version.other", online: "backend-upgrade.host.result.online.other", pauses: "backend-upgrade.host.result.pauses.other" } as const;
  const PART_PREFIX = { version: "backend-upgrade.host.result.version", online: "backend-upgrade.host.result.online", pauses: "backend-upgrade.host.result.pauses" } as const;
  const PART_STOPPED = { version: "backend-upgrade.host.result.version.stopped", online: "backend-upgrade.host.result.online.stopped", pauses: "backend-upgrade.host.result.pauses.stopped" } as const;
  const part = (name: "version" | "online" | "pauses", state: string, vars: Record<string, string | number>) => {
    const stopped = stuck && state === "pending";
    return (
      <ResultRow
        label={t(PART_PREFIX[name])}
        data={name}
        tone={stopped ? "warn" : resultTone(name, state)}
        text={stopped ? t(PART_STOPPED[name], vars) : knownOr(t, PART_PREFIX[name], state, PART_OTHER[name], vars)}
      />
    );
  };
  return (
    <div className="space-y-2.5" data-host-upgrade-finished={op.operationId} data-phase={op.phase} data-stuck={stuck ? "" : undefined}>
      <div className="flex flex-wrap items-center gap-2">
        <Tag tone={tone === "ok" ? "ok" : tone === "danger" ? "danger" : "neutral"}>{phaseLabel(t, op.phase)}</Tag>
        <span className="text-ui font-semibold text-foreground">{outcome}</span>
      </div>
      {(op.phase === "rolledBack" || op.phase === "failed" || op.phase === "needsOwner") && <Steps op={op} />}
      {op.error && <p className="font-mono text-caption text-subtle select-text">{op.error.code}{op.error.message ? `: ${op.error.message}` : ""}</p>}
      {r && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-meta">
          {part("version", r.version.state, { release: r.version.release ?? op.toRelease ?? "—" })}
          {part("online", r.online.state, { done: r.online.done, expected: r.online.expected })}
          {part("pauses", r.pauses.state, { done: r.pauses.done, expected: r.pauses.expected })}
        </dl>
      )}
      {r && r.online.keptOffline.length > 0 && (
        <ul className="space-y-0.5 rounded-inner border border-border px-3 py-2 text-meta" data-host-upgrade-kept-offline="">
          {r.online.keptOffline.map((k) => (
            <li key={k.sessionId} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 font-medium"><Who id={k.sessionId} name={k.name ?? k.sessionId} hostId={hostId} /></span>
              <span className="text-muted">{knownOr(t, "backend-upgrade.host.offlineReason", k.reason, "backend-upgrade.host.offlineReason.other")}</span>
            </li>
          ))}
        </ul>
      )}
      <OpBlockers op={op} />
      {op.nextStep && !(stuck && op.nextStep === "contactHostOwner") && (
        <p className="text-meta text-foreground" data-host-upgrade-next={op.nextStep}>{knownOr(t, "backend-upgrade.host.next", op.nextStep, "backend-upgrade.host.next.other")}</p>
      )}
      {stuck ? (
        <div className="space-y-2">
          <p className="text-meta text-muted" data-host-upgrade-stuck-note="">{t("backend-upgrade.host.needsOwnerNote")}</p>
          <p className="text-meta text-foreground">{t("backend-upgrade.host.needsOwnerLog", { host: hostLabel })}</p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-caption text-subtle">{t("backend-upgrade.host.operationLabel")}</span>
            <IdCopy id={op.operationId} attr="data-host-upgrade-operation-id" wrap />
            <Button size="sm" onClick={() => reloadHostUpgrade(hostId)} data-host-upgrade-reload="">{t("backend-upgrade.host.reload")}</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-caption text-subtle select-text">{t("backend-upgrade.host.operationId", { id: op.operationId })}</span>
          <Button size="sm" onClick={() => forgetWatched(hostId)} data-host-upgrade-dismiss="">{t("backend-upgrade.host.dismiss")}</Button>
        </div>
      )}
    </div>
  );
}

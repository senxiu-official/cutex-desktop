// 「上次异常关机前有 N 个智能体在线」: after a power loss / crash cutex lists the agents whose runtime
// was online (cutex runtime-restore-candidates). Non-blocking notice for the shown host: 全部恢复 /
// 选择 (tick which) / 忽略 (dismiss on cutex). Restoring = the ordinary 上线 per agent, one after
// another, with failures listed per agent. The card also observes boot restores that cutex still owns.
// One place only (UI review #11): a small card at the top of the sidebar (`RestoreBanner`, mounted by
// the Sidebar); while the sidebar is collapsed, a title-bar chip (`RestoreChip`) opens the same card
// as a popover. Full-window pages (设置) show neither.
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { RUNTIME_RESTORE_FEATURE, type RestoreCandidates } from "../../../shared/runtimeRestore";
import { apiFor } from "../bridge";
import { useI18n } from "../i18n";
import { beginOperation, trackedOperationItem } from "../lib/backgroundOperations";
import { autoOnlineFailureOf, chosenCandidates, onlyBootFailures, restoreSequentially, type RestoreOutcome } from "../lib/runtimeRestore";
import type { RestoreCandidate } from "../../../shared/runtimeRestore";
import { useTrackOverlay } from "../lib/openOverlays";
import { useApp } from "../store";
import { useOwnerWindow } from "../lib/ownerContext";
import { EntityIcon } from "./EntityIcon";
import { useStaggeredCount } from "../lib/useStagger";
import { isTransientError, retryDelay } from "../lib/transientError";
import { safeActionCode } from "../lib/actionFailure";
import { rawErrorCode } from "../lib/firstAgentErrors";
import { withCode } from "../lib/unknownCode";

const COMPACT_BUTTON = "shrink-0 rounded px-1.5 py-0.5 text-muted hover:bg-hover hover:text-foreground disabled:opacity-50";
const BOOT_WAIT_REFRESH_MS = 15_000;

// countKey selects .one using n. Keep count for the existing translated templates.
const restoreCount = (count: number) => ({ n: count, count });

type RestoreState = NonNullable<ReturnType<typeof useRestoreState>>;

interface RestoreScope {
  host: string;
  supported: boolean;
  read?: { background: boolean };
  acting?: boolean;
  timer?: ReturnType<typeof setTimeout>;
}
type Listing = { scope: RestoreScope } & (
  | { phase: "ready"; data: RestoreCandidates }
  | { phase: "unsupported" | "dismissed" | "loading" }
  | { phase: "waiting" | "retrying" | "failed"; code: string | null }
);

/** The shown host's restore candidates and the actions on them; null when there is nothing to show. */
function useRestoreState() {
  const { t } = useI18n();
  const supported = useApp((s) => s.features.has(RUNTIME_RESTORE_FEATURE));
  const host = useApp((s) => s.hosts?.active ?? "local");
  const context = useRef<RestoreScope>({ host, supported });
  if (context.current.host !== host || context.current.supported !== supported) context.current = { host, supported };
  const scope = context.current;
  const mounted = useRef(false);
  const current = () => mounted.current && context.current === scope;
  const sessionAction = useApp((s) => s.sessionAction);
  const [listing, setListing] = useState<Listing>({ scope, phase: "loading" });
  const [dismissing, setDismissing] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState<RestoreOutcome[]>([]);

  // The initial read can retry once. A deferred boot restore refreshes in the background without
  // replacing its last snapshot during a transient read failure.
  const load = async (mode: "initial" | "retry" | "background" = "initial", previousCode: string | null = null) => {
    if (!current() || !supported || scope.read || scope.acting) return;
    clearTimeout(scope.timer);
    const read = { background: mode === "background" };
    scope.read = read;
    const currentRead = () => current() && scope.read === read;
    const scheduleRefresh = () => { scope.timer = setTimeout(() => void load("background"), BOOT_WAIT_REFRESH_MS); };
    if (!read.background) setListing(mode === "retry" ? { scope, phase: "retrying", code: previousCode } : { scope, phase: "loading" });
    try {
      // The client maps a missing route (404/405) to null before crossing Electron IPC.
      const data = await apiFor(host).restoreCandidates();
      if (!currentRead()) return;
      setListing(data ? { scope, phase: "ready", data } : { scope, phase: "unsupported" });
      if (data?.items.some((item) => item.autoOnlineWaiting === true)) scheduleRefresh();
    } catch (error) {
      if (!currentRead()) return;
      // Direct callers may retain status and code. IPC usually keeps only "code: detail".
      // Keep just the validated identifier in UI state, never the backend's detail.
      const structured = error && typeof error === "object" ? error : null;
      const raw = structured && "code" in structured ? structured.code
        : error instanceof Error || typeof error === "string" ? rawErrorCode(error) : null;
      const code = safeActionCode(raw);
      const unavailable = structured && "status" in structured && structured.status === 503;
      const transient = unavailable || code === "runtime_intent_unavailable" || isTransientError(error);
      if (read.background && transient) {
        scheduleRefresh();
        return;
      }
      const again = mode === "initial" && transient;
      setListing({ scope, phase: again ? "waiting" : "failed", code });
      if (again) scope.timer = setTimeout(() => void load("retry", code), retryDelay(0));
    } finally {
      if (scope.read === read) scope.read = undefined;
    }
  };
  useEffect(() => {
    mounted.current = true;
    setDismissing(false);
    setChoosing(false);
    setFailed([]);
    setProgress(null);
    if (supported) void load();
    return () => {
      mounted.current = false;
      clearTimeout(scope.timer);
    };
  }, [supported, host]); // eslint-disable-line react-hooks/exhaustive-deps -- reload per host

  const data = listing.phase === "ready" ? listing.data : null;
  const items = data?.items ?? [];
  const waiting = items.filter((item) => item.autoOnlineWaiting === true);
  const manual = waiting.length ? items.filter((item) => item.autoOnlineWaiting !== true) : items;
  const readIssue = "code" in listing ? listing : null;
  if (!supported || listing.scope !== scope || (!readIssue && items.length === 0 && failed.length === 0)) return null;

  const startAction = () => {
    if (!current() || scope.acting || scope.read?.background === false) return false;
    // A background read may finish after an action replaces its snapshot.
    clearTimeout(scope.timer);
    scope.read = undefined;
    scope.acting = true;
    return true;
  };
  const restore = async (ids: Set<string>) => {
    const list = chosenCandidates(manual, ids);
    if (list.length === 0 || !startAction()) return;
    setChoosing(false);
    setFailed([]);
    setProgress({ done: 0, total: list.length });
    const operationId = beginOperation(host, "operations.kind.restore", list.map(item => ({key: item.cutexSessionId, name: item.displayName})));
    const outcomes = await restoreSequentially(
      list,
      (id) => trackedOperationItem({operationId, key:id}, () => sessionAction(id, "cutex/runtime/online", { openVisibleTerminal: false }, host)),
      (done, total) => { if (current()) setProgress({ done, total }); },
    );
    if (!current()) return;
    scope.acting = false;
    setProgress(null);
    setFailed(outcomes.filter((o) => o.error !== null));
    await load();
  };
  const dismiss = async () => {
    if (!startAction()) return;
    setDismissing(true);
    setFailed([]);
    setChoosing(false);
    const r = await apiFor(host).dismissRestoreCandidates().catch(() => null);
    if (!current()) return;
    scope.acting = false;
    setDismissing(false);
    if (r?.ok) setListing({ scope, phase: "dismissed" });
    else void load();
  };
  const toggle = (id: string) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const startChoosing = () => {
    setChosen(new Set(manual.map((i) => i.cutexSessionId)));
    setChoosing((v) => !v);
  };
  const busy = progress !== null || dismissing;
  const waitingText = waiting.length ? t("restore.waiting", restoreCount(waiting.length)) : null;
  const onlyWaiting = waiting.length > 0 && manual.length === 0;
  const words = readIssue
    ? t(readIssue.phase === "failed" ? "restore.readFailed" : "restore.readRetrying")
    : progress
      ? t("restore.running", { done: progress.done, total: progress.total })
      : manual.length > 0
        ? t(onlyBootFailures(manual) ? "restore.promptBoot" : data?.reason === "host_rebooted" ? "restore.promptReboot" : "restore.prompt", restoreCount(manual.length))
        : waitingText ?? t("restore.failedSummary", restoreCount(failed.length));
  const message = readIssue?.code ? withCode(t, words, readIssue.code) : words;
  return { items, waiting, manual, onlyWaiting, waitingText, failed, choosing, chosen, busy, message, readIssue,
    retrying: listing.phase === "retrying", reload: () => load("retry", readIssue?.code), restore, dismiss, toggle, startChoosing, clearFailed: () => setFailed([]) };
}

/** Why cutex could not start this agent at boot (r331 `autoOnlineFailure`), in one sentence; unknown codes raw. */
function FailureReason({ item }: { item: RestoreCandidate }) {
  const { t } = useI18n();
  const f = autoOnlineFailureOf(item);
  if (!f) return null;
  return <span className="block text-subtle" data-restore-reason={"code" in f ? f.code : item.autoOnlineFailure}>{"key" in f ? t(f.key) : t("restore.failure.other", { code: f.code })}</span>;
}

function WaitingReason({ item }: { item: RestoreCandidate }) {
  const { t } = useI18n();
  const code = safeActionCode(item.autoOnlineFailure);
  if (!code) return null;
  const words = code === "admission_busy" ? t("restore.waitingForCapacity")
    : code === "maintenance_in_progress" ? t("restore.waitingForMaintenance")
    : withCode(t, t("restore.waitingUnspecified"), code);
  return <span className="text-subtle"> · {words}</span>;
}

/** The notice's body: message, the agent ticks while choosing, failures, then the actions. */
function RestoreCard({ state: s, className }: { state: RestoreState; className: string }) {
  const { t } = useI18n();
  const dismissHint = useId();
  const hasWaiting = s.waiting.length > 0;
  // Every agent that was online can be listed: avatars past the first rows mount in steps (lib/useStagger).
  const icons = useStaggeredCount(s.manual.length);
  const selected = s.choosing ? chosenCandidates(s.manual, s.chosen).length : 0;
  const failures = !s.choosing && !s.busy ? s.manual.filter((item) => autoOnlineFailureOf(item)) : [];
  return (
    <div className={`text-xs ${className}`} role="status" data-testid="restore-banner">
      <div className="flex items-start gap-1.5">
        <Icon name={s.onlyWaiting ? "pending" : "retry"} className="mt-px shrink-0 text-subtle" />
        <span className="min-w-0 flex-1 leading-[1.45] text-foreground">{s.message}</span>
      </div>
      {hasWaiting && (
        <div className="mt-1.5 space-y-0.5 pl-5" data-testid="restore-waiting">
          {!s.onlyWaiting && <p className="text-subtle">{s.waitingText}</p>}
          <ul>{s.waiting.map((item) => (
            <li key={item.cutexSessionId} className="min-w-0 break-words">
              {item.displayName}<WaitingReason item={item} />
            </li>
          ))}</ul>
        </div>
      )}
      {s.choosing && !s.busy && s.manual.length > 0 && (
        <div className="mt-1.5 flex flex-col gap-0.5 pl-5">
          {s.manual.map((item, i) => (
            <label key={item.cutexSessionId} className="flex min-w-0 cursor-pointer items-start gap-1.5" data-tip={item.lastOnlineAt && Number.isFinite(Date.parse(item.lastOnlineAt)) ? t("restore.lastOnline", { at: new Date(item.lastOnlineAt).toLocaleString() }) : undefined}>
              <input type="checkbox" checked={s.chosen.has(item.cutexSessionId)} onChange={() => s.toggle(item.cutexSessionId)} />
              {i < icons ? <EntityIcon entity={{ kind: "agent", id: item.cutexSessionId, name: item.displayName }} /> : <span className="h-4 w-4 shrink-0" aria-hidden />}
              <span className="min-w-0"><span className="block truncate">{item.displayName}</span><FailureReason item={item} /></span>
            </label>
          ))}
        </div>
      )}
      {/* Agents cutex could not start at boot, each with why and what to do (hidden while ticking: the ticks show it). */}
      {failures.length > 0 && (
        <ul className="mt-1.5 space-y-1 pl-5" data-testid="restore-reasons">
          {failures.map((item) => (
            <li key={item.cutexSessionId} className="min-w-0">
              <span className="block truncate text-foreground">{item.displayName}</span>
              <FailureReason item={item} />
            </li>
          ))}
          <li className="text-muted" data-testid="restore-retry-hint">{t("restore.failure.retry")}</li>
        </ul>
      )}
      {s.failed.length > 0 && !s.busy && (
        <ul className="mt-1.5 space-y-0.5 pl-5 text-danger">
          {s.failed.map((f) => (
            <li key={f.cutexSessionId} className="truncate" data-tip={f.error ?? undefined}>
              {t("restore.failedOne", { name: f.displayName, error: f.error ?? "" })}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-0.5 pl-3.5">
        {s.manual.length > 0 &&
          (s.choosing && !s.busy ? (
            <button className={`${COMPACT_BUTTON} text-accent`} disabled={selected === 0} onClick={() => void s.restore(s.chosen)}>
              {t("restore.chosen", { count: selected })}
            </button>
          ) : (
            <button className={`${COMPACT_BUTTON} text-accent`} disabled={s.busy} onClick={() => void s.restore(new Set(s.manual.map((i) => i.cutexSessionId)))}>
              {t("restore.all")}
            </button>
          ))}
        {s.manual.length > 0 && (
          <button className={COMPACT_BUTTON} disabled={s.busy} aria-pressed={s.choosing} onClick={s.startChoosing}>
            {t("restore.choose")}
          </button>
        )}
        {s.readIssue ? (
          <button type="button" className={`${COMPACT_BUTTON} text-accent`} disabled={s.retrying} onClick={() => void s.reload()}>
            {t("readIssue.reload")}
          </button>
        ) : (
          <button className={`${COMPACT_BUTTON} max-w-full`} disabled={s.busy} aria-describedby={hasWaiting ? dismissHint : undefined}
            onClick={() => void (s.items.length > 0 ? s.dismiss() : s.clearFailed())}>
            {t(hasWaiting ? "restore.dismissWaiting" : "restore.dismiss")}
          </button>
        )}
      </div>
      {hasWaiting && <p id={dismissHint} className="mt-0.5 pl-5 text-subtle">{t("restore.dismissWaitingHint")}</p>}
    </div>
  );
}

/** The sidebar's notice (top of the sidebar). The card is the only form now; `compact` stays for the mount. */
export function RestoreBanner(_props: { compact?: boolean }) {
  const state = useRestoreState();
  if (!state) return null;
  return <RestoreCard state={state} className="mx-2 mt-2 rounded-lg bg-surface-2/70 px-2.5 py-2" />;
}

/** Title-bar chip while the sidebar is collapsed: 「↺ 恢复 4」, opening the same card below it. */
export function RestoreChip({ compact = false }: { compact?: boolean }) {
  const win = useOwnerWindow();
  const { t } = useI18n();
  const state = useRestoreState();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const shown = open && !!state;
  useTrackOverlay(shown);
  useEffect(() => {
    if (!shown) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    win.document.addEventListener("mousedown", onDown);
    win.document.addEventListener("keydown", onKey);
    return () => {
      win.document.removeEventListener("mousedown", onDown);
      win.document.removeEventListener("keydown", onKey);
    };
  }, [shown]);
  if (!state) return null;
  const count = state.onlyWaiting ? state.waiting.length : state.manual.length || state.failed.length;
  const onlyFailures = state.failed.length > 0 && state.items.length === 0;
  const chip = state.readIssue?.code
    ? withCode(t, t("restore.readChip"), state.readIssue.code)
    : state.readIssue ? (compact ? null : t("restore.readChip"))
    : compact ? count : t(state.onlyWaiting ? "restore.waitingChip" : "restore.chip", { count });
  return (
    <div ref={ref} className="relative shrink-0 [app-region:no-drag]">
      <button
        onClick={() => setOpen(!open)}
        data-tip={state.message}
        aria-label={state.message}
        aria-expanded={shown}
        aria-haspopup="dialog"
        className={`flex h-6 items-center gap-1 rounded-md px-1.5 text-xs hover:bg-surface-2 hover:text-foreground ${shown ? "bg-surface-2 text-foreground" : onlyFailures ? "text-danger" : "text-muted"}`}
      >
        <Icon name={state.onlyWaiting ? "pending" : "retry"} className="shrink-0" />
        {/* compact (a narrow window bar): the count alone; the full message stays in the tooltip and label. */}
        {chip}
      </button>
      {shown && (
        <div role="dialog" aria-label={state.message} className="float absolute top-full left-0 z-[160] mt-1 w-72 p-2.5">
          <RestoreCard state={state} className="" />
        </div>
      )}
    </div>
  );
}

// 「上次异常关机前有 N 个智能体在线」: after a power loss / crash cutex lists the agents whose runtime
// was online (cutex runtime-restore-candidates). Non-blocking notice for the shown host: 全部恢复 /
// 选择 (tick which) / 忽略 (dismiss on cutex). Restoring = the ordinary 上线 per agent, one after
// another, with failures listed per agent. Nothing starts without the owner's click.
// One place only (UI review #11): a small card at the top of the sidebar (`RestoreBanner`, mounted by
// the Sidebar); while the sidebar is collapsed, a title-bar chip (`RestoreChip`) opens the same card
// as a popover. Full-window pages (设置) show neither.
import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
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

const COMPACT_BUTTON = "shrink-0 rounded px-1.5 py-0.5 text-muted hover:bg-hover hover:text-foreground disabled:opacity-50";

type RestoreState = NonNullable<ReturnType<typeof useRestoreState>>;

/** The shown host's restore candidates and the actions on them; null when there is nothing to show. */
function useRestoreState() {
  const { t } = useI18n();
  const supported = useApp((s) => s.features.has(RUNTIME_RESTORE_FEATURE));
  const host = useApp((s) => s.hosts?.active ?? "local");
  const context = useRef({ host, supported });
  if (context.current.host !== host || context.current.supported !== supported) context.current = { host, supported };
  const scope = context.current;
  const mounted = useRef(false);
  const current = () => mounted.current && context.current === scope;
  const sessionAction = useApp((s) => s.sessionAction);
  const [data, setData] = useState<RestoreCandidates | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState<RestoreOutcome[]>([]);

  const load = () =>
    apiFor(host)
      .restoreCandidates()
      .then((d) => { if (current()) setData(d); })
      .catch(() => { if (current()) setData(null); });
  useEffect(() => {
    mounted.current = true;
    setData(null);
    setChoosing(false);
    setFailed([]);
    setProgress(null);
    if (supported) void load();
    return () => { mounted.current = false; };
  }, [supported, host]); // eslint-disable-line react-hooks/exhaustive-deps -- reload per host

  const items = data?.items ?? [];
  if (!supported || (items.length === 0 && failed.length === 0)) return null;

  const restore = async (ids: Set<string>) => {
    const list = chosenCandidates(items, ids);
    if (list.length === 0) return;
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
    setProgress(null);
    setFailed(outcomes.filter((o) => o.error !== null));
    await load();
  };
  const dismiss = async () => {
    setFailed([]);
    setChoosing(false);
    const r = await apiFor(host).dismissRestoreCandidates().catch(() => null);
    if (!current()) return;
    if (r?.ok) setData(null);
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
    setChosen(new Set(items.map((i) => i.cutexSessionId)));
    setChoosing((v) => !v);
  };
  const busy = progress !== null;
  const message = busy
    ? t("restore.running", { done: progress.done, total: progress.total })
    : items.length > 0
      ? t(onlyBootFailures(items) ? "restore.promptBoot" : data?.reason === "host_rebooted" ? "restore.promptReboot" : "restore.prompt", { count: items.length })
      : t("restore.failedSummary", { count: failed.length });
  return { items, failed, choosing, chosen, busy, message, restore, dismiss, toggle, startChoosing, clearFailed: () => setFailed([]) };
}

/** Why cutex could not start this agent at boot (r331 `autoOnlineFailure`), in one sentence; unknown codes raw. */
function FailureReason({ item }: { item: RestoreCandidate }) {
  const { t } = useI18n();
  const f = autoOnlineFailureOf(item);
  if (!f) return null;
  return <span className="block text-subtle" data-restore-reason={"code" in f ? f.code : item.autoOnlineFailure}>{"key" in f ? t(f.key) : t("restore.failure.other", { code: f.code })}</span>;
}

/** The notice's body: message, the agent ticks while choosing, failures, then the actions. */
function RestoreCard({ state: s, className }: { state: RestoreState; className: string }) {
  const { t } = useI18n();
  // Every agent that was online can be listed: avatars past the first rows mount in steps (lib/useStagger).
  const icons = useStaggeredCount(s.items.length);
  return (
    <div className={`text-xs ${className}`} role="status" data-testid="restore-banner">
      <div className="flex items-start gap-1.5">
        <RotateCcw size={13} className="mt-px shrink-0 text-subtle" />
        <span className="min-w-0 flex-1 leading-[1.45] text-foreground">{s.message}</span>
      </div>
      {s.choosing && !s.busy && (
        <div className="mt-1.5 flex flex-col gap-0.5 pl-5">
          {s.items.map((item, i) => (
            <label key={item.cutexSessionId} className="flex min-w-0 cursor-pointer items-start gap-1.5" data-tip={item.lastOnlineAt && Number.isFinite(Date.parse(item.lastOnlineAt)) ? t("restore.lastOnline", { at: new Date(item.lastOnlineAt).toLocaleString() }) : undefined}>
              <input type="checkbox" checked={s.chosen.has(item.cutexSessionId)} onChange={() => s.toggle(item.cutexSessionId)} />
              {i < icons ? <EntityIcon entity={{ kind: "agent", id: item.cutexSessionId, name: item.displayName }} /> : <span className="h-4 w-4 shrink-0" aria-hidden />}
              <span className="min-w-0"><span className="block truncate">{item.displayName}</span><FailureReason item={item} /></span>
            </label>
          ))}
        </div>
      )}
      {/* Agents cutex could not start at boot, each with why and what to do (hidden while ticking: the ticks show it). */}
      {!s.choosing && !s.busy && s.items.some((i) => autoOnlineFailureOf(i)) && (
        <ul className="mt-1.5 space-y-1 pl-5" data-testid="restore-reasons">
          {s.items.filter((i) => autoOnlineFailureOf(i)).map((item) => (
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
        {s.items.length > 0 &&
          (s.choosing && !s.busy ? (
            <button className={`${COMPACT_BUTTON} text-accent`} disabled={s.chosen.size === 0} onClick={() => void s.restore(s.chosen)}>
              {t("restore.chosen", { count: chosenCandidates(s.items, s.chosen).length })}
            </button>
          ) : (
            <button className={`${COMPACT_BUTTON} text-accent`} disabled={s.busy} onClick={() => void s.restore(new Set(s.items.map((i) => i.cutexSessionId)))}>
              {t("restore.all")}
            </button>
          ))}
        {s.items.length > 0 && (
          <button className={COMPACT_BUTTON} disabled={s.busy} aria-pressed={s.choosing} onClick={s.startChoosing}>
            {t("restore.choose")}
          </button>
        )}
        <button className={COMPACT_BUTTON} disabled={s.busy} onClick={() => void (s.items.length > 0 ? s.dismiss() : s.clearFailed())}>
          {t("restore.dismiss")}
        </button>
      </div>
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
  const count = state.items.length || state.failed.length;
  const onlyFailures = state.failed.length > 0 && state.items.length === 0;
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
        <RotateCcw size={13} className="shrink-0" />
        {/* compact (a narrow window bar): the count alone; the full message stays in the tooltip and label. */}
        {compact ? count : t("restore.chip", { count })}
      </button>
      {shown && (
        <div role="dialog" aria-label={state.message} className="float absolute top-full left-0 z-[160] mt-1 w-72 p-2.5">
          <RestoreCard state={state} className="" />
        </div>
      )}
    </div>
  );
}

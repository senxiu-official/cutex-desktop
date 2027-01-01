// 后台操作 (owner 2026-11-05): the tray's button for what this desktop asked cutex to do in bulk (lib/backgroundOperations).
// Shown only while something runs or a failure is unread: a spinner and 「3/12」 over everything running, a red dot for
// a failure. It opens a floating panel (components/AnchoredPanel) with the running and recent operations, newest first:
// title, host, progress; per agent its state and why it failed, with 重试 (one, or all failed of an operation). Closing
// the dialog that started an operation does not lose it. Only operations started here are listed: cutex has no list of
// its own operations yet, so those started elsewhere (another desktop, the CLI, an agent) need a cutex API first.
// State surfaces WP-D4 (S8 / L6): a waiting item has 结束跟进 (one click with 撤销; it stops waiting, nothing is
// withdrawn) and a hover with its deadline; past the deadline, or after a restart, it reads 结果未确认; every finished
// item has its own 清除.
// An item about one agent names its project (or 独立) and has 打开 (owner 2026-12-29); skips that only say an archived
// agent cannot move now are summed up in one grey line (「跳过 4 个已归档（模型已不可用）」) that unfolds on a click.
import { useEffect, useRef, useState, type RefObject } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { Activity, LoaderCircle } from "lucide-react";
import { useI18n, type MessageKey } from "../i18n";
import { traySide } from "../lib/anchoredPanel";
import {
  acknowledgeOperations,
  canStopWaiting,
  clearFinishedOperations,
  clearOperationItem,
  itemNeedsLook,
  itemRunning,
  operationItem,
  operationRunning,
  operationsSummary,
  stopWaitingItem,
  updateOperationItem,
  useBackgroundOperations,
  type BackgroundOperation,
  type OperationItem,
} from "../lib/backgroundOperations";
import { useApp } from "../store";
import { agentMaybeUnread, agentPlace, openOperationAgent } from "../lib/operationAgent";
import { deferWithUndo } from "../lib/undoToast";
import { AnchoredPanel } from "./AnchoredPanel";
import { FloatHead } from "./MenuParts";

const failed = itemNeedsLook;

/** `foot`: in the sidebar's foot while the tray is not fixed (owner 2026-12-14), drawn like the foot's icons. */
export function BackgroundOperations({ foot = false }: { foot?: boolean } = {}) {
  const { t } = useI18n();
  const operations = useBackgroundOperations((s) => s.operations);
  const summary = operationsSummary(operations);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (!summary.running && !summary.unreadFailure && !open) return null;
  const progress = t("operations.progress", { done: summary.done, total: summary.total });
  const label = summary.running ? `${t("operations.title")} · ${progress}` : summary.unreadFailure ? t("operations.failedTitle") : t("operations.title");
  return (
    <>
      <button
        ref={trigger}
        type="button"
        data-tray-item={foot ? undefined : ""}
        data-tray-operations={foot ? undefined : ""}
        data-sidebar-foot-item={foot ? "operations" : undefined}
        data-failed={summary.unreadFailure ? "" : undefined}
        className={foot ? `press-icon relative flex shrink-0 items-center gap-1 rounded p-1.5 hover:bg-surface-2 hover:text-foreground ${open ? "bg-surface-2" : ""}` : "tray-operations"}
        data-tip={label}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {summary.running ? (
          <>
            <LoaderCircle size={foot ? 14 : 15} strokeWidth={1.75} className="animate-spin motion-reduce:animate-none" aria-hidden />
            <span data-operations-progress="" className="text-caption tabular-nums">
              {summary.done}/{summary.total}
            </span>
          </>
        ) : (
          <Activity size={foot ? 14 : 16} strokeWidth={1.75} aria-hidden />
        )}
        {summary.unreadFailure && <span data-operation-failure="" className="tray-operations-dot" />}
      </button>
      {open && <OperationsList anchor={trigger} onClose={() => setOpen(false)} />}
    </>
  );
}

export function OperationsList({ anchor, onClose }: { anchor: RefObject<HTMLElement | null>; onClose(): void }) {
  const { t } = useI18n();
  const operations = useBackgroundOperations((s) => s.operations);
  // Seen: a failure shown here (also one arriving while the panel is open) no longer marks the button.
  useEffect(() => {
    const unread = operations.filter((op) => op.unreadFailure).map((op) => op.id);
    if (unread.length) acknowledgeOperations(unread);
  }, [operations]);
  const finished = operations.some((op) => !operationRunning(op));
  return (
    <AnchoredPanel anchor={anchor} side={traySide(anchor.current)} label={t("operations.title")} onClose={onClose} className="w-96" data-operations-list="">
      <FloatHead title={t("operations.title")} right={finished && (
        <button type="button" onClick={clearFinishedOperations} className="h-6 rounded-ctl px-1.5 text-meta text-muted hover:bg-hover hover:text-foreground">
          {t("operations.clear")}
        </button>
      )} />
      <div className="min-h-0 overflow-y-auto px-1.5 pb-1.5">
        {!operations.length && <p className="px-1.5 py-3 text-meta text-muted">{t("operations.empty")}</p>}
        {operations.map((op) => (
          <Operation key={op.id} op={op} />
        ))}
      </div>
      <p className="shrink-0 border-t border-border px-3 py-2 text-caption/[inherit] text-subtle">{t("operations.scopeNote")}</p>
    </AnchoredPanel>
  );
}

function Operation({ op }: { op: BackgroundOperation }) {
  const { t } = useI18n();
  const hosts = useApp((s) => s.hosts);
  const busy = operationRunning(op);
  const done = op.items.filter((item) => !itemRunning(item)).length;
  const failures = op.items.filter(failed);
  const retryable = failures.filter((item) => item.retry);
  // Running and failed operations show their agents; one that went fine folds to its title line.
  const [unfolded, setUnfolded] = useState<boolean | null>(null);
  const showItems = unfolded ?? (busy || failures.length > 0);
  const multiHost = (hosts?.hosts.length ?? 0) > 1;
  const host = multiHost ? (hosts?.hosts.find((h) => h.id === op.hostId)?.label ?? op.hostId) : null;
  const title = t(op.titleKey, op.titleVars);
  const time = new Date(op.startedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  // Unconfirmed and ended follow-up items are neither failed nor done: the operation says its outcome is unconfirmed.
  const failedNow = failures.filter((item) => item.state !== "unconfirmed");
  const unsettled = op.items.some((item) => item.state === "unconfirmed" || item.state === "trackingStopped");
  const status = busy ? `${done}/${op.items.length}` : failedNow.length ? t("operations.failedCount", { n: failedNow.length }) : unsettled ? t("operations.state.unconfirmed") : t("operations.allDone");
  const unconfirmedTone = op.items.some((item) => item.state === "unconfirmed") ? "text-warn-text" : "text-muted";
  const listed = op.items.filter((item) => item.name);
  const rows = rowsOf(listed);
  // An item may name an archived agent the host has not listed yet: read them while its rows are shown.
  const unread = useApp((s) => listed.some((item) => !!item.agentId && agentMaybeUnread(s, op.hostId, item.agentId)));
  useEffect(() => { if (showItems && unread) void useApp.getState().ensureArchived(op.hostId); }, [showItems, unread, op.hostId]);
  return (
    <section data-background-operation={op.id} data-busy={busy ? "" : undefined} className="rounded-ctl px-1.5 py-1.5 [&+&]:mt-0.5">
      <button
        type="button"
        data-panel-row=""
        aria-expanded={listed.length ? showItems : undefined}
        disabled={!listed.length}
        onClick={() => setUnfolded(!showItems)}
        data-tip={listed.length ? t(showItems ? "operations.less" : "operations.more") : undefined}
        className="-mx-1.5 flex w-[calc(100%+0.75rem)] min-w-0 items-center gap-2 rounded-ctl px-1.5 py-1 text-left hover:bg-hover disabled:hover:bg-transparent"
      >
        <span className={`flex size-4 shrink-0 items-center justify-center ${busy ? "text-accent" : failedNow.length ? "text-danger" : unsettled ? unconfirmedTone : "text-ok-text"}`}>
          {busy ? <Icon name="loading" className="animate-spin motion-reduce:animate-none" /> : failedNow.length ? <Icon name="error" /> : unsettled ? <Icon name="stopped" /> : <Icon name="checked" />}
        </span>
        <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
        <span className={`shrink-0 text-meta tabular-nums ${busy ? "text-muted" : failedNow.length ? "text-danger" : unsettled ? unconfirmedTone : "text-muted"}`}>{status}</span>
        {listed.length > 0 && (showItems ? <Icon name="expand" className="shrink-0 text-subtle" /> : <Icon name="collapsed" className="shrink-0 text-subtle" />)}
      </button>
      <div className="flex min-w-0 items-center gap-1.5 pl-6 text-caption/[inherit] text-subtle">
        <span className="tabular-nums">{time}</span>
        {host && <span className="truncate">· {host}</span>}
      </div>
      {busy && op.items.length > 1 && (
        <div className="mt-1.5 ml-6 h-0.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
          <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${Math.round((done / op.items.length) * 100)}%` }} />
        </div>
      )}
      {!listed.length && failures.map((item) => <p key={item.key} className="mt-1 pl-6 text-meta break-words text-danger">{item.detail}</p>)}
      {showItems && listed.length > 0 && (
        <ul className="mt-1 pl-6">
          {rows.map((row) => row.kind === "item"
            ? <Result key={row.item.key} item={row.item} op={op} busy={busy} />
            : <SkipFold key={row.fold} label={t(row.fold, { n: row.items.length })} items={row.items} op={op} busy={busy} />)}
        </ul>
      )}
      {showItems && retryable.length > 1 && !busy && (
        <button type="button" onClick={() => retryable.forEach((item) => retry(op, item))} className="mt-1 ml-6 flex h-6 items-center gap-1 rounded-ctl px-1.5 text-meta text-accent hover:bg-accent-soft">
          <Icon name="retry" size="xs" />
          {t("operations.retryFailed")}
        </button>
      )}
    </section>
  );
}

function retry(op: BackgroundOperation, item: OperationItem) {
  const run = operationItem({ operationId: op.id, key: item.key })?.retry;
  if (!run) return;
  updateOperationItem({ operationId: op.id, key: item.key }, { retry: undefined });
  void Promise.resolve()
    .then(run)
    .catch(() => {
      /* the call's receipt records its error */
    });
}

/** A skip summed up in its fold's line (only skips: a failure always shows on its own row). */
const folded = (item: OperationItem): item is OperationItem & { fold: MessageKey } => item.state === "skipped" && !!item.fold;
type ResultRow = { kind: "item"; item: OperationItem } | { kind: "fold"; fold: MessageKey; items: OperationItem[] };
/** The operation's rows in its own order; a fold's line stands where its first skip was. */
function rowsOf(items: readonly OperationItem[]): ResultRow[] {
  const rows: ResultRow[] = [];
  const folds = new Map<MessageKey, OperationItem[]>();
  for (const item of items) {
    if (!folded(item)) { rows.push({ kind: "item", item }); continue; }
    const same = folds.get(item.fold);
    if (same) { same.push(item); continue; }
    const group = [item];
    folds.set(item.fold, group);
    rows.push({ kind: "fold", fold: item.fold, items: group });
  }
  return rows;
}

/** One grey line for skips of one kind; a click shows each of them. */
function SkipFold({ label, items, op, busy }: { label: string; items: OperationItem[]; op: BackgroundOperation; busy: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <li data-operation-fold="" className="min-w-0 py-0.5 text-meta">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} data-tip={t(open ? "operations.less" : "operations.more")}
        className="-mx-1.5 flex min-h-7 w-[calc(100%+0.75rem)] min-w-0 items-center gap-1 rounded-ctl px-1.5 text-left text-muted hover:bg-hover hover:text-foreground">
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <Icon name={open ? "expand" : "collapsed"} className="shrink-0 text-subtle" />
      </button>
      {open && (
        <ul className="pl-3">
          {items.map((item) => (
            <Result key={item.key} item={item} op={op} busy={busy} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** Where the item's agent belongs: its project, or 独立; nothing while the host's lists do not have it. */
function AgentPlace({ hostId, agentId }: { hostId: string; agentId: string }) {
  const { t } = useI18n();
  const place = useApp((s) => agentPlace(s, hostId, agentId));
  if (place === null) return null;
  return <span data-operation-place={place || "independent"} className="min-w-0 max-w-[40%] shrink truncate text-subtle">{place || t("operations.independent")}</span>;
}

const STATE_TONE: Partial<Record<OperationItem["state"], string>> = { failed: "text-danger", uncertain: "text-danger", unconfirmed: "text-warn-text", done: "text-ok-text" };

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** The hover of an item's state: its deadline while it waits, why it is unconfirmed, what 结束跟进 left behind. */
function stateTip(item: OperationItem, op: BackgroundOperation, t: ReturnType<typeof useI18n>["t"]): string | undefined {
  const deadline = item.deadline ?? op.deadline;
  if (itemRunning(item)) return t("operations.waitingTip", { time: clock(deadline) });
  if (item.state === "unconfirmed") return item.unconfirmedBy === "restart" ? t("operations.unconfirmed.restartTip") : t("operations.unconfirmed.deadlineTip", { time: clock(deadline) });
  if (item.state === "trackingStopped") return t("operations.trackingStoppedTip");
  return undefined;
}

const ROW_BUTTON = "h-6 shrink-0 rounded-ctl px-1.5";

function Result({ item, op, busy }: { item: OperationItem; op: BackgroundOperation; busy: boolean }) {
  const { t } = useI18n();
  const target = { operationId: op.id, key: item.key };
  // 结束跟进 waiting for its toast to go: the button is gone meanwhile (撤销 brings it back).
  const [ending, setEnding] = useState(false);
  // owner 2026-12-05 (「二次确认太过分」): one click, 撤销 in the toast. Ending follow-up is final, so it is only written
  // when the toast goes; stopWaitingItem does nothing to an item that settled meanwhile (its real result stays).
  const endFollowUp = () => {
    setEnding(true);
    deferWithUndo(t("undoToast.endedFollowUp"), () => stopWaitingItem(target), () => setEnding(false));
  };
  return (
    <li data-operation-item={item.state} className="flex min-h-7 min-w-0 items-center gap-2 py-0.5 text-meta">
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate">{item.name}</span>
          {item.agentId && <AgentPlace hostId={op.hostId} agentId={item.agentId} />}
          <span className={`flex shrink-0 items-center gap-1 ${STATE_TONE[item.state] ?? "text-muted"}`} data-tip={stateTip(item, op, t)}>
            {itemRunning(item) && item.state === "running" && <Icon name="loading" size="xs" className="animate-spin motion-reduce:animate-none" />}
            {t(`operations.state.${item.state}` as MessageKey)}
          </span>
        </span>
        {item.detail && (
          <span className="block truncate text-caption/[inherit] text-muted" data-tip={item.detailTip ? `${item.detail}\n${item.detailTip}` : item.detail}>
            {item.detail}
          </span>
        )}
      </span>
      {item.retry && (
        <button type="button" disabled={busy} onClick={() => retry(op, item)} className="h-6 shrink-0 rounded-ctl px-1.5 text-accent hover:bg-accent-soft disabled:opacity-40 disabled:hover:bg-transparent">
          {t("operations.retry")}
        </button>
      )}
      {item.agentId && !itemRunning(item) && <OpenAgent hostId={op.hostId} agentId={item.agentId} />}
      {canStopWaiting(item) && !ending && (
        <span className="shrink-0" data-tip={t("followUp.confirm")}>
          <button type="button" className={`${ROW_BUTTON} text-muted hover:bg-hover hover:text-foreground`} data-testid="operation-stop-waiting" onClick={endFollowUp}>
            {t("followUp.end")}
          </button>
        </span>
      )}
      {!itemRunning(item) && (
        <button type="button" data-operation-clear="" onClick={() => clearOperationItem(target)} aria-label={t("operations.clearItem")} data-tip={t("operations.clearItemTip")} className="flex size-6 shrink-0 items-center justify-center rounded-ctl text-subtle hover:bg-hover hover:text-foreground">
          <Icon name="close" size="xs" />
        </button>
      )}
    </li>
  );
}

/** 打开: the item's agent (an archived one opens its history); only once the host's lists have it. */
function OpenAgent({ hostId, agentId }: { hostId: string; agentId: string }) {
  const { t } = useI18n();
  const known = useApp((s) => agentPlace(s, hostId, agentId) !== null);
  // The host no longer lists it when the click came (deleted meanwhile): the button says so instead of doing nothing.
  const [missing, setMissing] = useState(false);
  if (!known) return null;
  return (
    <button type="button" data-operation-open={agentId} disabled={missing} onClick={() => void openOperationAgent(hostId, agentId).then((opened) => setMissing(!opened))}
      data-tip={t(missing ? "mention.agentUnknown" : "operations.openTip")} className={`${ROW_BUTTON} text-accent hover:bg-accent-soft disabled:opacity-40 disabled:hover:bg-transparent`}>
      {t("operations.open")}
    </button>
  );
}

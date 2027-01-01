import { isImeComposing } from "../lib/ime";
import { knownOr } from "../lib/unknownCode";
import { EntitySelect } from "./EntitySelect";
// 下线空闲的智能体 (design 031, refined owner 2026-10-25): one dialog for any scope — the entry decides the first
// (所有项目 / a project / 独立 / a folder), the dropdown changes it; it opens at once from any menu and shows the last
// listing while cutex is asked again, with 重试 when that fails (owner 2026-12-16). cutex lists every online agent of the scope; the idle time
// only pre-ticks, and the owner can tick any agent that is not blocked. Rows grouped by project (all projects),
// notes as icons (🔒 only the owner can start it again, said once under 下线; services), the never-stopped ones folded
// into 「未列入」. Then the mode (下线（可唤醒）/ 停止（不自动唤醒）) and the result with 撤销. Mounted once
// (components/Overlays); state in lib/stopIdle.
import { useEffect, useState } from "react";
import { Check, Minus } from "lucide-react";
import { Icon } from "@cutex-desktop/ui-icons";
import { ownerStartsOnly, type IdleReason } from "../../../shared/stopIdle";
import { useI18n, type MessageKey } from "../i18n";
import { formatSpan } from "../lib/delegations";
import {
  blockingReasons, closeStopIdle, confirmStopIdle, customIdleSecs, hostLabel, IDLE_PRESETS, idleCounts, presetKey, resetIdleTicks, retryStopIdle, scopeKey, setIdleThreshold, setIdleTicks, setStopIdleMode, setStopIdleScope, stopIdleScopes, toggleIdleRow, undoStopIdle, useStopIdle, type IdleRow, type StopIdleScope,
  stopIdleBlock,
} from "../lib/stopIdle";
import { featuresOf, sidebarOf, useApp } from "../store";
import { OWNER_START_LOCK_FEATURE } from "../../../shared/ownerStartLock";
import { Checkbox } from "./settings/Form";
import { btn } from "./Button";
import { ReasonButton } from "./ReasonButton";
import { useOwnerWindow } from "../lib/ownerContext";
import { EntityIcon, EntityMention } from "./EntityIcon";
import { useStaggeredCount } from "../lib/useStagger";
import { dialogPanel, dialogScrim } from "../lib/dialogShell";

/** An idle / skip reason in words; one a newer cutex sent without words here keeps its code (「其他原因（code）」). */
const reasonWords = (t: (key: MessageKey) => string, reason: IdleReason) => knownOr(t, "stopIdle.reason", reason, "stopIdle.reason.other");
/** The two modes' words: hosts with the 主人启动锁 (either mode may be woken again) and older ones (r339). */
const MODE_WORDS = {
  lock: { wakeable: { label: "stopIdle.mode.wakeableLock", hint: "stopIdle.mode.wakeableLockHint" }, stopped: { label: "stopIdle.mode.stoppedLock", hint: "stopIdle.mode.stoppedLockHint" } },
  legacy: { wakeable: { label: "stopIdle.mode.wakeable", hint: "stopIdle.mode.wakeableHint" }, stopped: { label: "stopIdle.mode.stopped", hint: "stopIdle.mode.stoppedHint" } },
} as const satisfies Record<"lock" | "legacy", Record<"wakeable" | "stopped", { label: MessageKey; hint: MessageKey }>>;
/** Notes: shown as icons, not as reasons. */
const NOTES: ReadonlySet<IdleReason> = new Set<IdleReason>(["ownerStartOnly", "ownsServices"]);

function Row({ row, checked, under, icon }: { row: IdleRow; checked: boolean; under: boolean; icon: boolean }) {
  const { t } = useI18n();
  const idle = row.idleSecs === null ? t("stopIdle.idleUnknown") : t("stopIdle.idleFor", { t: formatSpan(row.idleSecs) });
  const cautions = row.reasons.filter((reason) => !NOTES.has(reason));
  const name = row.name ?? row.cutexSessionId;
  // 主人启动锁, or an older backend's `ownerStartOnly` note (its words say 旧版后端).
  const startOnly = ownerStartsOnly(row);
  const lockWords = startOnly === "locked" ? t("stopIdle.locked") : t("stopIdle.reason.ownerStartOnly");
  return (
    <li data-testid="stop-idle-row" data-verdict={row.verdict} data-under={under ? "" : undefined}>
      <label className="flex cursor-pointer items-center gap-2 rounded-md py-1 pr-1 pl-6 hover:bg-surface-2">
        <Checkbox checked={checked} onChange={() => toggleIdleRow(row.cutexSessionId)} label={name} />
        {icon ? <EntityIcon entity={{ kind: "agent", id: row.cutexSessionId, name }} /> : <span className="h-4 w-4 shrink-0" aria-hidden />}
        <span className={`min-w-0 truncate text-sm ${under ? "text-muted" : ""}`}>{name}</span>
        {startOnly && (
          <span data-stop-idle-lock={startOnly} title={lockWords} className="shrink-0 text-subtle">
            <Icon name="lock" size="xs" label={lockWords} />
          </span>
        )}
        {row.reasons.includes("ownsServices") && (
          <span title={t("stopIdle.reason.ownsServices")} className="shrink-0 text-subtle">
            <Icon name="service" size="xs" label={t("stopIdle.reason.ownsServices")} />
          </span>
        )}
        {cautions.length > 0 && <span className="min-w-0 truncate text-xs text-warn-text">{cautions.map((reason) => reasonWords(t, reason)).join(" · ")}</span>}
        <span className={`ml-auto shrink-0 text-xs tabular-nums ${under ? "text-subtle/70" : "text-subtle"}`}>{idle}</span>
      </label>
    </li>
  );
}

/** A project's box: all, none or some of its rows ticked; a click ticks all (or, all ticked, none). */
function GroupBox({ rows, selected, label }: { rows: IdleRow[]; selected: ReadonlySet<string>; label: string }) {
  const n = rows.filter((row) => selected.has(row.cutexSessionId)).length;
  const all = n === rows.length;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={all ? true : n > 0 ? "mixed" : false}
      aria-label={label}
      onClick={() => setIdleTicks(rows.map((row) => row.cutexSessionId), !all)}
      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${n > 0 ? "border-accent bg-accent text-on-accent" : "border-border bg-background hover:border-accent/70"}`}
    >
      {all ? <Check size={12} strokeWidth={3} /> : n > 0 ? <Minus size={12} strokeWidth={3} /> : null}
    </button>
  );
}

const chip = (on: boolean) => `rounded-md border px-2 py-0.5 text-xs disabled:opacity-50 ${on ? "border-accent bg-accent/10 text-foreground" : "border-border text-muted hover:bg-surface-2 hover:text-foreground"}`;

/** 空闲超过: 全部 (0) and the presets, or a number of minutes / hours / days of the owner's own — applied as typed. */
function ThresholdPicker({ secs, disabled, counts }: { secs: number; disabled: boolean; counts: readonly number[] | null }) {
  const { t } = useI18n();
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<"m" | "h" | "d">("m");
  const custom = customIdleSecs(amount, unit);
  const own = amount.trim() !== "" && custom === secs;
  const apply = (value: string, u: "m" | "h" | "d") => {
    const next = customIdleSecs(value, u);
    if (next !== null) setIdleThreshold(next);
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label={t("stopIdle.thresholdLabel")} data-testid="stop-idle-threshold">
      <span className="w-14 shrink-0 text-xs text-muted">{t("stopIdle.thresholdLabel")}</span>
      {IDLE_PRESETS.map((p) => (
        <button
          key={p}
          type="button"
          disabled={disabled}
          className={chip(!own && secs === p)}
          aria-pressed={!own && secs === p}
          onClick={() => {
            setAmount("");
            setIdleThreshold(p);
          }}
        >
          {t(presetKey(p))}
          {counts && <span className="ml-1 text-subtle tabular-nums" data-testid="stop-idle-preset-count">{counts[IDLE_PRESETS.indexOf(p)]}</span>}
        </button>
      ))}
      <span className={`flex items-center overflow-hidden rounded-md border ${own ? "border-accent" : "border-border"}`}>
        <input
          value={amount}
          inputMode="numeric"
          disabled={disabled}
          placeholder={t("stopIdle.custom")}
          aria-label={t("stopIdle.custom")}
          data-testid="stop-idle-custom"
          onChange={(e) => {
            setAmount(e.target.value);
            apply(e.target.value, unit);
          }}
          onKeyDown={(e) => !isImeComposing(e) && e.key === "Enter" && apply(amount, unit)}
          className="w-16 bg-surface px-1.5 py-0.5 text-right text-xs outline-none"
        />
        <select
          value={unit}
          disabled={disabled}
          onChange={(e) => {
            const u = e.target.value as "m" | "h" | "d";
            setUnit(u);
            apply(amount, u);
          }}
          aria-label={t("stopIdle.customUnit")}
          className="border-l border-border bg-surface-2 px-1 py-0.5 text-xs"
        >
          <option value="m">{t("stopIdle.unit.m")}</option>
          <option value="h">{t("stopIdle.unit.h")}</option>
          <option value="d">{t("stopIdle.unit.d")}</option>
        </select>
      </span>
    </div>
  );
}

/** 范围: 所有项目 / each project / 独立 — where the dialog was opened from is the first choice. */
function ScopePicker({ disabled }: { disabled: boolean }) {
  const { t } = useI18n();
  const scope = useStopIdle((s) => s.scope);
  const offered = useStopIdle((s) => s.offered);
  const projects = useApp((app) => (scope ? sidebarOf(app, scope.hostId)?.projects?.projects : undefined));
  if (!scope) return null;
  // This host's 所有项目 / projects / 独立, with the entry's folder (on each of its hosts) after 所有项目.
  const key = (s: StopIdleScope) => `${s.hostId}|${scopeKey(s)}`;
  const own = stopIdleScopes(scope.hostId, projects ?? [], t);
  const scopes = [own[0]!, ...[...offered, scope].filter((s, i, all) => ![...own, ...all.slice(0, i)].some((o) => key(o) === key(s))), ...own.slice(1)];
  return (
    <div className="mt-3 flex items-center gap-1.5">
      <span className="w-14 shrink-0 text-xs text-muted">{t("stopIdle.scopeLabel")}</span>
      <EntitySelect
        value={key(scope)}
        disabled={disabled}
        label={t("stopIdle.scopeLabel")}
        testId="stop-idle-scope"
        onChange={(value) => {
          const next = scopes.find((s) => key(s) === value);
          if (next) setStopIdleScope(next);
        }}
        className="flex w-56 max-w-[16rem] items-center justify-between gap-2 rounded-md border border-border bg-surface px-1.5 py-0.5 text-xs"
        options={scopes.map((s) => ({ value: key(s), label: s.label, entity: s.projectId ? { kind: "project" as const, id: s.projectId, hostId: s.hostId } : null }))}
      />
    </div>
  );
}

/** Renders nothing (and needs no providers) until opened. */
const IDLE_BLOCK = { noneOnline: "stopIdle.noneOnline", none: "stopIdle.none", pickFirst: "stopIdle.pickFirst" } as const satisfies Record<NonNullable<ReturnType<typeof stopIdleBlock>>, MessageKey>;

export function StopIdleDialog() {
  const open = useStopIdle((s) => s.open);
  return open ? <OpenStopIdleDialog /> : null;
}

function OpenStopIdleDialog() {
  const win = useOwnerWindow();
  const { t } = useI18n();
  const s = useStopIdle();
  const projects = useApp((app) => (s.scope ? sidebarOf(app, s.scope.hostId)?.projects?.projects : undefined));
  // A host with the 主人启动锁 (runtime-owner-start-lock): either mode lets cutex start an unlocked agent again for new
  // work (cutex docs/stop-idle-agents.md), so the modes say that and point at the lock; older hosts keep their words.
  const lockAware = useApp((app) => (s.scope ? featuresOf(app, s.scope.hostId).has(OWNER_START_LOCK_FEATURE) : false));
  useEffect(() => {
    if (!s.open) return;
    const onKey = (e: KeyboardEvent) => !isImeComposing(e) && (e.key === "Escape" && s.phase !== "stopping" && closeStopIdle());
    win.addEventListener("keydown", onKey);
    return () => win.removeEventListener("keydown", onKey);
  }, [s.open, s.phase]);
  // Hundreds of idle agents: avatars past the first rows mount in steps (lib/useStagger).
  const icons = useStaggeredCount(s.rows.length);
  if (!s.open || !s.scope) return null;
  const projectName = (id: string | null) => (id ? (projects?.find((p) => p.project_id === id)?.presentation.display_name || id) : t("stopIdle.scope.independent"));
  const listed = s.rows.filter((row) => row.selectable);
  const blocked = s.rows.filter((row) => !row.selectable);
  // All projects: a group per project (the sidebar's order), 独立 last; one project or 独立: no headers.
  const byProject = !s.scope.projectId && !s.scope.independent;
  const order = (id: string | null) => (id === null ? Number.MAX_SAFE_INTEGER : (projects?.findIndex((p) => p.project_id === id) ?? -1) + 1 || Number.MAX_SAFE_INTEGER - 1);
  const groups = byProject
    ? [...new Set(listed.map((row) => row.projectId))].sort((a, b) => order(a) - order(b)).map((id) => ({ id, rows: listed.filter((row) => row.projectId === id) }))
    : [{ id: null as string | null, rows: listed }];
  const rowOrder = new Map(groups.flatMap((group) => group.rows).map((row, i) => [row.cutexSessionId, i]));
  const chosen = listed.filter((row) => s.selected.has(row.cutexSessionId));
  const count = chosen.length;
  // Why 下线 cannot act: as the list says when it is empty; 「先勾选」 only when there is something to tick (review P1-7).
  const idleBlock = stopIdleBlock(listed.length, blocked.length, count);
  const startOnly = chosen.filter((row) => ownerStartsOnly(row) !== null).length;
  const skippedBy = new Map<IdleReason, number>();
  for (const row of blocked) {
    const reason = blockingReasons(row)[0] ?? row.reasons[0];
    if (reason) skippedBy.set(reason, (skippedBy.get(reason) ?? 0) + 1);
  }
  const under = (row: IdleRow) => s.minIdleSecs > 0 && (row.idleSecs === null || row.idleSecs < s.minIdleSecs);
  const done = s.phase === "done";
  const stopped = s.results.filter((r) => r.result === "stopped");
  const skipped = s.results.filter((r) => r.result === "skipped");
  const failed = s.results.filter((r) => r.result === "failed");
  const nameOf = (id: string) => s.rows.find((row) => row.cutexSessionId === id)?.name ?? id;
  const busy = s.phase === "stopping";
  const counts = s.phase === "review" ? idleCounts(listed.filter((row) => row.preselect), IDLE_PRESETS) : null;
  return (
    <div {...dialogScrim({ onDismiss: () => void (!busy && closeStopIdle()) })}>
      <div role="dialog" aria-modal="true" aria-label={t("stopIdle.title")} className={dialogPanel({ width: "lg", scroll: false, className: "flex flex-col overflow-hidden p-4" })} data-testid="stop-idle-dialog">
        <div className="flex shrink-0 items-center gap-2">
          <Icon name="power" size="md" className="shrink-0 text-muted" />
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">
            {t("stopIdle.title")} · <span className="font-normal text-muted">{hostLabel(s.scope.hostId)}</span>
          </h2>
          {s.refreshing && (
            <span className="flex shrink-0 items-center gap-1 text-xs text-subtle" data-testid="stop-idle-refreshing">
              <Icon name="loading" size="xs" className="animate-spin" />
              {t("stopIdle.refreshing")}
            </span>
          )}
        </div>
        {/* The middle scrolls as one (review 0882669d9 P1): in a short window the list keeps a minimum height — a few
            rows always show — and the pickers, the notes and the list scroll together; the buttons stay at the bottom. */}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto" data-testid="stop-idle-body">
        {!done && <ScopePicker disabled={busy} />}
        {!done && <ThresholdPicker secs={s.minIdleSecs} disabled={busy} counts={counts} />}
        {!done && <p className="mt-1 pl-[3.875rem] text-xs text-subtle">{t("stopIdle.thresholdHint")}</p>}
        <div className="mt-2 min-h-[11rem] flex-1 overflow-y-auto border-y border-border" data-testid="stop-idle-list">
          {s.phase === "loading" && (
            <p className="flex items-center gap-2 px-1 py-4 text-sm text-muted">
              <Icon name="loading" className="animate-spin" />
              {t("stopIdle.loading")}
            </p>
          )}
          {s.phase === "error" && (
            <div className="flex items-center gap-2 px-1 py-3" data-testid="stop-idle-error">
              <p className="min-w-0 flex-1 text-sm text-danger">{t("stopIdle.failed", { error: s.error ?? "" })}</p>
              {s.scope && s.results.length === 0 && (
                <button type="button" onClick={retryStopIdle} className={btn({ size: "sm" })} data-testid="stop-idle-retry">
                  <Icon name="retry" size="xs" />
                  {t("stopIdle.retry")}
                </button>
              )}
            </div>
          )}
          {s.refreshError && (s.phase === "review" || busy) && (
            <div className="flex items-center gap-2 border-b border-border bg-warn/10 px-1 py-1.5 text-xs text-warn-text" data-testid="stop-idle-refresh-error">
              <span className="min-w-0 flex-1">{t("stopIdle.refreshFailed", { error: s.refreshError })}</span>
              <button type="button" disabled={busy} onClick={retryStopIdle} className="flex shrink-0 items-center gap-1 text-accent hover:underline">
                <Icon name="retry" size="xs" />
                {t("stopIdle.retry")}
              </button>
            </div>
          )}
          {(s.phase === "review" || busy) && (
            <>
              {listed.length > 0 && (
                <div className="sticky top-0 z-[2] flex h-7 items-center gap-3 border-b border-border bg-surface px-1 text-xs text-muted" data-testid="stop-idle-bar">
                  <span>{t("stopIdle.ticked", { n: count, total: listed.length })}</span>
                  <button type="button" disabled={busy} className="text-accent hover:underline" onClick={() => setIdleTicks(listed.map((row) => row.cutexSessionId), true)}>
                    {t("stopIdle.all")}
                  </button>
                  <button type="button" disabled={busy} className="text-accent hover:underline" onClick={() => setIdleTicks(listed.map((row) => row.cutexSessionId), false)}>
                    {t("stopIdle.noneTicked")}
                  </button>
                  <button type="button" disabled={busy} className="text-accent hover:underline" onClick={resetIdleTicks}>
                    {t("stopIdle.retick")}
                  </button>
                </div>
              )}
              {/* No online agent at all, or online ones that cannot be taken offline now (their reasons below). */}
              {listed.length === 0 && <p className="px-1 py-3 text-sm text-muted" data-testid="stop-idle-empty" data-empty={blocked.length ? "blocked" : "noneOnline"}>{t(blocked.length ? "stopIdle.none" : "stopIdle.noneOnline")}</p>}
              {groups.map((group) => (
                <section key={group.id ?? "-"} data-testid="stop-idle-group" data-project={group.id ?? ""}>
                  {byProject && (
                    <h3 className="sticky top-7 z-[1] flex items-center gap-2 bg-surface-2 px-1 py-1 text-xs font-semibold">
                      <GroupBox rows={group.rows} selected={s.selected} label={projectName(group.id)} />
                      {group.id && s.scope && <EntityIcon entity={{ kind: "project", id: group.id, hostId: s.scope.hostId }} />}
                      <span className="min-w-0 truncate">{projectName(group.id)}</span>
                      <span className="ml-auto font-normal text-muted tabular-nums">
                        {group.rows.filter((row) => s.selected.has(row.cutexSessionId)).length} / {group.rows.length}
                      </span>
                    </h3>
                  )}
                  <ul>
                    {group.rows.map((row) => (
                      <Row key={row.cutexSessionId} row={row} checked={s.selected.has(row.cutexSessionId)} under={under(row)} icon={(rowOrder.get(row.cutexSessionId) ?? 0) < icons} />
                    ))}
                  </ul>
                </section>
              ))}
              {blocked.length > 0 && (
                <details className="px-1 py-2 text-xs text-muted" data-testid="stop-idle-skipped">
                  <summary className="cursor-pointer">
                    {t("stopIdle.notListed", { n: blocked.length })}
                    {[...skippedBy].map(([reason, n]) => `${reasonWords(t, reason)} ${n}`).join(" · ")}
                  </summary>
                  <ul className="mt-1 space-y-0.5 pl-4">
                    {blocked.map((row) => (
                      <li key={row.cutexSessionId}>
                        <EntityMention entity={{ kind: "agent", id: row.cutexSessionId, name: row.name ?? row.cutexSessionId }}>{row.name ?? row.cutexSessionId}</EntityMention>
                        <span className="text-subtle">
                          {/* The project with its icon (docs/ui/identity.md B4); 无项目 stays words. */}
                          {byProject && <> · {row.projectId && s.scope ? <EntityMention plain entity={{ kind: "project", id: row.projectId, hostId: s.scope.hostId }}>{projectName(row.projectId)}</EntityMention> : projectName(row.projectId)}</>} · {blockingReasons(row).map((x) => reasonWords(t, x)).join("、")}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
          {done && (
            <div className="px-1 py-2 text-sm" data-testid="stop-idle-result">
              <p>{t(s.mode === "stopped" ? "stopIdle.doneStopped" : "stopIdle.done", { n: stopped.length })}</p>
              {skipped.length > 0 && (
                <ul className="mt-1 text-xs text-muted">
                  <li>{t("stopIdle.skipped", { n: skipped.length })}</li>
                  {skipped.map((r) => (
                    <li key={r.cutexSessionId} className="pl-3">
                      {nameOf(r.cutexSessionId)} <span className="text-subtle">· {(r.reasons ?? []).map((x) => reasonWords(t, x)).join("、")}</span>
                    </li>
                  ))}
                </ul>
              )}
              {failed.length > 0 && <p className="mt-1 text-xs text-danger">{t("stopIdle.failedSome", { n: failed.length, error: failed.map((r) => `${nameOf(r.cutexSessionId)}: ${r.error ?? ""}`).join("; ") })}</p>}
              {s.undone !== null && <p className="mt-1 text-xs text-muted">{t("stopIdle.undone", { n: s.undone })}</p>}
            </div>
          )}
        </div>
        {(s.phase === "review" || busy) && (
          <fieldset className="mt-3 grid grid-cols-2 gap-2 text-sm" disabled={busy} data-testid="stop-idle-mode">
            {(["wakeable", "stopped"] as const).map((mode) => (
              <label key={mode} className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2 py-1.5 ${s.mode === mode ? "border-accent bg-accent/5" : "border-border hover:bg-surface-2"}`}>
                <input type="radio" name="stop-idle-mode" className="mt-1" checked={s.mode === mode} onChange={() => setStopIdleMode(mode)} />
                <span className="min-w-0">
                  {t(MODE_WORDS[lockAware ? "lock" : "legacy"][mode].label)}
                  <span className="block text-xs text-subtle">{t(MODE_WORDS[lockAware ? "lock" : "legacy"][mode].hint)}</span>
                  {!lockAware && mode === "wakeable" && startOnly > 0 && (
                    <span className="mt-0.5 flex items-start gap-1 text-xs text-warn-text" data-testid="stop-idle-start-only">
                      <Icon name="lock" size="xs" className="mt-0.5 shrink-0" />
                      {startOnly === count ? t("stopIdle.startOnlyAll") : t("stopIdle.startOnlySome", { n: startOnly })}
                    </span>
                  )}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {(s.phase === "review" || busy) && lockAware && (
          <div className="mt-2 space-y-0.5 text-xs" data-testid="stop-idle-lock-note">
            {startOnly > 0 && (
              <p className="flex items-start gap-1 text-warn-text" data-testid="stop-idle-start-only">
                <Icon name="lock" size="xs" className="mt-0.5 shrink-0" />
                {startOnly === count ? t("stopIdle.lockedAll") : t("stopIdle.lockedSome", { n: startOnly })}
              </p>
            )}
            <p className="text-subtle" data-testid="stop-idle-lock-advice">{t("stopIdle.lockAdvice")}</p>
          </div>
        )}
        </div>
        <div className="mt-3 flex shrink-0 items-center justify-end gap-2" data-testid="stop-idle-footer">
          {done ? (
            <>
              {stopped.length > 0 && s.undone === null && (
                <button type="button" onClick={() => void undoStopIdle()} disabled={s.undoing} className={btn({ variant: "ghost" })} data-testid="stop-idle-undo">
                  {s.undoing && <Icon name="loading" className="animate-spin" />}
                  {t("stopIdle.undo", { n: stopped.length })}
                </button>
              )}
              <button type="button" onClick={closeStopIdle} className={btn({ variant: "primary" })}>
                {t("stopIdle.close")}
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={closeStopIdle} disabled={busy} className={btn({ variant: "ghost" })}>
                {t("stopIdle.cancel")}
              </button>
              {s.phase !== "error" && s.phase !== "loading" && (
                <ReasonButton
                  onClick={() => void confirmStopIdle()}
                  disabled={busy}
                  reason={idleBlock && t(IDLE_BLOCK[idleBlock])}
                  className={btn({ variant: "primary" })}
                  data-testid="stop-idle-confirm"
                >
                  {busy && <Icon name="loading" className="animate-spin" />}
                  {t(s.mode === "stopped" ? "stopIdle.confirmStopped" : "stopIdle.confirmWakeable", { n: count })}
                </ReasonButton>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

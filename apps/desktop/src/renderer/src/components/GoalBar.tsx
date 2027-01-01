import { isImeComposing } from "../lib/ime";
import { knownOr } from "../lib/unknownCode";
// Thread goal (`/goal`). GoalCard is the detail card (objective, status, pause / resume / edit /
// clear), shared by the status capsule (StatusCapsule: display + 暂停 / 继续 only) and the
// status row above the input (GoalBar: one line expanding to the card). Editing always happens in
// GoalBar, next to the input — also when the goal's line is not shown there (会话 → 输入 → 状态行里显示).
// The goal module (modules/goal) mounts GoalBar as its status-row part.
// Live from thread/goal/updated|cleared.
import { useEffect, useRef, useState } from "react";
import type { ThreadGoal } from "@cutex-desktop/protocol/codex/v2";
import { useI18n, type MessageKey } from "../i18n";
import { budgetText, formatGoalSeconds as formatSeconds, formatGoalTokens as formatTokens, parseBudget } from "../lib/goalBudget";
import { goalTone } from "../lib/goalStatus";
import { useTrackOverlay } from "../lib/openOverlays";
import { offerUndo } from "../lib/undoToast";
import { goalRequest, useUiSignal, type GoalRequest } from "../lib/uiSignal";
import type { RevealIntent } from "../modules/slots";
import { useApp } from "../store";
import { useConvHost, useConvSession } from "../lib/conversationScope";
import { GoalMark } from "./GoalMark";
import { btn } from "./Button";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";
import { useOwnerWindow } from "../lib/ownerContext";

/**
 * Goal details with its actions. Edit happens inside the card; 清除 clears at once and offers 撤销
 * (lib/undoToast: the same objective and token budget again). Esc steps out of edit / replace first (and
 * swallows that Esc, so the surrounding panel stays open).
 */
export function GoalCard({ goal, request, pauseOnly = false, className, idleBorder = "border-border", title = true, popover = false }: { goal: ThreadGoal; request: GoalRequest | null; /** Capsule: display + 暂停/继续 only (edit / clear live in the status row). */ pauseOnly?: boolean; className: string; idleBorder?: string; title?: boolean; /** Opened as a popover (over the foretell / drop previews: lib/overlayHoles). */ popover?: boolean }) {
  const win = useOwnerWindow();
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<GoalRequest["mode"]>(request?.mode ?? "view");
  const [draft, setDraft] = useState(request?.draft ?? "");
  // Token budget, edited together with the objective ("" = none / ∞).
  const [budgetDraft, setBudgetDraft] = useState(budgetText(goal.tokenBudget));
  const budget = parseBudget(budgetDraft);
  const budgetChanged = budget !== undefined && budget !== (goal.tokenBudget ?? null);
  const save = () => void act(() => setGoal({ objective: draft.trim(), ...(budgetChanged ? { tokenBudget: budget } : {}) }));
  const canSave = !!draft.trim() && budget !== undefined;
  // The conversation's agent (lib/conversationScope): its goal, whichever agent is selected.
  const sessionId = useConvSession() ?? undefined;
  const hostId = useConvHost();
  const store = useApp.getState;
  const setGoal = (patch: Parameters<ReturnType<typeof store>["setGoal"]>[0]) => store().setGoal(patch, sessionId, hostId);
  const clearGoal = () => store().clearGoal(sessionId, hostId);
  const replaceGoal = (objective: string) => store().replaceGoal(objective, sessionId, hostId);
  // Cleared at once; 撤销 sets the same objective and token budget again (a goal that was not running comes back
  // paused, so undoing never starts work that was not going on).
  const clearWithUndo = async () => {
    const before = { objective: goal.objective, tokenBudget: goal.tokenBudget ?? null, status: goal.status === "active" ? ("active" as const) : ("paused" as const) };
    await clearGoal();
    offerUndo(t("undoToast.goalCleared"), () => setGoal(before));
  };
  useEffect(() => {
    if (!request) return;
    setMode(request.mode);
    setDraft(request.draft);
    setBudgetDraft(budgetText(goal.tokenBudget));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.nonce]);
  useEffect(() => {
    if (mode === "view") return;
    const onKey = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setMode("view");
    };
    win.addEventListener("keydown", onKey, true);
    return () => win.removeEventListener("keydown", onKey, true);
  }, [mode]);
  const status = knownOr(t, "goal.status", goal.status, "goal.status.other");
  const act = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
      setMode("view");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const active = goal.status === "active";
  const cancelBtn = "shrink-0 rounded-md bg-surface-2 px-2 py-1 text-xs hover:text-foreground";
  // Edit / replace action row: same height, actions on the right (a hint, if any, takes the left);
  // the view row carries the stats on its left instead.
  const ACTIONS = "flex h-7 items-center justify-end gap-1.5";
  const VIEW_ROW = "flex min-h-7 items-center gap-1.5";
  const STATS = "mr-auto flex min-w-0 flex-wrap gap-x-3 text-xs text-subtle";
  const stats = (
    <>
      <span className={active ? "" : goalTone(goal.status)}>{status}</span>
      {mode === "edit" ? (
        <label className="flex items-center gap-1">
          {formatTokens(goal.tokensUsed)} /
          <input
            value={budgetDraft}
            onChange={(e) => setBudgetDraft(e.target.value)}
            onKeyDown={(e) => {
              if (isImeComposing(e)) return;
              if (e.key === "Enter" && canSave) save();
            }}
            placeholder="∞"
            title={t("goal.budgetHint")}
            aria-label={t("goal.budget")}
            className={`-my-px h-[18px] w-16 rounded border bg-background px-1 text-xs leading-4 outline-none ${budget === undefined ? "border-danger" : "border-border focus:border-accent"}`}
          />
          tokens
        </label>
      ) : (
        <span>{t("goal.tokens", { used: formatTokens(goal.tokensUsed), budget: goal.tokenBudget ? formatTokens(goal.tokenBudget) : "∞" })}</span>
      )}
      <span>{t("goal.time", { time: formatSeconds(goal.timeUsedSeconds) })}</span>
    </>
  );
  return (
    <div data-popover={popover ? "" : undefined} className={`${className} border transition-colors ${idleBorder}`}>
      {title && <div className="mb-1 text-xs text-subtle">{t("goal.title")}</div>}
      {mode === "replace" ? (
        <div className="mb-2 rounded-lg border border-accent/40 bg-accent/5 px-2 py-1.5">
          <div className="mb-0.5 text-xs text-subtle">{t("goal.replaceWith")}</div>
          <p className="selectable whitespace-pre-wrap">{draft}</p>
        </div>
      ) : mode === "edit" ? (
        <textarea
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (isImeComposing(e)) return;
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && canSave) save();
          }}
          rows={1}
          className="-mx-[9px] -mt-[7px] mb-[1px] block max-h-48 w-[calc(100%+18px)] resize-none overflow-y-auto rounded-lg border border-border bg-background px-2 py-1.5 text-sm outline-none [field-sizing:content] focus:border-accent"
        />
      ) : (
        <p className="selectable mb-2 whitespace-pre-wrap">{goal.objective}</p>
      )}
      {/* Edit / replace keep the stats on their own line (the budget field, the hint); in view they
          share the action row: status bottom-left, buttons on the right. */}
      {mode !== "view" && <div className="mb-2 flex flex-wrap gap-x-4 text-xs text-subtle">{stats}</div>}
      {mode === "edit" ? (
        <div className={ACTIONS}>
          <span className="mr-auto text-xs text-subtle">Ctrl+Enter</span>
          <button className={cancelBtn} onClick={() => setMode("view")}>{t("goal.cancel")}</button>
          <button className={btn({ variant: "primary", size: "sm" })} disabled={!canSave} onClick={save}>
            {t("goal.save")}
          </button>
        </div>
      ) : mode === "replace" ? (
        <div className={ACTIONS}>
          <span className="mr-auto text-xs text-subtle">{t("goal.replaceHint")}</span>
          <button className={cancelBtn} onClick={() => setMode("view")}>{t("goal.cancel")}</button>
          <button className={btn({ variant: "primary", size: "sm" })} autoFocus onClick={() => void act(() => replaceGoal(draft))}>
            {t("goal.replace")}
          </button>
        </div>
      ) : pauseOnly ? (
        <div className={VIEW_ROW}>
          <div className={STATS}>{stats}</div>
          {active ? (
            <button className={cancelBtn} onClick={() => void act(() => setGoal({ status: "paused" }))}>{t("goal.pause")}</button>
          ) : (
            goal.status !== "complete" && <button className={cancelBtn} onClick={() => void act(() => setGoal({ status: "active" }))}>{t("goal.resume")}</button>
          )}
        </div>
      ) : (
        <div className={VIEW_ROW}>
          <div className={STATS}>{stats}</div>
          {active ? (
            <button className={cancelBtn} onClick={() => void act(() => setGoal({ status: "paused" }))}>{t("goal.pause")}</button>
          ) : (
            goal.status !== "complete" && <button className={cancelBtn} onClick={() => void act(() => setGoal({ status: "active" }))}>{t("goal.resume")}</button>
          )}
          <button
            className={cancelBtn}
            onClick={() => {
              setDraft(goal.objective);
              setBudgetDraft(budgetText(goal.tokenBudget));
              setMode("edit");
            }}
          >
            {t("goal.edit")}
          </button>
          <button className={`${cancelBtn} text-danger`} data-goal-clear="" onClick={() => void act(clearWithUndo)}>
            {t("goal.clear")}
          </button>
        </div>
      )}
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
    </div>
  );
}

/** Status-row goal: one line (`inline`), the card floats up over the timeline. Without the line it
 *  still opens the card for edit / replace requests (intent "edit": always here); "show" requests
 *  go where `reveal` picks — the capsule when only it shows the goal, else this card. */
export function GoalBar({ goal, inline, reveal }: { goal: ThreadGoal | null; inline: boolean; reveal(intent: RevealIntent, openBarPanel: () => void): unknown }) {
  const win = useOwnerWindow();
  const { t } = useI18n();
  const userToggle = useUserLayoutToggle();
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState<GoalRequest | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useTrackOverlay(open && !!goal);
  useUiSignal("goal", (arg) => {
    if (!goal) return;
    const next = goalRequest(arg, goal.objective);
    reveal(next.mode === "view" ? "view" : "edit", () => {
      setRequest(next);
      setOpen(true);
    });
  });
  useEffect(() => {
    if (!open) {
      setRequest(null);
      return;
    }
    const onDown = (e: MouseEvent) => !root.current?.contains(e.target as Node) && userToggle(() => setOpen(false));
    const onKey = (e: KeyboardEvent) => !isImeComposing(e) && (e.key === "Escape" && userToggle(() => setOpen(false)));
    win.document.addEventListener("mousedown", onDown);
    win.document.addEventListener("keydown", onKey);
    return () => {
      win.document.removeEventListener("mousedown", onDown);
      win.document.removeEventListener("keydown", onKey);
    };
  }, [open, userToggle]);
  if (!goal) return null;
  // Opens from its trigger (left of the status row) and only as wide as it needs, so its actions stay
  // near where the click was; the plan / background popovers do the same from the right.
  const card = open && <GoalCard goal={goal} request={request} popover idleBorder="border-transparent" className="float absolute bottom-full left-6 z-[160] w-[28rem] max-w-[calc(100%-3rem)] p-2.5 text-sm" />;
  if (!inline) return card ? <div ref={root}>{card}</div> : null;
  const active = goal.status === "active";
  return (
    <div ref={root} className="flex max-w-full flex-1">
      <button onClick={() => userToggle(() => setOpen(!open))} className="flex grow items-center gap-1.5 py-1 text-left text-xs text-muted hover:text-foreground" title={goal.objective}>
        <GoalMark status={goal.status} size={13} />
        <span className="shrink-0 whitespace-nowrap">{t("goal.label")}</span>
        <span className="w-0 min-w-[3em] grow truncate text-foreground">{goal.objective}</span>
        <span className={`shrink-0 whitespace-nowrap ${active ? "text-subtle" : goalTone(goal.status)}`}>· {knownOr(t, "goal.status", goal.status, "goal.status.other")}</span>
      </button>
      {card}
    </div>
  );
}

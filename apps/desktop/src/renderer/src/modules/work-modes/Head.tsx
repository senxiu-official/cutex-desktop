// 项目 › 构筑's head (design §2): the phase as the host says it, the loadout in use with its version and who switched it
// when, 切换 ⌄ (the saved loadouts, 关闭构筑, 新建构筑…), and the counts the host gave (unknown: 「—」). A pick is
// confirmed in place with its effect (switching.ts), never in a dialog; then a toast offers 撤销.
import { useEffect, useRef } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { Button, btn } from "../../components/Button";
import { ReasonButton } from "../../components/ReasonButton";
import { useI18n } from "../../i18n";
import { openMenuFrom } from "../../lib/contextMenu";
import type { Head, Impact, Receipt, Saved } from "../../../../shared/workModes";
import { CONFLICT_CODES } from "./codes";
import { workModesErrorText } from "./errors";
import { whenText, writable } from "./model";
import { switchEntries } from "./switchMenu";
import { Count, PhaseTag } from "./parts";
import { Tag } from "../../components/Tag";
import { movedText } from "./moved";
import { fenceOf, headOf, useHead, useWriting } from "./store";
import { cancelSwitch, pickSwitch, runSwitch, sameFence, useImpact, usePendingSwitch } from "./switching";

export function WorkModesHead({ hostId, projectId, head, saved, activeReceipt, onNew, onMore, stale = false }: {
  hostId: string; projectId: string; head: Head; saved: readonly Saved[]; activeReceipt: Receipt | undefined; onNew(): void;
  /** The host has more saved loadouts than were read: read the next page. */
  onMore?: () => void;
  /** The latest read failed: `head` is only what the last read said; the state now is unknown. */
  stale?: boolean;
}) {
  const { t, locale } = useI18n();
  const menuBtn = useRef<HTMLButtonElement>(null);
  const canWrite = writable(head) && !stale;
  const openSwitch = () => {
    if (!menuBtn.current) return;
    openMenuFrom(menuBtn.current, switchEntries(t, head, saved, (p) => void pickSwitch(hostId, projectId, p), onNew, onMore), { owner: "work-modes.switch", toggle: true });
  };
  const actor = activeReceipt ? (activeReceipt.actor === "owner" ? t("work-modes.actor.owner") : activeReceipt.actor) : null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5" data-work-mode-head="">
      {stale ? <Tag tone="attention" data-work-mode-phase="unknown">{t("work-modes.stateUnknown")}</Tag> : <PhaseTag phase={head.phase} />}
      {stale ? (
        <span className="text-meta text-muted" data-work-mode-last-read="">
          {t("work-modes.head.lastRead", { state: head.active === null ? t("work-modes.head.off") : head.activeName ?? t("work-modes.head.version", { version: head.active }) })}
        </span>
      ) : head.active === null ? (
        <span className="text-title text-muted">{t("work-modes.head.off")}</span>
      ) : (
        <span className="inline-flex min-w-0 items-baseline gap-2">
          <span className="truncate text-title">{head.activeName ?? t("work-modes.head.version", { version: head.active })}</span>
          <span className="text-meta text-muted whitespace-nowrap">
            {head.activeName ? `${t("work-modes.head.version", { version: head.active })} · ` : ""}
            {activeReceipt && actor ? t("work-modes.head.meta", { revision: head.revision, actor, time: whenText(activeReceipt.at, locale) }) : null}
          </span>
        </span>
      )}
      <ReasonButton
        ref={menuBtn}
        className={btn({ size: "sm" })}
        reason={stale ? t("work-modes.switch.stale") : canWrite ? null : t("work-modes.switch.readOnly")}
        onClick={openSwitch}
        aria-haspopup="menu"
        data-work-mode-switch=""
      >
        {t("work-modes.switch")}
        <Icon name="expand" size="xs" />
      </ReasonButton>
      <span className="flex-1" />
      <span className="inline-flex items-center gap-3 text-meta text-muted">
        <span>{t("work-modes.head.pending")} <Count value={stale ? null : head.pending} /></span>
        <span>{t("work-modes.head.sealed")} <Count value={stale ? null : head.sealed} /></span>
      </span>
    </div>
  );
}

const IMPACT_ROWS: readonly [keyof Impact, Parameters<ReturnType<typeof useI18n>["t"]>[0]][] = [
  ["queued", "work-modes.impact.queued"], ["running", "work-modes.impact.running"], ["inFlight", "work-modes.impact.inFlight"],
  ["pendingReviews", "work-modes.impact.pendingReviews"], ["sealed", "work-modes.impact.sealed"], ["alarms", "work-modes.impact.alarms"], ["unknown", "work-modes.impact.unknown"],
];

/** The effect numbers of a switch (impact): unknown ones as 「—」 with why. */
export function ImpactLine({ impact }: { impact: Impact }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-ui" data-work-mode-impact="">
      {IMPACT_ROWS.map(([k, key]) => (
        <span key={k} className={k === "sealed" && (impact.sealed ?? 0) > 0 ? "text-warn-text" : undefined}>
          {t(key)} <strong className="font-semibold"><Count value={impact[k]} /></strong>
        </span>
      ))}
    </div>
  );
}

/** The waiting switch: what it does, its effect, 确认 / 取消. It runs only with an effect computed for the current head. */
export function SwitchConfirm({ hostId, projectId, onError }: { hostId: string; projectId: string; onError(text: string): void }) {
  const { t } = useI18n();
  const pick = usePendingSwitch(hostId, projectId);
  const impact = useImpact(hostId, projectId);
  const head = useHead(hostId, projectId);
  const writing = useWriting(hostId, projectId);
  const stale = impact?.status === "ok" && !!head && !sameFence(impact.fence, fenceOf(head));
  // The head moved after the effect was computed (another device, a refresh): compute it again before it can run.
  useEffect(() => {
    if (pick && stale) void pickSwitch(hostId, projectId, pick);
  }, [pick, stale, hostId, projectId]);
  if (!pick) return null;
  const ready = impact?.status === "ok" && !stale;
  const reason = writing ? t("work-modes.loading")
    : impact?.status === "error" ? t("work-modes.confirm.impactMissing")
    : !ready ? t("work-modes.confirm.waitImpact") : null;
  const run = async () => {
    const shown = impact?.status === "ok" ? impact.fence : null;
    const r = await runSwitch(hostId, projectId);
    if (r.ok) return;
    if (CONFLICT_CODES.has(r.code) && shown) {
      // Read again by the store: say what moved; the effect is computed again (the stale effect above) before a second click.
      const now = headOf(hostId, projectId);
      onError(now ? movedText(t, shown, fenceOf(now)) : workModesErrorText(t, r.message, r.code));
      return;
    }
    onError(workModesErrorText(t, r.message, r.code));
  };
  return (
    <div className="flex flex-col gap-2 rounded-card bg-surface p-3" data-work-mode-confirm={pick.kind} role="group" aria-label={t("work-modes.confirm.impact")}>
      <div className="text-ui font-semibold">{pick.kind === "disable" ? t("work-modes.confirm.disable") : t("work-modes.confirm.enable", { name: pick.name, version: pick.version })}</div>
      <div className="text-meta text-muted">{t("work-modes.confirm.impact")}</div>
      {ready ? <ImpactLine impact={impact.impact} />
        : impact?.status === "error" ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-ui text-warn-text">{t("work-modes.confirm.impactFailed", { message: workModesErrorText(t, impact.message, impact.code) })}</p>
            <Button size="sm" variant="ghost" onClick={() => void pickSwitch(hostId, projectId, pick)} data-work-mode-recompute="">{t("work-modes.confirm.recompute")}</Button>
          </div>
        )
        : <p className="text-ui text-subtle">{t("work-modes.confirm.impactLoading")}</p>}
      <p className="text-meta text-muted">{t("work-modes.confirm.note")}</p>
      <div className="flex gap-2">
        <ReasonButton className={btn({ size: "sm", variant: "primary" })} reason={reason} onClick={() => void run()} data-work-mode-confirm-run="">{pick.kind === "disable" ? t("work-modes.confirm.runOff") : t("work-modes.confirm.run")}</ReasonButton>
        <Button size="sm" onClick={() => cancelSwitch(hostId, projectId)}>{t("work-modes.confirm.cancel")}</Button>
      </div>
    </div>
  );
}

// 「你想用什么」 → 撤销安装 (0.3.0 plan batch C; cutex runtime-setup-uninstall-v1): a component this desktop installed
// through Cutex on this host, that nothing uses yet, can be removed again. The consequence is said next to the button
// (its files go; accounts and conversations stay; it can be installed again), so there is no second confirmation
// (memory feedback-confirm-only-irreversible). cutex decides: a refusal says why in words — which agents use it, another
// version, busy, another operation — and points to 设置 → 运行时 where cleaning up belongs. After a press the focus
// follows to the progress, the outcome or the refusal; once agents were named as using it, the button waits (with why)
// until the agent list changes, or until 再检查一次 (a read only: the host's component list) finds no agent pinning it
// and no upgrade undo record the refusal named is left (one given up in this window since; the list does not count them).
import { useEffect, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import type { ComponentRefusal } from "../../../../shared/components";
import type { SetupOperation, UninstallBlock } from "../../../../shared/runtimeSetup";
import { btn } from "../../components/Button";
import { ReasonButton } from "../../components/ReasonButton";
import { useI18n, type MessageKey } from "../../i18n";
import { knownCode, knownOr } from "../../lib/unknownCode";
import { sidebarOf, useApp } from "../../store";
import { formatDownload, type UninstallOffer } from "./setupView";
import { uninstallUse, type UninstallUse } from "../../lib/uninstallCheck";
import { undoDiscards } from "../../lib/undoDiscards";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** At most this many agents are named; the rest are a count. */
const NAMED = 5;
/** Codes the button may be pressed again for (the host was busy; nothing changed). */
const RETRY = new Set(["version_busy", "upgrade_blocked", "component_unavailable", "outcome_unknown"]);
/** Codes whose fix is in 设置 → 运行时. */
const RUNTIME_PAGE = new Set(["in_use_by_agents", "version_changed", "uninstall_incomplete"]);

/** Pressed here and not yet answered (host + component): the next status or refusal takes the focus, also after a remount. */
const focusWanted = new Set<string>();
/** The agent list as it was when cutex named agents using the version (per refusal; the button waits until it changes). */
const agentsAtRefusal = new WeakMap<ComponentRefusal, string>();
/** 再检查一次 found no agent pinning the version since this refusal: the button may be pressed again (cutex decides). */
const clearedAfterRefusal = new WeakSet<ComponentRefusal>();
/** Undo records this window had given up when the refusal came (lib/undoDiscards). */
const undoGivenAtRefusal = new WeakMap<ComponentRefusal, number>();

/** Upgrade undo records a refusal names as keeping the version (`via: "undo"`; the component list does not count them). */
export function undoHolders(block: UninstallBlock | undefined): number {
  return (block?.references ?? []).filter((r) => r.via === "undo").length;
}

/** Only undo records keep it (every reference listed, all `via: "undo"`): no agent uses it. */
function onlyUndo(block: UninstallBlock | undefined): boolean {
  const refs = block?.references ?? [];
  return refs.length > 0 && refs.every((r) => r.via === "undo") && (block?.referenceCount ?? 0) <= refs.length;
}

/** The agents a refusal names: 「Ari、Bo（已归档）等 7 个」. */
export function agentsText(t: T, block: UninstallBlock | undefined, plain = false): string | null {
  const refs = block?.references ?? [];
  if (!refs.length) return null;
  const named = refs.slice(0, NAMED).map((r) => {
    const name = r.name ?? t("start.setup.uninstall.unnamed", { id: r.cutexSessionId.replace(/^cutex\./, "").slice(0, 8) });
    return r.via === "undo" && !plain ? t("start.setup.uninstall.viaUndo", { name }) : r.archived ? t("start.setup.uninstall.archived", { name }) : name;
  }).join(t("start.runtime.listSep"));
  const count = Math.max(block?.referenceCount ?? 0, refs.length);
  return count > Math.min(refs.length, NAMED) ? t("start.setup.uninstall.andMore", { list: named, count }) : named;
}

/** Why cutex did not uninstall, in words (unknown codes keep their code). */
export function uninstallProblem(t: T, name: string, code: string, message: string | null, block?: UninstallBlock): string {
  if (code === "in_use_by_agents") {
    // Only upgrade undo records keep it: say so, not 「在用」, and where they are given up (review P2).
    if (onlyUndo(block)) return t("start.setup.uninstall.refusal.heldByUndo", { name, n: undoHolders(block), list: agentsText(t, block, true) ?? "" });
    const agents = agentsText(t, block);
    return agents ? t("start.setup.uninstall.refusal.in_use_by_agents", { name, list: agents }) : t("start.setup.uninstall.refusal.inUseUnlisted", { name });
  }
  if (code === "version_changed" && block?.installed.length) {
    return t("start.setup.uninstall.refusal.versionsNow", { name, versions: block.installed.join(t("start.runtime.listSep")) });
  }
  // A code without words: the host's message in the generic line (the code is on its own line below).
  if (!knownCode("start.setup.uninstall.refusal", code)) return t("start.setup.uninstall.refusal.other", { name, error: message?.trim() || code });
  return knownOr(t, "start.setup.uninstall.refusal", code, "start.setup.uninstall.refusal.other", { name, error: message?.trim() || code });
}

/**
 * The operation unselects the component before its second check: a failure from then on leaves it unselected with its
 * files in place (cutex contract). `uninstall_incomplete` has its own words; anything else says what happened.
 */
function unselectedProblem(t: T, name: string, code: string, message: string | null): string {
  if (code === "uninstall_incomplete") return uninstallProblem(t, name, code, message);
  if (code === "in_use_by_agents") return t("start.setup.uninstall.unselected.in_use_by_agents", { name });
  return t("start.setup.uninstall.unselected.other", { name, error: message?.trim() || code });
}

/** Which agents the host has (active and archived), as one string: a change re-enables the button. */
function agentList(sidebar: ReturnType<typeof sidebarOf>): string {
  if (!sidebar) return "";
  return [...sidebar.active, ...sidebar.retired].map((s) => s.cutexSessionId).sort().join(",");
}

export function SetupUninstall({ hostId, offer, name, refusal, ended, onUninstall, busy }: {
  hostId: string;
  offer: UninstallOffer | null;
  name: string;
  refusal: ComponentRefusal | null;
  /** This desktop's last uninstall of the component, ended (in this run). */
  ended: SetupOperation | null;
  onUninstall(): void;
  busy: boolean;
}) {
  const { t, locale } = useI18n();
  const openSettings = useApp((s) => s.openSettings);
  // The agent list matters only while cutex's latest answer is 「agents use it」: no copy, sort or re-render otherwise
  // (audit3 P3-15).
  const inUseRefusal = refusal?.code === "in_use_by_agents" ? refusal : null;
  const agents = useApp((s) => (inUseRefusal ? agentList(sidebarOf(s, hostId)) : ""));
  const failed = ended?.state === "failed" ? ended : null;
  const done = ended && !failed ? ended : null;
  // Still offered after a failed operation: it failed before unselecting (busy), so it can be pressed again.
  const unselected = failed && !offer ? failed : null;
  const problem = refusal ?? (failed ? { code: failed.errorCode ?? "failed", message: failed.error ?? "" } : null);
  const freed = done ? formatDownload(done.freedBytes, locale) : null;
  const size = offer ? formatDownload(offer.sizeBytes, locale) : null;
  if (inUseRefusal && !agentsAtRefusal.has(inUseRefusal)) agentsAtRefusal.set(inUseRefusal, agents);
  if (inUseRefusal && !undoGivenAtRefusal.has(inUseRefusal)) undoGivenAtRefusal.set(inUseRefusal, undoDiscards(hostId));
  // 再检查一次: what the last read found for this refusal (checking, still pinned by n, failed); a clear read lifts the wait.
  const [check, setCheck] = useState<{ refusal: ComponentRefusal; result: UninstallUse | null } | null>(null);
  const checked = check && check.refusal === inUseRefusal ? check.result : undefined;
  const inUse = !!inUseRefusal && agentsAtRefusal.get(inUseRefusal) === agents && !clearedAfterRefusal.has(inUseRefusal);
  const recheck = () => {
    if (!inUseRefusal || !offer) return;
    const asked = inUseRefusal;
    setCheck({ refusal: asked, result: null });
    void uninstallUse(hostId, offer.component, offer.version).then((result) => {
      // Undo records the refusal named are not in `pinnedBy`: they count as gone only once this window gave one up.
      const undoGone = undoHolders(asked.uninstall ?? undefined) === 0 || undoDiscards(hostId) > (undoGivenAtRefusal.get(asked) ?? 0);
      if ("pinnedBy" in result && result.pinnedBy === 0 && undoGone) clearedAfterRefusal.add(asked);
      setCheck((now) => (now?.refusal === asked ? { refusal: asked, result } : now));
    });
  };

  const focusKey = `${hostId}\n${offer?.component ?? ended?.name ?? ""}`;
  const status = useRef<HTMLElement | null>(null);
  const running = !!offer?.running;
  useEffect(() => {
    if (!focusWanted.has(focusKey) || !status.current?.isConnected) return;
    status.current.focus({ preventScroll: false });
    if (!running) focusWanted.delete(focusKey);
  }, [focusKey, running, problem?.code, refusal, done?.id]);
  const press = () => {
    focusWanted.add(focusKey);
    onUninstall();
  };
  // The element now showing the outcome (progress, done, refusal); a removed one is let go.
  const target = (el: HTMLElement | null) => {
    if (el) status.current = el;
    else if (status.current && !status.current.isConnected) status.current = null;
  };

  return (
    <div className="space-y-1.5 text-meta" data-start-setup-uninstall={offer?.component ?? ""}>
      {done && !offer && (
        <p ref={target} tabIndex={-1} className="text-muted outline-none" role="status" data-start-setup-uninstalled="">{t(freed ? "start.setup.uninstall.done" : "start.setup.uninstall.doneNoSize", { name, size: freed ?? "" })}</p>
      )}
      {offer && (offer.running ? (
        <p ref={target} tabIndex={-1} className="flex items-center gap-2 outline-none" role="status" data-start-setup-uninstalling="">
          <Icon name="loading" size="xs" className="animate-spin text-accent" />
          <span>{t("start.setup.uninstall.running", { name })}</span>
        </p>
      ) : (
        <>
          <p className="text-muted">{t(size ? "start.setup.uninstall.what" : "start.setup.uninstall.whatNoSize", { name, version: offer.version, size: size ?? "" })}</p>
          <ReasonButton className={btn({ size: "sm", danger: inUse ? undefined : "hover" })} disabled={busy}
            reason={inUse ? t(onlyUndo(inUseRefusal?.uninstall) ? "start.setup.uninstall.blockedByUndo" : "start.setup.uninstall.blockedInUse") : null} data-start-setup-uninstall-button="" onClick={press}>
            {busy && <Icon name="loading" size="xs" className="animate-spin" />}
            {t("start.setup.uninstall.button")}
          </ReasonButton>
        </>
      ))}
      {problem && (
        <div ref={target} tabIndex={-1} className="space-y-1 outline-none" role="alert" data-start-setup-uninstall-refusal={problem.code} data-unselected={unselected ? "" : undefined}>
          <p className="text-danger-text">{unselected ? unselectedProblem(t, name, problem.code, problem.message) : uninstallProblem(t, name, problem.code, problem.message, refusal?.uninstall)}</p>
          <div className="flex flex-wrap items-center gap-2">
            {(unselected || RUNTIME_PAGE.has(problem.code)) && <button type="button" className={btn({ size: "sm" })} onClick={() => openSettings("runtime")} data-start-setup-uninstall-runtime="">{t("start.setup.uninstall.openRuntime")}</button>}
            {RETRY.has(problem.code) && offer && !offer.running && <span className="text-subtle">{t("start.setup.uninstall.retryLater")}</span>}
            {/* The agent names can stay the same while what uses the version changed (a pin moved): 再检查一次 only reads
                the host's component list; with no agent pinning the version the uninstall button comes back. Undo records
                are not counted there: while the refusal named some, it stays until this window gave one up (review P2). */}
            {inUse && offer && !offer.running && <button type="button" className={btn({ size: "sm" })} disabled={busy || checked === null} onClick={recheck} data-start-setup-uninstall-recheck="">{t(checked === null ? "start.setup.uninstall.checking" : "start.setup.uninstall.recheck")}</button>}
            {checked && <span className="text-subtle" role="status" data-start-setup-uninstall-checked={"pinnedBy" in checked ? checked.pinnedBy : "error"}>{"pinnedBy" in checked
              ? (checked.pinnedBy ? t("start.setup.uninstall.stillUsed", { n: checked.pinnedBy })
                : inUse ? t("start.setup.uninstall.undoHolds", { n: undoHolders(inUseRefusal?.uninstall ?? undefined) }) : t("start.setup.uninstall.nowFree"))
              : t("start.setup.uninstall.checkFailed", { error: checked.error })}</span>}
            <span className="font-mono text-caption text-subtle">{t("start.setup.code", { code: problem.code })}</span>
          </div>
        </div>
      )}
    </div>
  );
}

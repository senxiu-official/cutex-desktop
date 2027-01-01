// 「这两台都是我的」 (owner 2026-12-16): the one entry for linking two of the owner's hosts as the same owner's, so their
// agents and assistants can message, wake and delegate without exports, inbound review or approvals to learn
// (lib/ownerPair `linkMyHosts` runs it, lib/useOwnerPair reads and keeps the result). Reused wherever two hosts meet:
// Settings → 主机互联 (我的其他主机), the assistant's 联络 page where a side 已暂停 because the hosts were never
// enrolled, and later 协作 › 我的主机.
// - paired: a 同一主人 tag (or, when the link is down, that the other host can't be reached);
// - link / upgrade / finish: one button; a blocked one stays focusable and says why on hover (ReasonButton);
// - running: which step of four; a refusal: the step, the host and the reason (unknown codes as the raw code) with 重试,
//   which resumes from what the hosts report; a preset refused alone (owner_local_only) retries only the preset;
// - once the preset ran (or stopped half-way), 恢复原来的互联设置 while the hosts keep what it replaced (cutex r338
//   revert-own-host; both hosts must offer it): each host's answer field by field, or (after a reload, from another
//   entry) its last restore of this round; 已恢复 only when both hosts report a complete restore of this round
//   (`ownHostLastRevert`; a record that is gone proves nothing); a click whose records changed sends nothing and says
//   so; once a restore starts, or a host already restored this round, the preset is not offered again.
//   Without it, a line says where the owner adjusts both hosts' link settings (设置 → 协作 → 跨主机设置).
import { useEffect } from "react";
import { btn } from "./Button";
import { ReasonButton } from "./ReasonButton";
import { Tag } from "./Tag";
import { useI18n, type MessageKey } from "../i18n";
import type { OwnHostField } from "../../../shared/peers";
import { LINK_STEPS, OWNER_PAIR_CODES, type HostRevert, type LinkStep, type OwnerPairAction as Action, type OwnerPairBlock, type OwnerPairFailure } from "../lib/ownerPair";
import { useOwnerPair } from "../lib/useOwnerPair";

const ACTION_LABEL: Record<Action, MessageKey> = {
  link: "ownerPair.action.link",
  upgrade: "ownerPair.action.upgrade",
  resume: "ownerPair.action.resume",
  finish: "ownerPair.action.finish",
};
const ACTION_HINT: Record<Action, MessageKey> = {
  link: "ownerPair.actionHint.link",
  upgrade: "ownerPair.actionHint.upgrade",
  resume: "ownerPair.actionHint.resume",
  finish: "ownerPair.actionHint.finish",
};
const STEP: Record<LinkStep, MessageKey> = {
  enable: "ownerPair.step.enable",
  pair: "ownerPair.step.pair",
  confirm: "ownerPair.step.confirm",
  preset: "ownerPair.step.preset",
};
const BLOCK: Record<OwnerPairBlock, MessageKey> = {
  notConnected: "ownerPair.block.notConnected",
  notOwner: "ownerPair.block.notOwner",
  needsUpgrade: "ownerPair.block.needsUpgrade",
  upgradePending: "ownerPair.block.upgradePending",
  peerDisabled: "ownerPair.block.peerDisabled",
  oneSided: "ownerPair.block.oneSided",
  peersOff: "ownerPair.block.peerDisabled",
  epochConflict: "ownerPair.block.epochConflict",
};
/** The preset fields a host reports, by the names the cross-host settings use. */
const FIELD: Record<OwnHostField, MessageKey> = {
  exports: "peers.policy.exports",
  accept: "peers.policy.accept",
  review: "peers.policy.review",
  assumedCaps: "peers.policy.assumedCaps",
  tellWake: "peers.policy.tellWake",
  visibility: "peers.policy.visibility",
};
const REVERT_PART: Record<"restored" | "kept" | "already", MessageKey> = {
  restored: "ownerPair.revert.restored",
  kept: "ownerPair.revert.kept",
  already: "ownerPair.revert.already",
};
const ERROR: Record<(typeof OWNER_PAIR_CODES)[number], MessageKey> = {
  own_host_source_unknown: "ownerPair.error.own_host_source_unknown",
  own_host_source_ignored: "ownerPair.error.own_host_source_ignored",
  own_host_undo_missing: "ownerPair.error.own_host_undo_missing",
  own_host_undo_changed: "ownerPair.error.own_host_undo_changed",
  owner_pair_epoch_changed: "ownerPair.error.owner_pair_epoch_changed",
  idempotency_conflict: "ownerPair.error.idempotency_conflict",
  full_owner_pair_required: "ownerPair.error.full_owner_pair_required",
  owner_pair_mismatch: "ownerPair.error.owner_pair_mismatch",
  owner_pair_upgrade_token_invalid: "ownerPair.error.owner_pair_upgrade_token_invalid",
  owner_pair_upgrade_pending: "ownerPair.error.owner_pair_upgrade_pending",
  owner_confirm_required: "ownerPair.error.owner_confirm_required",
  peer_unavailable: "ownerPair.error.peer_unavailable",
  peer_feature_unsupported: "ownerPair.error.peer_feature_unsupported",
  peer_not_found: "ownerPair.error.peer_not_found",
  peer_unreachable: "ownerPair.error.peer_unreachable",
  peer_exists: "ownerPair.error.peer_exists",
  label_taken: "ownerPair.error.label_taken",
  invalid_pairing_code: "ownerPair.error.invalid_pairing_code",
  peer_rate_limited: "ownerPair.error.peer_rate_limited",
  owner_local_only: "ownerPair.error.owner_local_only",
  loopback_only: "ownerPair.error.loopback_only",
  peer_callback_unavailable: "ownerPair.error.peer_callback_unavailable",
};

/**
 * Two hosts' same-owner link. `inline`: the short form for a line of the 联络 page (it says what is missing before the
 * button; once paired and reachable it shows only what a run just did). `onLinked`: after a run that completed (the
 * caller rereads what depends on the pairing, e.g. the 联络 grants).
 */
export function OwnerPairAction(props: { a: string; b: string; inline?: boolean; onLinked?(): void }) {
  // Another pair of hosts is another page: nothing of the previous pair (its reads, waits, restore) carries over.
  return <OwnerPairActionFor key={`${props.a}\u0000${props.b}`} {...props} />;
}

function OwnerPairActionFor({ a, b, inline = false, onLinked }: { a: string; b: string; inline?: boolean; onLinked?(): void }) {
  const { t } = useI18n();
  const pair = useOwnerPair(a, b);
  const { view, step, result } = pair;
  useEffect(() => {
    if (result?.ok) onLinked?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per completed run
  }, [result]);
  const labelOf = (hostId: string) => (hostId === pair.a.hostId ? pair.a.label : pair.b.label);
  // Two different epochs: both shown (first 8 characters), and what the owner does about it.
  const shortEpochs = (list: readonly string[] | undefined) => (list?.length ? list.map((e) => e.slice(0, 8)).join(" / ") : t("ownerPair.epochNone"));
  const blockText = (block: OwnerPairBlock) =>
    block === "epochConflict" ? t(BLOCK.epochConflict, { a: pair.a.label, b: pair.b.label, ea: shortEpochs(view.conflict?.atA), eb: shortEpochs(view.conflict?.atB) }) : t(BLOCK[block]);
  const reasonOf = (code: string) =>
    (OWNER_PAIR_CODES as readonly string[]).includes(code) ? t(ERROR[code as keyof typeof ERROR]) : Object.hasOwn(BLOCK, code) ? blockText(code as OwnerPairBlock) : t("ownerPair.error.unknown", { code });
  const failure: OwnerPairFailure | null = result && !result.ok ? result.failure : null;
  const failureReason = (f: OwnerPairFailure) => (f.remoteCode ? t("ownerPair.remote", { reason: reasonOf(f.code), code: f.remoteCode }) : reasonOf(f.code));
  const presetFailed = failure?.step === "preset";
  const adjustHint = <span className="text-xs text-subtle" data-owner-pair-adjust="">{t("ownerPair.adjustHint")}</span>;
  // 恢复原来的互联设置: offered while a host keeps a record (both hosts must offer it); each host's answer field by
  // field; 已恢复 only when every host that ran it is back as it was. Otherwise where to adjust by hand.
  const fieldsWith = (fields: Record<string, string>, outcome: string) =>
    Object.entries(fields)
      .filter(([, v]) => v === outcome)
      .map(([k]) => (Object.hasOwn(FIELD, k) ? t(FIELD[k as OwnHostField]) : k))
      .join(t("ownerPair.revert.sep"));
  const revertLine = (r: HostRevert) => {
    if (r.ok && r.summary) {
      return (
        <span key={r.hostId} className={r.revert.complete ? "text-xs text-subtle" : "text-xs text-warn-text"} data-owner-pair-revert-host={r.hostId} data-complete={r.revert.complete ? "" : undefined} data-summary="">
          {t(r.revert.complete ? "ownerPair.revert.lastComplete" : "ownerPair.revert.lastPartial", { host: labelOf(r.hostId) })}
        </span>
      );
    }
    if (!r.ok) return <span key={r.hostId} role="alert" className="text-xs text-danger" data-owner-pair-revert-failed={r.hostId}>{t("ownerPair.revert.failed", { host: labelOf(r.hostId), reason: reasonOf(r.code) })}</span>;
    const parts = (["restored", "kept", "already"] as const).flatMap((o) => {
      const fields = fieldsWith(r.revert.fields, o);
      return fields ? [t(REVERT_PART[o], { fields })] : [];
    });
    return (
      <span key={r.hostId} className={r.revert.complete ? "text-xs text-subtle" : "text-xs text-warn-text"} data-owner-pair-revert-host={r.hostId} data-complete={r.revert.complete ? "" : undefined}>
        {t("ownerPair.revert.host", { host: labelOf(r.hostId), parts: parts.join(t("ownerPair.revert.partSep")) })}
      </span>
    );
  };
  const revertNotice = pair.revertNotice && (
    <span role="alert" className="text-xs text-warn-text" data-owner-pair-revert-notice={pair.revertNotice}>
      {t(pair.revertNotice === "stale" ? "ownerPair.revert.stale" : "ownerPair.revert.unsupported")}
    </span>
  );
  // The hosts kept changing while a click read them: nothing was sent, and the same click can be tried again.
  // Not with a word that the same operation ended (withdrawn preset, a restore that no longer applies).
  const unsettled = pair.unsettled && !step && !pair.presetEnded && !pair.revertNotice && (
    <span role="status" className="text-xs text-warn-text" data-owner-pair-unsettled="">{t("ownerPair.unsettled")}</span>
  );
  const revertPart = pair.reverted ? (
    <span role="status" className="text-xs text-ok-text" data-owner-pair-undone="">{t("ownerPair.undone")}</span>
  ) : (
    <>
      {revertNotice}
      {unsettled}
      {pair.reverts.map(revertLine)}
      {pair.lastReverts
        .filter((x) => !pair.reverts.some((r) => r.hostId === x.hostId))
        .map((x) => (
          <span key={x.hostId} className={x.last.complete ? "text-xs text-subtle" : "text-xs text-warn-text"} data-owner-pair-revert-last={x.hostId} data-complete={x.last.complete ? "" : undefined}>
            {t(x.last.complete ? "ownerPair.revert.lastComplete" : "ownerPair.revert.lastPartial", { host: labelOf(x.hostId) })}
          </span>
        ))}
      {pair.revertable ? (
        <button type="button" className={btn({ size: "sm" })} title={t("ownerPair.undoHint")} onClick={() => void pair.revert()} data-owner-pair-undo="">{t("ownerPair.undo")}</button>
      ) : (
        adjustHint
      )}
    </>
  );
  const progress = step && (
    <span role="status" className="text-xs text-subtle" data-owner-pair-step={step}>
      {t("ownerPair.progress", { n: LINK_STEPS.indexOf(step) + 1, total: LINK_STEPS.length, step: t(STEP[step]) })}
    </span>
  );
  const retry = (onClick: () => void) => (
    <button type="button" className={btn({ size: "sm" })} onClick={onClick} data-owner-pair-retry="">{t("ownerPair.retry")}</button>
  );

  // A host's latest read failed: nothing is concluded from what was read before (no 已恢复, no state), but what was
  // pending stays at hand (the refused preset's 重试, the restore), next to 重新读取. Also on a first read that failed.
  if (pair.unreadable.length > 0 && !step) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2" data-owner-pair="unreadable">
        <span role="alert" className="text-xs text-warn-text" data-owner-pair-unreadable={pair.unreadable.join(" ")}>
          {t("ownerPair.unreadable", { hosts: pair.unreadable.map(labelOf).join(t("ownerPair.revert.sep")) })}
        </span>
        <button type="button" className={btn({ size: "sm" })} onClick={() => pair.reread()} data-owner-pair-reread="">{t("ownerPair.reread")}</button>
        {presetFailed && !pair.reverting && retry(() => void pair.retryPreset())}
        {pair.reverts.map(revertLine)}
        {pair.revertable && (
          <button type="button" className={btn({ size: "sm" })} title={t("ownerPair.undoHint")} onClick={() => void pair.revert()} data-owner-pair-undo="">{t("ownerPair.undo")}</button>
        )}
      </span>
    );
  }
  if (view.status === "paired") {
    if (progress) return progress;
    if (presetFailed) {
      return (
        <span className="inline-flex flex-wrap items-center gap-2" data-owner-pair="presetFailed">
          <span role="alert" className="text-xs text-danger" data-owner-pair-failure={failure.code}>{t("ownerPair.presetFailed", { host: labelOf(failure.hostId), reason: failureReason(failure) })}</span>
          {!pair.reverting && !pair.revertedRound && retry(() => void pair.retryPreset())}
          {revertPart}
        </span>
      );
    }
    if (view.offline) return <span className="text-xs text-subtle" data-owner-pair="offline">{t("ownerPair.offline")}</span>;
    if (result?.ok) {
      return (
        <span className="inline-flex flex-wrap items-center gap-2" data-owner-pair="done">
          {/* R6: a host without the one-gesture link is told to update; nothing was changed there (no older preset). */}
          {result.preset === "oldHost" ? (
            <>
              <span role="status" className="text-xs text-warn-text" data-owner-pair-old-host={result.oldHosts.join(" ")}>
                {t("ownerPair.presetOldHost", { hosts: result.oldHosts.map(labelOf).join(t("ownerPair.revert.sep")) })}
              </span>
              {retry(() => void pair.retryPreset())}
            </>
          ) : (
            <span role="status" className="text-xs text-ok-text">
              {result.preset === "unsupported" ? t("ownerPair.presetUnsupported") : t("ownerPair.done", { a: pair.a.label, b: pair.b.label })}
            </span>
          )}
          {(result.preset === "applied" || pair.revertable || pair.reverting || pair.revertNotice) && revertPart}
        </span>
      );
    }
    // After a reload or from another entry: the hosts still keep a record (or this page just restored).
    if ((!inline && (pair.revertable || pair.revertedRound)) || pair.reverting || pair.revertNotice || pair.unsettled || pair.presetEnded) {
      return (
        <span className="inline-flex flex-wrap items-center gap-2" data-owner-pair="revert">
          {!inline && <Tag tone="ok" title={t("ownerPair.pairedHint")}>{t("ownerPair.paired")}</Tag>}
          {pair.presetEnded && <span role="status" className="text-xs text-warn-text" data-owner-pair-preset-ended="">{t("ownerPair.presetEnded")}</span>}
          {revertPart}
        </span>
      );
    }
    if (inline) return null;
    return <Tag tone="ok" title={t("ownerPair.pairedHint")} data-owner-pair="paired">{t("ownerPair.paired")}</Tag>;
  }
  if (!view.action) {
    if (!view.block) return progress || null;
    return <span className={view.block === "epochConflict" ? "text-xs text-danger" : "text-xs text-subtle"} data-owner-pair="blocked" data-owner-pair-block={view.block}>{blockText(view.block)}</span>;
  }
  const reason = view.block ? blockText(view.block) : null;
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" data-owner-pair={view.status} data-owner-pair-action={view.action}>
      {inline && !step && !failure && <span className="text-xs text-subtle">{t("ownerPair.notPaired")}</span>}
      {progress}
      {failure && (
        <span role="alert" className="text-xs text-danger" data-owner-pair-failure={failure.code}>
          {t("ownerPair.failed", { n: LINK_STEPS.indexOf(failure.step) + 1, step: t(STEP[failure.step]), host: labelOf(failure.hostId), reason: failureReason(failure) })}
        </span>
      )}
      {/* Why it waits, in words as well (the button repeats it on hover and focus). */}
      {unsettled}
      {reason && !step && !failure && <span className="text-xs text-subtle" data-owner-pair-block={view.block ?? undefined}>{reason}</span>}
      {!step && (failure && !view.block ? retry(() => void pair.run()) : (
        <ReasonButton reason={reason} title={t(ACTION_HINT[view.action])} onClick={() => void pair.run()} className={btn({ variant: view.block ? "secondary" : "primary", size: "sm" })} data-owner-pair-button="">
          {t(ACTION_LABEL[view.action])}
        </ReasonButton>
      ))}
    </span>
  );
}

/** One row of 我的其他主机: the other host's name and its link with `self`. */
export function OwnerPairRow({ self, other, label }: { self: string; other: string; label: string }) {
  return (
    <div className="-mx-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-2 last:border-b-0" data-owner-pair-row={other}>
      <span className="min-w-0 flex-1 truncate text-sm">{label}</span>
      <OwnerPairAction a={self} b={other} />
    </div>
  );
}

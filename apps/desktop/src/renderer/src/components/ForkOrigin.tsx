// 「分叉自 X」 on the agent page (owner 2026-12-17, lib/forkReminder): what the host says about a fork, to the owner's
// connection only (the route is the owner's). The source agent by name and avatar (a click opens it); an archived or
// hidden source by its id only; a fork the host keeps no source for says so. Beside it, 取消分叉提醒 — reversible, so no
// confirmation: a toast with 撤销, then 「已取消分叉提醒」 with 重新开启. Changing it also needs this device's full scope
// (a read / chat device token: greyed, saying why). Nothing at all before r338, for anyone but the owner, or while the
// host has not said (no empty frame).
import { useEffect } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { translate, useI18n, type MessageKey } from "../i18n";
import { SESSION_FORK_REMINDER_FEATURE } from "../../../shared/forkReminder";
import { FORK_OPTIONS_FEATURE } from "../../../shared/sessionFork";
import { deviceScopeOf, type HostUserAccess } from "../../../shared/users";
import { forkOriginShown, forkReminderBusy, forkReminderEntry, forkReminderError, forkReminderGen, loadForkReminder, setForkReminderDismissed, useForkReminders } from "../lib/forkReminder";
import { hostAccessRead, useHostAccess } from "../lib/hostAccess";
import { openHostAgent } from "../lib/hostLists";
import { useAgentAvatar } from "../lib/agentAvatar";
import { showShelfToast } from "../lib/shelves";
import { featuresOf, sidebarOf, useApp } from "../store";
import { Avatar } from "./Avatar";
import { InfoMark } from "./InfoMark";
import { ReasonButton } from "./ReasonButton";

/** The short form of a session id: `cutex.1a2b3c4d…`. */
const shortId = (id: string) => (id.length > 14 ? `${id.slice(0, 14)}…` : id);

type WriteBlock = "ownerOnly" | "fullScope" | "accessUnknown";

/**
 * Why this connection cannot change the reminder (null: it can): the owner with this device's full scope, both as
 * read from the host (not read yet, or a scope the host does not report: unknown, so no write).
 */
function writeBlock(access: HostUserAccess | null): WriteBlock | null {
  if (!access) return "accessUnknown";
  if (!access.isOwner) return "ownerOnly";
  const scope = deviceScopeOf(access);
  return scope === "full" ? null : scope === null ? "accessUnknown" : "fullScope";
}
const BLOCK_TEXT: Record<WriteBlock, MessageKey> = { ownerOnly: "forkOrigin.ownerOnly", fullScope: "forkOrigin.fullScope", accessUnknown: "forkOrigin.accessUnknown" };

const ACTION = "press rounded px-1 text-accent hover:bg-hover aria-disabled:cursor-not-allowed aria-disabled:text-subtle aria-disabled:hover:bg-transparent";

export function ForkOrigin({ hostId, sessionId }: { hostId: string; sessionId: string }) {
  const { t } = useI18n();
  const supported = useApp((s) => featuresOf(s, hostId).has(SESSION_FORK_REMINDER_FEATURE));
  const options = useApp((s) => featuresOf(s, hostId).has(FORK_OPTIONS_FEATURE));
  const access = useHostAccess(hostId);
  // The route is the owner's: another user's connection, or access not read yet, asks nothing and shows nothing.
  const reads = supported && access.known && access.isOwner;
  const entry = useForkReminders((s) => forkReminderEntry(s, hostId, sessionId));
  const busy = useForkReminders((s) => forkReminderBusy(s, hostId, sessionId));
  const error = useForkReminders((s) => forkReminderError(s, hostId, sessionId));
  const gen = useForkReminders((s) => s.gen[hostId] ?? 0);
  useEffect(() => {
    if (reads) void loadForkReminder(hostId, sessionId);
  }, [reads, hostId, sessionId, gen]);
  const shown = reads ? forkOriginShown(supported, entry) : null;
  if (!shown) return null;
  const remaining = options && entry?.state === "ready" ? entry.view.remainingCount : null;
  const block = writeBlock(access);
  const reason = block ? t(BLOCK_TEXT[block]) : null;
  // Each action is bound to the connection generation this page was drawn for (a reset / access change since: stale).
  const dismiss = () => void setForkReminderDismissed(hostId, sessionId, options ? "dismissWithOptions" : true, gen).then(
    (done) => {
      if (done === "unchanged" || done === "stale" || forkReminderGen(hostId) !== gen) return;
      if (done === "unsupported") return showShelfToast(t("conversation.fork.dismissedNoUndo"));
      const limit = done === "applied" ? undefined : done.undoLimit;
      showShelfToast(t("forkOrigin.dismissedToast"), () => void undo(hostId, sessionId, gen, limit));
    },
    () => {},
  );
  const restore = () => void setForkReminderDismissed(hostId, sessionId, false, gen).catch(() => {});
  return (
    <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption/[inherit] text-subtle" data-fork-origin={shown.source ?? ""}>
      <span className="inline-flex min-w-0 items-center gap-1">
        <Icon name="fork" size="xs" className="shrink-0" />
        <span className="shrink-0">{t("forkOrigin.from")}</span>
        {shown.source ? <SourceAgent hostId={hostId} sourceId={shown.source} /> : <span data-fork-origin-unknown="">{t("forkOrigin.unknownSource")}</span>}
      </span>
      {!shown.dismissed && remaining != null && <span data-fork-reminder-remaining="">{t("conversation.fork.remaining", { n: remaining })}</span>}
      {shown.dismissed ? (
        <span className="inline-flex items-center gap-1" data-fork-reminder-dismissed="">
          <span>{t(remaining === 0 ? "conversation.fork.complete" : "forkOrigin.dismissed")}</span>
          <ReasonButton reason={reason} disabled={busy} onClick={restore} data-fork-reminder-restore="" className={ACTION}>{t(options ? "conversation.fork.restore" : "forkOrigin.restore")}</ReasonButton>
        </span>
      ) : (
        <ReasonButton reason={reason} disabled={busy} onClick={dismiss} data-fork-reminder-dismiss="" className={ACTION}>{t("forkOrigin.dismiss")}</ReasonButton>
      )}
      <InfoMark text={t("forkOrigin.info")} />
      {error && <span role="alert" className="text-danger" data-fork-reminder-error="">{t("forkOrigin.failed", { reason: error })}</span>}
    </div>
  );
}

/**
 * The toast's 撤销, wherever the owner is now. It belongs to the connection the dismissal was made on (`gen`): after
 * a reset or an access change, a click sends nothing and says so without naming the agent (whoever is connected now
 * may not see it). Then this desktop's access as read from the host is checked again; a refusal is said in a toast
 * naming the agent (its page also shows it when open). An answer that comes back after the connection changed is
 * dropped without a word (lib/forkReminder: `stale`).
 */
async function undo(hostId: string, sessionId: string, gen: number, remaining?: number): Promise<void> {
  if (forkReminderGen(hostId) !== gen) return showShelfToast(translate("forkOrigin.undoStale"));
  const name = sidebarOf(useApp.getState(), hostId)?.active.find((r) => r.cutexSessionId === sessionId)?.displayName || sessionId;
  const block = writeBlock(hostAccessRead(hostId));
  if (block) return showShelfToast(translate("forkOrigin.undoFailed", { name, reason: translate(BLOCK_TEXT[block]) }));
  try {
    if (remaining !== undefined && !featuresOf(useApp.getState(), hostId).has(FORK_OPTIONS_FEATURE)) {
      return showShelfToast(translate("conversation.fork.dismissedNoUndo"));
    }
    const result = await setForkReminderDismissed(hostId, sessionId, remaining === undefined ? false : { undoLimit: remaining }, gen);
    if (result === "unsupported") showShelfToast(translate("conversation.fork.dismissedNoUndo"));
  } catch (e) {
    showShelfToast(translate("forkOrigin.undoFailed", { name, reason: e instanceof Error ? e.message : String(e) }));
  }
}

/** The source agent: name and avatar when it is a visible agent of the host (a click opens it), else its id. */
function SourceAgent({ hostId, sourceId }: { hostId: string; sourceId: string }) {
  const { t } = useI18n();
  const session = useApp((s) => sidebarOf(s, hostId)?.active.find((r) => r.cutexSessionId === sourceId) ?? null);
  const avatar = useAgentAvatar(session ? sourceId : null);
  if (!session) {
    return <span className="truncate font-fixed" title={t("forkOrigin.hiddenSource", { id: sourceId })} data-fork-origin-id="">{shortId(sourceId)}</span>;
  }
  const name = session.displayName || sourceId;
  return (
    <button type="button" className="press inline-flex min-w-0 items-center gap-1 rounded px-0.5 text-muted hover:bg-hover hover:text-foreground" onClick={() => void openHostAgent(hostId, sourceId)} data-tip={t("forkOrigin.open", { name })} data-fork-origin-agent="">
      <Avatar name={name} avatar={avatar} seed={sourceId} size={16} />
      <span className="truncate">{name}</span>
    </button>
  );
}

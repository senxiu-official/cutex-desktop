import { useEffect, useState } from "react";
import { useI18n } from "../i18n";
import { refusalSide } from "../lib/crossHostRefusal";
import { openPeerLinks } from "../lib/peerLinksNav";
import type { AskSummary } from "../../../shared/ipcDelegations";
import { requesterSession } from "../lib/delegations";
import { delegationLimitNotice, peerBacklogKey, type PeerLimitNotice } from "../lib/peerLimits";

/** Read the asynchronous refusal in both the collapsed card and the full delegation. */
export function DelegationLimitLine({ d, hostId, diagnostic }: { d: AskSummary; hostId: string; diagnostic?: string }) {
  const { t } = useI18n();
  const backlog = peerBacklogKey(d.remote?.lastError);
  if (backlog) return <div className="ml-5 text-xs text-warn-text">{t(backlog)}</div>;
  const notice = delegationLimitNotice(d);
  if (!notice) return diagnostic ? <div className="truncate text-caption/[inherit] text-subtle" title={diagnostic}>{diagnostic}</div> : null;
  return <PeerLimitLine notice={notice} hostId={hostId} sessionId={requesterSession(d.requester)} label={d.remote?.label ?? null} />;
}

export function PeerLimitLine({ notice, hostId, label, sessionId }: {
  notice: PeerLimitNotice; hostId: string; label: string | null; sessionId: string | null;
}) {
  const { t } = useI18n();
  const [help, setHelp] = useState(false);
  const [now, setNow] = useState(Date.now);
  const open = notice.usage.kind === "maxOpenAsks";
  const sender = notice.usage.kind === "maxOpenAsks" ? undefined : notice.usage.senderSessionId;
  const reset = notice.usage.resetAt ? Date.parse(notice.usage.resetAt) : 0;
  const minutes = Math.max(0, Math.ceil((reset - now) / 60_000));
  useEffect(() => {
    if (!minutes) return;
    const tick = setTimeout(() => setNow(Date.now()), Math.max(1, reset - (minutes - 1) * 60_000 - Date.now()));
    return () => clearTimeout(tick);
  }, [reset, minutes, now]);
  const host = notice.host ?? label ?? t("peers.limits.receiver");
  const adjust = () => {
    // Resolve from the current connection at click time. Never follow settingsPath or fall back to a sender edit.
    const target = refusalSide(hostId, notice.receiver, true);
    if (target.side !== "receiver" || target.peerId !== notice.usage.peerId || target.hostId === hostId
      || (sender && sessionId && sessionId !== sender)) return setHelp(true);
    setHelp(false);
    openPeerLinks(target.hostId, target.peerId, open ? "maxOpenAsks" : "limits", sender);
  };
  return (
    <div className="ml-5 flex flex-wrap items-center gap-x-1.5 text-xs text-warn-text" data-peer-limit={notice.usage.kind}>
      <span>{open ? t("peers.limits.open", { host, count: notice.usage.count, limit: notice.usage.limit }) : notice.wake ? t("peers.limits.downgraded") : t("peers.limits.blocked", { host })}</span>
      {!open && notice.usage.resetAt && <span title={new Date(reset).toLocaleString()}>· {minutes ? t("peers.limits.minutes", { n: minutes }) : t("peers.limits.elapsed")}</span>}
      <span>·</span>
      <button type="button" className="cursor-pointer rounded text-accent underline underline-offset-2 hover:text-foreground" onClick={adjust}>{t("peers.limits.adjust")}</button>
      {help && <span role="status" className="basis-full text-muted">{open ? t("peers.limits.openOnHost", { host, setting: t("peers.policy.maxOpenAsks") }) : t("peers.limits.onHost", { host, setting: t(notice.wake ? "peers.policy.tellWakesPerHour" : "peers.policy.asksPerHour") })}</span>}
    </div>
  );
}

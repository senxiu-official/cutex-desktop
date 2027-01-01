import { ICONS } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { useApp } from "../store";
import { directPeerHost, directSenderSession } from "../lib/directSender";
import { peerHostIn } from "../lib/crossHost";
import { hostDaemon } from "../lib/hostScope";
import { peerNoticeLine, type PeerNotice } from "../lib/peerNotice";
import { effectiveAvatar } from "../lib/sessionAvatarShape";
import { Avatar } from "./Avatar";
import { PeerDirectoryAvatar, useVisiblePeerAgent } from "./PeerAvatar";
import { SystemAvatar } from "./SystemAvatar";

type Source = NonNullable<PeerNotice["source"]>;

/** A peer label is never a navigation key. Use the receiving host's authorized
 * directory only as a fallback picture and name, never as a clickable target. */
export function PeerNoticeSender({ source, hostId }: { source: Source; hostId: string }) {
  const { t } = useI18n();
  const { instanceId, sessionId: id } = source;
  // A missing display label does not revoke a projected identity. A missing
  // instance or a reference back to the receiver must never select a member.
  const remote = useApp(s => {
    if (!instanceId) return null;
    // A queue can have a focus host without the connection list. Its own
    // daemon still identifies it, but another host needs the full view.
    const receiver = s.hosts?.active === hostId ? s.daemon : s.hosts?.hosts && hostDaemon(s, hostId);
    return receiver?.kind === "connected" && receiver.instanceId === instanceId ? null : instanceId;
  });
  const host = useApp(s => remote ? peerHostIn(s, remote, { unique: true })?.label?.trim() || source.hostLabel : null);
  const hostOf = (s: ReturnType<typeof useApp.getState>) => {
    if (!host || !id) return null;
    const direct = directPeerHost(s, remote, id);
    return direct === hostId ? null : direct;
  };
  const direct = useApp(hostOf);
  const session = useApp(s => direct && id ? directSenderSession(s, direct, id) : null);
  const peer = useVisiblePeerAgent(hostId, remote, remote && !session ? id : null);
  if (!id || !remote) {
    const origin = host ? t("systemNotice.peerOrigin", { host }) : undefined;
    return <span className="inline-flex min-w-0 shrink items-center gap-1.5 font-medium" data-tip={origin} aria-description={origin}>
      <SystemAvatar kind="cutex" size={16} /><span className="truncate">{host ? t("systemNotice.peerSystem") : t("systemTip.notice")}</span>
    </span>;
  }
  const member = session?.displayName || peer?.name || source.displayName || t("agentIdentity.role.member");
  const label = host ? t("systemNotice.peerFrom", { host, member }) : t("systemNotice.peerFromOther", { member });
  const face = session && direct
    ? <Avatar hostId={direct} seed={id} name={member} avatar={effectiveAvatar(session)} avatarMode={session.avatarMode} size={16} />
    : <PeerDirectoryAvatar hostId={hostId} peerId={remote} agent={peer} name={member} />;
  const content = <>{face}<span className="truncate">{label}</span></>;
  const style = "inline-flex min-w-0 shrink items-center gap-1.5 font-medium text-foreground";
  if (!direct || !session) return <span className={style} title={label}>{content}</span>;
  return <button type="button" role="link" data-agent-link={id} data-agent-link-host={direct} title={label}
    className={`${style} hover:text-accent hover:underline`} onClick={e => {
      e.stopPropagation();
      const s = useApp.getState();
      if (hostOf(s) === direct) void s.openAgent(id, direct);
    }}>{content}</button>;
}

export function PeerNoticeDocument({ id }: { id: string }) {
  const { t } = useI18n();
  return <span className="max-w-full truncate rounded bg-muted/10 px-1 text-xs text-foreground" data-tip={id} aria-description={id}>
    {t("systemNotice.overlengthSaved")}
  </span>;
}

export function PeerNoticeRow({ notice, hostId, onContextMenu }: { notice: PeerNotice; hostId: string; onContextMenu: React.MouseEventHandler }) {
  const { t } = useI18n();
  const line = peerNoticeLine(t, notice);
  return <div data-peer-notice={notice.kind ?? "unknown"} onContextMenu={onContextMenu}
    className="my-1 flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
    {notice.source ? <PeerNoticeSender source={notice.source} hostId={hostId} /> : <ICONS.request size={14} className="shrink-0" aria-hidden />}
    <span className="min-w-0 flex-1 basis-48 truncate" title={line}>{line}</span>
    {notice.documentId && <PeerNoticeDocument id={notice.documentId} />}
  </div>;
}

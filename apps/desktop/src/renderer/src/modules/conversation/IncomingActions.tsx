// The incoming-review card's header controls (side card `Actions`): the agent, its pause tag and the pending count
// beside the title 回退, then refresh, so the panel has a single header row (docs/ui item-with-actions §6
// #7). The count is a CountBadge, hidden at 0. 显示已处理 is at the end of the list (IncomingPanel).
import { useLayoutEffect, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { IconBtn } from "../../components/Button";
import { AgentPauseTag } from "../../components/AgentPauseParts";
import { CountBadge } from "../../components/Tag";
import { ownerWindowOf } from "../../lib/ownerWindow";
import { usePaneHeaderCompact } from "../../lib/paneHeader";
import { useI18n } from "../../i18n";
import { refreshIncoming, useIncoming } from "../../lib/incomingReview";
import { sidebarOf, useApp } from "../../store";
import type { SideBodyProps } from "../slots";

/** Below this header width the card title would give way to the agent's name and tag: they step aside instead. */
const ROOM_FOR_AGENT = 400;

export function IncomingActions({ hostId, sessionId, visible }: Pick<SideBodyProps<null>, "hostId" | "sessionId" | "visible">) {
  return hostId && sessionId ? <Head host={hostId} session={sessionId} visible={visible} /> : null;
}

/** Whether the card header (this control's row, whose width does not depend on it) has room for the agent. */
function useRoomForAgent() {
  const ref = useRef<HTMLSpanElement>(null);
  const [room, setRoom] = useState(true);
  useLayoutEffect(() => {
    const row = ref.current?.closest("[data-side-actions]")?.parentElement;
    const win = row ? ownerWindowOf(row) : null;
    if (!row || !win?.ResizeObserver) return;
    const check = () => setRoom(row.clientWidth >= ROOM_FOR_AGENT);
    check();
    const watch = new win.ResizeObserver(check);
    watch.observe(row);
    return () => watch.disconnect();
  }, []);
  return [ref, room] as const;
}

function Head({ host, session, visible }: { host: string; session: string; visible: boolean }) {
  const { t } = useI18n();
  const { enabled, page } = useIncoming(host, session, visible);
  // Short of room the card title keeps its place: the agent and its pause are in the conversation header anyway.
  const compact = usePaneHeaderCompact();
  const [ref, room] = useRoomForAgent();
  const name = useApp(s => sidebarOf(s, host)?.active.find(a => a.cutexSessionId === session)?.displayName) || session;
  const agent = room && !compact;
  const n = page?.pendingCount ?? 0;
  return <span ref={ref} className="flex min-w-0 items-center gap-1.5 text-xs" data-incoming-head="">
    {enabled && <>
      {agent && <b className="max-w-28 min-w-0 truncate font-medium" title={name}>{name}</b>}
      {agent && <AgentPauseTag hostId={host} sessionId={session} />}
      {n > 0 && <CountBadge count={n} title={t("conversation.incoming.pending", { n })} aria-label={t("conversation.incoming.pending", { n })} data-incoming-count="" />}
      <IconBtn size="sm" label={t("conversation.incoming.refresh")} onClick={() => void refreshIncoming(host, session, true)}>
        <Icon name="refresh" size="sm" />
      </IconBtn>
    </>}
  </span>;
}

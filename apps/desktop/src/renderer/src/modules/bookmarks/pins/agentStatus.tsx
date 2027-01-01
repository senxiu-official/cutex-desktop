// 智能体动态's 要处理 (owner 2026-12-14): a `conversation.status` category of this agent's open 备忘 — off the status row
// and the capsule by default (placed `off`), so it shows in the 智能体动态 card unless the owner places it. Present
// while the agent has an open one.
import { useContext, useMemo } from "react";
import { useConvViewHost } from "../../../lib/conversationScope";
import { StatusHostContext } from "../../../lib/statusListLimit";
import type { AgentAddress } from "../../../store";
import { Icon } from "@cutex-desktop/ui-icons";
import type { OwnerPinKind } from "../../../../../shared/ownerPins";
import type { StatusLine } from "../../slots";
import { openByKind, pinRows } from "./model";
import { usePins } from "./store";

export interface PinsAgentData { agent: AgentAddress; byKind: { kind: OwnerPinKind; n: number }[]; total: number }

export function usePinsAgentStatus(sessionId: string): { data: PinsAgentData; line: StatusLine } | null {
  const byHost = usePins((s) => s.byHost);
  const conversationHost = useConvViewHost(sessionId);
  const hostId = useContext(StatusHostContext) ?? conversationHost;
  const agent = useMemo(() => ({ hostId, sessionId }), [hostId, sessionId]);
  const groups = useMemo(() => openByKind(pinRows(byHost, agent)), [byHost, agent]);
  const data = useMemo(() => ({ agent, byKind: groups.map((g) => ({ kind: g.kind, n: g.rows.length })), total: groups.reduce((n, g) => n + g.rows.length, 0) }), [agent, groups]);
  if (!data.total) return null;
  const newest = groups[0]!.rows[0]!.pin.title;
  return { data, line: { icon: <Icon name="pin" size="sm" className="shrink-0 text-accent" />, text: newest, title: groups.flatMap((g) => g.rows.map((r) => r.pin.title)).join("\n") } };
}

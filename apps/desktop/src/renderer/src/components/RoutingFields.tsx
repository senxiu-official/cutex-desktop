// `approval.routingField` (contract 1.37, §34): modules' fields on one member routing approval (the agenda it goes
// under), wherever the owner decides it: 项目页 › 委托 (modules/delegations/UpgradeRouting), the 审批 page
// (modules/approvals/RoutingInbox) and the approval alarm (components/RoutingReview RoutingDecision). Each field may
// register a choice; the card sends the first one inside its 批准 request and hands the host's reply to `settle`.
import { useRef } from "react";
import { ItemBoundary } from "../modules/Outlet";
import { useHostSlotItems } from "../lib/hostSlotItems";
import type { RoutingSelection } from "../modules/slots";

export function RoutingFields({ hostId, projectId, askId, parentAskId, pending, selections }: { hostId: string; projectId: string; askId: string; parentAskId: string | null; pending: boolean; selections: Map<string, RoutingSelection> }) {
  const entries = useHostSlotItems("approval.routingField", hostId);
  if (!entries.length) return null;
  return <div className="space-y-1" data-routing-fields="">
    {entries.map(e => {
      const key = `${e.moduleId}:${e.item.id}`;
      return <ItemBoundary key={key} moduleId={e.moduleId} resetKey={`${hostId}|${askId}`}>
        <e.item.Body hostId={hostId} projectId={projectId} askId={askId} parentAskId={parentAskId} pending={pending} setSelection={selection => { if (selection) selections.set(key, selection); else selections.delete(key); }} />
      </ItemBoundary>;
    })}
  </div>;
}

/** The fields' choices of one card, keyed by field. `first()`: the choice the 批准 request carries (拒绝 carries none). */
export function useRoutingSelections() {
  const ref = useRef<Map<string, RoutingSelection> | null>(null);
  ref.current ??= new Map();
  const map = ref.current;
  return { map, first: (): RoutingSelection | undefined => map.values().next().value };
}

/** The host's `agendaSelection` in a decision's reply (null: none). */
export const agendaSelectionOf = (result: unknown): unknown => (result as { rawResult?: { agendaSelection?: unknown } } | undefined)?.rawResult?.agendaSelection ?? null;

// `delegation.context` (contract 1.37, §34): the lines modules add beside a delegation's result — in the opened card
// (DelegationDetailBody) and the delegation's detail — and the small marks in its list rows (place "row"). Each item in its own boundary (a crash shows one line). Provided
// to the card by main.tsx (lib/delegationContext), so the card does not import the module host.
import { ItemBoundary } from "../modules/Outlet";
import { useHostSlotItems } from "../lib/hostSlotItems";
import type { DelegationContextLinesProps } from "../lib/delegationContext";

export function DelegationContextSlot({ hostId, askId, projectId, place }: DelegationContextLinesProps) {
  const entries = useHostSlotItems("delegation.context", hostId);
  if (!entries.length) return null;
  const items = entries.map((e) => (
    <ItemBoundary key={`${e.moduleId}:${e.item.id}`} moduleId={e.moduleId} resetKey={`${hostId}|${askId}`}>
      <e.item.Body hostId={hostId} askId={askId} projectId={projectId} place={place} />
    </ItemBoundary>
  ));
  // A list row: the marks sit in the row's own line (no box of their own).
  if (place === "row") return <span data-delegation-context="row" className="contents">{items}</span>;
  return <div data-delegation-context="" className="min-w-0">{items}</div>;
}

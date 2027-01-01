// The delegation card's `delegation.context` outlet (contract 1.37, §34), provided by main.tsx once the module host has
// started. The card itself imports nothing of the module host: where none is provided (tests, a card rendered
// outside the app) there are no lines.
import type { ComponentType } from "react";

export interface DelegationContextLinesProps { hostId: string; askId: string; projectId: string | null; place: "card" | "detail" | "row" }

let outlet: ComponentType<DelegationContextLinesProps> | null = null;

export function provideDelegationContext(component: ComponentType<DelegationContextLinesProps> | null): void {
  outlet = component;
}

export const delegationContextOutlet = (): ComponentType<DelegationContextLinesProps> | null => outlet;

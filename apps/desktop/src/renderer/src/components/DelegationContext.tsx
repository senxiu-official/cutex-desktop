// `delegation.context` lines beside a delegation's result — in the opened card (DelegationDetailBody) and the
// delegation's detail (contract 1.37, §34). Renders the outlet the app provided (lib/delegationContext).
import { delegationContextOutlet, type DelegationContextLinesProps } from "../lib/delegationContext";

export function DelegationContextLines(props: DelegationContextLinesProps) {
  const Outlet = delegationContextOutlet();
  return Outlet ? <Outlet {...props} /> : null;
}

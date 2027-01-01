// The status mark of one stored delegation (host + id): a yielded wait for child delegations names them in the hover
// (「等全部 3 个：#a1b2c3 运行中 · …」, lib/childWait), read from the delegation's record and the store. Its own file:
// DelegationParts stays free of the store, so the node-environment tests that import it keep working.
import type { ComponentProps } from "react";
import { useChildWaitLine, useChildWaitOf } from "../lib/childWaitView";
import { DelegationStatusMark } from "./DelegationParts";

type Props = ComponentProps<typeof DelegationStatusMark> & { ask?: { hostId: string; askId: string } };

export function DelegationStatusMarkFor({ ask, ...props }: Props) {
  if (ask && props.status.cont?.kind === "children") return <ChildWaitMark {...props} ask={ask} />;
  return <DelegationStatusMark {...props} />;
}

function ChildWaitMark({ ask, ...props }: Props & { ask: { hostId: string; askId: string } }) {
  const wait = useChildWaitOf(ask.hostId, ask.askId, props.status.cont);
  const line = useChildWaitLine(ask.hostId, wait);
  return <DelegationStatusMark {...props} extraHint={line} />;
}

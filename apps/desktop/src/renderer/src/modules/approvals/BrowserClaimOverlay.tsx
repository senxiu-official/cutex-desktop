// UI review 2026-10-15 #1: the card sits in the conversation's dock above the composer (lib/conversationDock,
// normal flow, with the queue / interaction dock), never over the messages; it reserves no overlay space.
// 2026-10-17: every other pending approval of the agent (a managed / persistent service, an agent on an
// approval-gated profile, a workflow plan, …) gets the same dock card (PendingCard inline) after the
// browser ones, so the owner decides where the agent asked instead of only on 审批.
import type { ApprovalRecord } from "../../../../shared/ipc";
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { createPortal } from "react-dom";
import { useI18n } from "../../i18n";
import { approvalQueue, APPROVAL_WAIT_FEATURE, holdLeftMs } from "../../lib/approvals";
import { useListHosts, useConnectedHostData } from "../../lib/hostLists";
import { useClock, useNow } from "../../lib/time";
import { useConversationDock } from "../../lib/conversationDock";
import { featuresOf, useApp } from "../../store";
import { useConvHost } from "../../lib/conversationScope";
import type { OverlayLayout } from "../slots";
import { BrowserOpenCard } from "./BrowserOpenCard";
import { PendingCard } from "./PendingApprovalCard";
import { useBrowserIdentitiesV1 } from "../../lib/browserIdentitiesV1";

export const CLAIM_CARD_DELAY_MS = 1500;

export function BrowserClaimOverlay({ sessionId }: { sessionId: string; reserve(layout: OverlayLayout | null): void }) {
  const hostId = useConvHost();
  return <ApprovalDock key={JSON.stringify([hostId, sessionId])} hostId={hostId} sessionId={sessionId} />;
}

function ApprovalDock({ hostId, sessionId }: { hostId: string; sessionId: string }) {
  const { t } = useI18n();
  const connected = useConnectedHostData();
  const data = connected.find(d => d.hostId === hostId);
  const holds = useApp((s) => featuresOf(s, hostId).has(APPROVAL_WAIT_FEATURE));
  const identitiesV1 = useBrowserIdentitiesV1(hostId);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [expanded, setExpanded] = useState(false);
  const now = Date.now();
  const { active, folded } = approvalQueue(connected, hostId, sessionId, now, hidden, holds, identitiesV1);
  // Sample wall time on the tick that ends a wait too. The shared 30s clock may still predate the deadline.
  useNow(holds && active.some(a => holdLeftMs(a, now) !== null));
  useClock();
  const hosts = useListHosts();
  const dock = useConversationDock();
  const first = active[0];
  const more = active.length + folded.length - (first ? 1 : 0);
  useEffect(() => { if (!more) setExpanded(false); }, [more]);
  if (!dock || (!first && !more)) return null;
  const origin = { hostId, sidebar: data?.sidebar ?? null, services: data?.services, look: hosts.look(hostId), mark: false, stale: hosts.stale.has(hostId) };
  const cards = expanded ? [...active, ...folded] : active.slice(0, 1);
  return createPortal(<div className="side-col side-col-composer w-full px-4 pb-2" data-approval-queue>
    {more > 0 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
      className="ml-auto flex items-center gap-1 py-1 text-xs text-accent hover:underline">
      <Icon name={expanded ? "expand" : "collapsed"} size="xs" />
      {expanded ? t("list.fold") : first ? t("approvals.claim.more", { n: more }) : t("approvals.inline.ended", { n: more })}
    </button>}
    <div className="max-h-[40vh] space-y-2 overflow-y-auto">
      {cards.map(record => <DockCard key={record.approvalId} record={record}
        close={() => setHidden(set => new Set([...set, record.approvalId]))}>
        {record.kind === "browser_open"
          ? <BrowserOpenCard hostId={hostId} approval={record} />
          : <PendingCard variant="inline" record={record} origin={origin} />}
      </DockCard>)}
    </div>
  </div>, dock);
}

function DockCard({ record, close, children }: { record: ApprovalRecord; close(): void; children: ReactNode }) {
  const { t } = useI18n();
  const [ready, setReady] = useState(record.kind !== "browser_open");
  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => setReady(true), CLAIM_CARD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [ready]);
  if (!ready) return null;
  return <div data-browser-claim-card data-approval-kind={record.kind} className="relative rounded-xl border border-border bg-surface px-4 py-3">
    <button type="button" aria-label={t("approvals.browser.cancel")} title={t("approvals.browser.cancel")} onClick={close}
      className="absolute top-2 right-2 rounded p-0.5 text-subtle hover:bg-hover hover:text-foreground"><Icon name="close" /></button>
    {children}
  </div>;
}

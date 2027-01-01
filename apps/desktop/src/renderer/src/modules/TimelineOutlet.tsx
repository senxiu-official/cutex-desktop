// Per-item boundaries and core fallbacks for the predefined timeline slots (§3.5).
import { Fragment, useContext, type ReactNode } from "react";
import { TimelineFallbackContext as Fallback } from "./timelineFallback";
import { receivedRendererFor } from "../lib/receivedRows";
import { toolRenderersFor } from "../lib/timelineRenderers";
import { externalSubagentHistoryItem, isExternalSubagentTool } from "../lib/externalSubagentTool";
import { jobToolFailure } from "../lib/jobToolHistory";
import { useI18n } from "../i18n";
import { serviceEnvironmentHistoryItem } from "../lib/serviceEnvironmentHistory";
import type { ExternalMessage, RawItem } from "../lib/timeline";
import { PlainToolRow } from "../components/PlainToolRow";
import { AgentActionHistoryRow } from "../components/AgentActionHistoryRow";
import { agentActionHistory } from "../lib/agentActionHistory";
import { JobToolFailureRow } from "../components/JobToolFailureRow";
import { PaMemberRuntimeToolRow } from "../components/PaMemberRuntimeToolRow";
import { paMemberRuntimeHistory } from "../lib/paMemberRuntimeHistory";
import { paDirectorRuntimeHistory } from "../lib/paDirectorRuntimeHistory";
import { ItemMedia } from "../components/ItemMedia";
import { ManagementHistoryRow } from "../components/ManagementHistoryRow";
import { managementHistory } from "../lib/managementHistory";
import { ReviewedToolRow } from "../components/ReviewedToolRow";
import { reviewedToolHistory } from "../lib/reviewedToolHistory";
import { ItemBoundary } from "./Outlet";
import { TimelineViewContext, useTimelineView, type TimelineView } from "./timelineItemsView";

class TimelineBoundary extends ItemBoundary {
  declare props: ItemBoundary["props"] & { fallback: ReactNode };
  render() {
    // A renderer crash keeps the ordinary row visible as well as the standard module error/retry UI.
    return <>{super.render()}{this.state.error && this.props.fallback}</>;
  }
}

/** Rows read the view TimelineBody computed once; a row mounted elsewhere computes its own. */
function WithView({ sessionId, children }: { sessionId: string; children: (view: TimelineView) => ReactNode }) {
  const view = useTimelineView(sessionId);
  return <TimelineViewContext.Provider value={view}>{children(view)}</TimelineViewContext.Provider>;
}

function withView(sessionId: string, view: TimelineView | null, render: (view: TimelineView) => ReactNode): ReactNode {
  return view && view.sessionId === sessionId ? render(view) : <WithView sessionId={sessionId}>{render}</WithView>;
}

const resetKey = (view: TimelineView, itemId: string) => `${view.hostId}\u0000${itemId}\u0000${view.sessionId}`;

export function ReceivedOutlet({ message, sessionId, readOnly, fallback }: { message: ExternalMessage; sessionId: string; readOnly: boolean; fallback: ReactNode }) {
  return withView(sessionId, useContext(TimelineViewContext), (view) => {
    const entry = receivedRendererFor(message, view.received, view.agent);
    if (!entry) return <>{fallback}</>;
    const { Row } = entry.item;
    return (
      <Fallback.Provider value={fallback}>
        <TimelineBoundary moduleId={entry.moduleId} resetKey={resetKey(view, entry.item.id)} fallback={fallback}>
          <Row message={message} sessionId={sessionId} readOnly={readOnly} />
        </TimelineBoundary>
      </Fallback.Provider>
    );
  });
}

export function ToolOutlet({ item: source, sessionId, items: gathered }: { item: RawItem; sessionId: string; items?: readonly RawItem[] }) {
  const { t } = useI18n();
  const item = serviceEnvironmentHistoryItem(source, t);
  const items = gathered?.map(x => serviceEnvironmentHistoryItem(x, t));
  return withView(sessionId, useContext(TimelineViewContext), (view) => {
    const reviewed = reviewedToolHistory(item);
    const chain = toolRenderersFor(item, view.tools).filter(({ item: renderer }) =>
      !reviewed || (renderer.id !== "conversation.agentTools" && renderer.id !== "conversation.standardTools"));
    // A gathered row that cannot render keeps every call it stood for as a plain row.
    const plain = <>{(items ?? [item]).map((x) => {
      const history = agentActionHistory(x);
      if (history) return <AgentActionHistoryRow key={x.id} item={x} history={history} />;
      if (isExternalSubagentTool(x)) return <PlainToolRow key={x.id} item={externalSubagentHistoryItem(x)} />;
      const failure = jobToolFailure(x);
      if (failure) return <JobToolFailureRow key={x.id} item={x} outcome={failure} />;
      const paRuntime = paMemberRuntimeHistory(x) ?? paDirectorRuntimeHistory(x);
      if (paRuntime) return <PaMemberRuntimeToolRow key={x.id} item={x} history={paRuntime} />;
      const management = managementHistory(x);
      if (management) return <ManagementHistoryRow key={x.id} item={x} history={management} />;
      const receipt = x === item ? reviewed : reviewedToolHistory(x);
      if (receipt) return <ReviewedToolRow key={x.id} item={x} history={receipt} hostId={view.hostId} />;
      return <Fragment key={x.id}><PlainToolRow item={x} /><ItemMedia item={x} hostId={view.hostId} /></Fragment>;
    })}</>;
    // Each renderer's fallback (what it shows when it passes, or under a crash) is the next matching renderer.
    const from = (i: number): ReactNode => {
      const entry = chain[i];
      if (!entry) return plain;
      const { Row } = entry.item;
      const fallback = from(i + 1);
      return (
        <Fallback.Provider value={fallback}>
          <TimelineBoundary moduleId={entry.moduleId} resetKey={resetKey(view, entry.item.id)} fallback={fallback}>
            <Row item={item} sessionId={sessionId} {...(items ? { items } : {})} />
          </TimelineBoundary>
        </Fallback.Provider>
      );
    };
    return from(0);
  });
}

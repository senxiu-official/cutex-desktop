// The 个人助理 surface (owner 2026-11-29: the former 个人助理 page and 今日 Shelf as one) — on the right as this pane (the
// conversation's Shelf; a context-following project view shows the same for an assistant: ProjectView finds this kind
// through the slot), in the main area as the page (./AssistantsPage). Its scope (全部 or one assistant, ./alauneScope)
// and its tabs (./shelfModel) are each place's own. The band of narrow windows is ./TodayBand; helpers in ./todayModel.
import { useEffect, useMemo, type ReactNode } from "react";
import type { AgentLayoutProps, SideBodyProps } from "../slots";
import { usePa } from "../../lib/personalAssistantStore";
import { AllShelf } from "./AllShelf";
import { ShelfFirstRun, TodayShelf } from "./TodayShelf";
import { setTodayPaneShown, type TodayState } from "./todayModel";
import { useDefaultAssistantRef } from "./defaultAssistant";
import { ShelfStoreContext, useMainShelf, usePaShelf } from "./shelfModel";
import { AlaUnePlaceContext, applyAsk, askFromParams, convKey, followTarget, resolveAlaUne, scopeFor, useAlaUneScopes, type AlaUnePlacement } from "./alauneScope";

export function TodayPaneBody({ instance, hostId, sessionId, visible }: Pick<SideBodyProps<TodayState>, "instance" | "hostId" | "sessionId" | "visible">) {
  const byHost = usePa((s) => s.byHost);
  const stored = useDefaultAssistantRef();
  const conv = convKey(hostId, sessionId);
  // On screen with an assistant: the narrow window's band steps back (./TodayBand).
  const shown = visible !== false && !!followTarget("shelf", byHost, hostId, sessionId, stored);
  useEffect(() => {
    setTodayPaneShown(instance.id, shown);
    return () => setTodayPaneShown(instance.id, false);
  }, [instance.id, shown]);
  // Opened with an ask (an entry: a 个人助理 row's 定期任务 / 设置 / 权限, 需要你, 管理个人助理 …): this conversation's scope
  // and tab.
  const state = instance.state ?? {};
  useEffect(() => {
    const ask = askFromParams(state);
    if (ask) applyAsk("shelf", ask, conv);
  }, [state.at]); // eslint-disable-line react-hooks/exhaustive-deps -- a new ask carries a new `at`
  return <AlaUne placement="shelf" hostId={hostId} sessionId={sessionId} />;
}

/**
 * The 「{{agent}}」 page's layout for an assistant's own conversation (`agent.layout`, owner 2026-12-17): this surface
 * as it is on the right, with the page's 进展 as the tab after 今日. Its scope picker still shows 全部 or another
 * assistant (then without 进展: that is this conversation's).
 */
export function PaAgentLayout({ hostId, sessionId, progress, visible }: AgentLayoutProps) {
  // On screen: the narrow window's band steps back (./TodayBand), as for the pane.
  const shown = visible !== false;
  useEffect(() => {
    setTodayPaneShown(AGENT_PAGE_INSTANCE, shown);
    return () => setTodayPaneShown(AGENT_PAGE_INSTANCE, false);
  }, [shown]);
  return <AlaUne placement="shelf" hostId={hostId} sessionId={sessionId} progress={progress} />;
}
const AGENT_PAGE_INSTANCE = "conversation.agentView";

/** The surface in a place: 全部, the chosen assistant or the one the place follows; the first-run card without any. */
export function AlaUne({ placement, hostId, sessionId, progress }: { placement: AlaUnePlacement; hostId: string | null; sessionId: string | null; progress?: ReactNode }) {
  const byHost = usePa((s) => s.byHost);
  const stored = useDefaultAssistantRef();
  const conv = convKey(hostId, sessionId);
  const scope = useAlaUneScopes((s) => scopeFor(s, placement, conv));
  const shown = useMemo(() => resolveAlaUne(scope, followTarget(placement, byHost, hostId, sessionId, stored), byHost), [scope, placement, byHost, hostId, sessionId, stored]);
  const place = useMemo(() => ({ placement, conv }), [placement, conv]);
  return (
    <AlaUnePlaceContext.Provider value={place}>
      <ShelfStoreContext.Provider value={placement === "main" ? useMainShelf : usePaShelf}>
        {shown?.kind === "all" ? <AllShelf /> : shown ? <TodayShelf hostId={shown.hostId} assistant={shown.assistant} own={shown.own} progress={progress} /> : <ShelfFirstRun />}
      </ShelfStoreContext.Provider>
    </AlaUnePlaceContext.Provider>
  );
}

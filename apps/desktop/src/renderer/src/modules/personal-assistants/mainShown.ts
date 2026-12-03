// What the 个人助理 page (the main area's surface) shows: 全部, the chosen assistant or the default one — the page's head
// (./PaHead) and its body (./TodayPane AlaUne) resolve it the same way. Non-component file (Fast Refresh).
import { useMemo } from "react";
import { usePa } from "../../lib/personalAssistantStore";
import { useDefaultAssistantRef } from "./defaultAssistant";
import { followTarget, resolveAlaUne, scopeFor, useAlaUneScopes, type AlaUneShown } from "./alauneScope";

export function useMainShown(): AlaUneShown | null {
  const byHost = usePa((s) => s.byHost);
  const stored = useDefaultAssistantRef();
  const scope = useAlaUneScopes((s) => scopeFor(s, "main", null));
  return useMemo(() => resolveAlaUne(scope, followTarget("main", byHost, null, null, stored), byHost), [scope, byHost, stored]);
}

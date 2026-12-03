// The 独立智能体 group's filter, live (lib/standaloneFilter): its choices from the group's agents and the hosts' PA lists,
// the owner's choice for the group (prefs `standaloneFilters`), and which rows it keeps. The open agent always stays
// (choosing a filter never hides the conversation the owner is in).
import { useMemo } from "react";
import { hostKey } from "./hostKeys";
import { usePaAgentsVersion } from "./paNames";
import { useUiPrefs } from "./prefs";
import type { AgentRow, SidebarGroup } from "./sidebar";
import { effectiveStandaloneFilter, matchesStandaloneFilter, standaloneFilterOptions, type StandaloneFilter, type StandaloneFilterOptions } from "./standaloneFilter";

export interface StandaloneFilterView {
  /** null: no row (not the independent group, or none of its agents was made by a PA). */
  options: StandaloneFilterOptions | null;
  filter: StandaloneFilter;
  keep(row: AgentRow): boolean;
}

/** `group`: the independent group (anything else, or null: no filter); `hostId`: its host; `selected`: the open agent's host key. */
export function useStandaloneFilter(group: SidebarGroup | null, hostId: string, selected: string | null): StandaloneFilterView {
  const version = usePaAgentsVersion((s) => s.version);
  const stored = useUiPrefs().standaloneFilters?.[hostKey(hostId, group?.id ?? "")];
  const options = useMemo(
    () => (group?.kind === "independent" ? standaloneFilterOptions([...group.online, ...group.offline], hostId) : null),
    [group, hostId, version], // eslint-disable-line react-hooks/exhaustive-deps -- `version`: the PA lists moved
  );
  const filter = effectiveStandaloneFilter(stored, options);
  return useMemo(
    () => ({ options, filter, keep: (row: AgentRow) => filter === "all" || hostKey(row.hostId ?? hostId, row.id) === selected || matchesStandaloneFilter(row, hostId, filter) }),
    [options, filter, hostId, selected],
  );
}

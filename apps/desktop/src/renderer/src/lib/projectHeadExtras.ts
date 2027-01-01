// App-internal (built-in modules only, not the public module contract; like lib/projectPages setProjectTabBefore): a
// small control a built-in module puts at the end of the 项目 page's title bar, e.g. 构筑's current loadout with its
// quick switch (owner 2026-12-18). Registered once at module load; it decides itself whether to show (its host's
// capability, its own reads) and returns null otherwise. A narrow head leaves it out (the tabs need the room).
import type { ComponentType } from "react";

export interface ProjectHeadExtraProps { hostId: string; projectId: string }
const extras: { id: string; Component: ComponentType<ProjectHeadExtraProps> }[] = [];

export function setProjectHeadExtra(id: string, Component: ComponentType<ProjectHeadExtraProps>): void {
  const at = extras.findIndex((e) => e.id === id);
  if (at >= 0) extras[at] = { id, Component };
  else extras.push({ id, Component });
}

export const projectHeadExtras = (): readonly { id: string; Component: ComponentType<ProjectHeadExtraProps> }[] => extras;

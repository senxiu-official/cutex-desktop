// A module's `project.tab` body (docs/desktop-modules.md §21) in its own error boundary: a page of its own (成果, 服务,
// another module's tab) or a part of a fixed page (委托树 in 委托, 可见用户 in 设置).
import { ItemBoundary } from "../../Outlet";
import type { ProjectTabEntry } from "../../../lib/projectTabs";

export function ModuleTabBody({ entry, hostId, projectId }: { entry: ProjectTabEntry; hostId: string; projectId: string }) {
  const Body = entry.item.Body;
  return (
    <ItemBoundary moduleId={entry.moduleId} resetKey={`${hostId}|${projectId}`}>
      <Body hostId={hostId} projectId={projectId} />
    </ItemBoundary>
  );
}

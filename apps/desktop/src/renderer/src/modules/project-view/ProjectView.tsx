// A saved 项目视图 pane (before 2026-12-03) opens the project page in its place (owner 2026-12-03: every entry goes to
// the project page): the same Shelf page, its project or following, then the old pane closes.
import { useEffect, useRef } from "react";
import { openProjectInShelf } from "../../lib/projectFollow";
import type { SideBodyProps } from "../slots";
import type { ViewState } from "./model";

export function ProjectViewBody(props: SideBodyProps<ViewState>) {
  const done = useRef(false);
  const { hostId, projectId } = props.instance.state;
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    openProjectInShelf(hostId && projectId ? { hostId, projectId } : null, { open: props.open });
    props.close();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on the first mount
  return <div className="h-full" data-project-view-redirect="" />;
}

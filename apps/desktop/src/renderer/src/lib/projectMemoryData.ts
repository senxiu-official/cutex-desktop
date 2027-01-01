// A project's memory view, read through the target host (项目 › 记忆 and a 个人助理's 记忆 › 家项目记忆).
import { useCallback, useEffect, useRef, useState } from "react";
import type { ProjectMemoryView } from "../../../shared/ipc";
import { useTargetApi } from "./targetHost";

/** The project's memory view (undefined: loading, null: unavailable) and a reload (after an edit). */
export function useProjectMemory(projectId: string): { memory: ProjectMemoryView | null | undefined; reload(): void } {
  const api = useTargetApi();
  const [memory, setMemory] = useState<ProjectMemoryView | null | undefined>(undefined);
  // The latest read wins (a reload after an edit can overlap an earlier one).
  const n = useRef(0);
  const reload = useCallback(() => {
    const mine = ++n.current;
    api.projectMemory(projectId).then((m) => mine === n.current && setMemory(m), () => mine === n.current && setMemory(null));
  }, [api, projectId]);
  useEffect(reload, [reload]);
  return { memory, reload };
}

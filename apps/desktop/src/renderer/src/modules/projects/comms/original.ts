import type { DaemonApi } from "../../../../../shared/ipc";
import type { Assignment, Result } from "./model";

export interface Original { text: string; next?: number | null; revision?: number }

/** Read-only detail. A retry can replace the answer between two clicks, even on the same ask. */
export async function original(
  api: Pick<DaemonApi, "ask" | "askAnswer" | "artifact">,
  row: Assignment | Result,
  valid: () => boolean,
  previous?: Original,
): Promise<Original | null> {
  const { askId } = row.ask;
  if (row.kind === "assignment") {
    const detail = await api.ask(askId);
    if (!valid() || detail?.askId !== askId || !detail.body || detail.targetCutexSessionId !== row.to) return null;
    if (!detail.body.textArtifact) return detail.body.text ? { text: detail.body.text } : null;
    const file = await api.artifact(detail.body.textArtifact);
    return file?.encoding === "utf8" ? { text: file.content } : null;
  }
  const cursor = previous?.next ?? 0;
  const page = await api.askAnswer(askId, cursor || undefined);
  if (!page || page.askId !== askId || page.answerId !== row.answerId || page.cursor !== cursor ||
    (previous && page.revision !== previous.revision) ||
    (page.nextCursor !== null && !(page.nextCursor > cursor))) return null;
  return { text: (previous?.text ?? "") + page.text, next: page.nextCursor, revision: page.revision };
}

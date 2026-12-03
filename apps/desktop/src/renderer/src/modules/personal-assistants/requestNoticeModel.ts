// Pure helpers of the request bubble (RequestNoticeRow), outside the component file for Fast Refresh.
import type { MessageKey } from "../../i18n";
import type { TagTone } from "../../components/Tag";
/** When the request was sent on (lib/bubbleTime). */
export { bubbleTime as noticeTime } from "../../lib/bubbleTime";

/** A request state as its tag in the bubble and in the update line (keys of `personal-assistants.notice.state.*`). */
export const REQUEST_STATE_TAG: Record<string, readonly [MessageKey, TagTone]> = {
  awaitingOwner: ["personal-assistants.notice.state.awaitingOwner", "attention"],
  queued: ["personal-assistants.notice.state.queued", "attention"],
  accepted: ["personal-assistants.notice.state.accepted", "ok"],
  clarification: ["personal-assistants.notice.state.clarification", "attention"],
  declined: ["personal-assistants.notice.state.declined", "neutral"],
  completed: ["personal-assistants.notice.state.completed", "ok"],
  cancelled: ["personal-assistants.notice.state.cancelled", "danger"],
};

const UPDATE_KIND: Record<string, MessageKey> = {
  accept: "personal-assistants.notice.update.accept",
  clarify: "personal-assistants.notice.update.clarify",
  decline: "personal-assistants.notice.update.decline",
  progress: "personal-assistants.notice.update.progress",
  report: "personal-assistants.notice.update.report",
  directorChanged: "personal-assistants.notice.update.directorChanged",
};

/** What an update says happened (a settled stop by its outcome); a kind this app does not know reads 更新. */
export function updateKindKey(kind: string, stopOutcome: string | null): MessageKey {
  if (kind === "withdrawal") return stopOutcome === "partiallyOccurred" ? "personal-assistants.notice.update.partiallyOccurred" : "personal-assistants.notice.update.stopped";
  return UPDATE_KIND[kind] ?? "personal-assistants.notice.update.response";
}

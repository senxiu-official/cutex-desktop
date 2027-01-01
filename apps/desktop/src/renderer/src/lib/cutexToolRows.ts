// cutex's own tools that have no row family of their own: the shared table (cutex-client toolRows/cutexCalls), read
// by the timeline's one-line task row (components/TaskRows, verb "cutex") and a personal assistant's chat line
// (lib/paChat). Words: taskrow.cutex.<key>; results: taskrow.cutex.sum.<key>; icon: EVENT_ICONS[call.event].
export {
  callSummaryKey, callWordsKey, cutexToolCall, cutexToolRowNames, fillToolPhrase, hasCutexToolRow,
  type CutexCallEvent, type CutexToolCall, type CutexToolSummary,
} from "@cutex-desktop/cutex-client/toolRows";

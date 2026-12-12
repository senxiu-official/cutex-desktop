// The conversation's event vocabulary (owner 2026-12-03): ONE icon per kind of event, the same in 历史 (timeline
// rows), 接下来 (the queue / next-up rows) and 通知 (notification cards, toasts). The icons come from the shared icon
// table (@cutex-desktop/ui-icons EVENT_ICONS, docs/design/icon-vocabulary.md): 委托 ArrowLeftRight, 成果 FileText (one
// item; 成果库 FileStack), 记忆 BookMarked, 备忘 StickyNote. A new kind of event adds a line there, not an icon here.
//
// Rules (docs/design/event-vocabulary.md):
// - What happened is an icon + words (「委托 X」, 「给 X 留言」): the icon names the kind, the words say it.
// - A chip (Tag) only qualifies an event: how it was delivered or where it stands — 唤醒, 需回复, 紧急, 已降级, 修订,
//   为你, a request's state. Never the kind itself (a plain 留言 has no chip; 唤醒 is the one delivery chip).
// - Who sent it: an agent's avatar, or the app logo for cutex itself (闹钟, 委托系统, Cutex 系统 — SystemAvatar).
import type { LucideIcon } from "lucide-react";
import { EVENT_ICONS, type EventIconKind } from "@cutex-desktop/ui-icons/table";
import type { TaskVerb } from "./taskRows";

export type EventKind = EventIconKind;

export { EVENT_ICONS };

/** The kind of a task / delegation / agent tool row (components/TaskRows), by its verb. */
export function taskVerbEvent(verb: TaskVerb, cutexEvent?: EventKind): EventKind {
  if (verb === "cutex") return cutexEvent ?? "task";
  switch (verb) {
    case "tell": case "tellRevision": return "message";
    case "alarmSet": return "alarm";
    case "ownerNotify": return "ownerNotice";
    case "agentCreate": return "agentCreate";
    case "agentArchive": return "agentArchive";
    case "questionAnswer": return "delegationQuestion";
    case "delegationRead": case "overlengthRead": case "read": return "read";
    case "delegationProgress": case "delegationDetails": return "delegationState";
    // The removed task service's assignments read as 委托 (owner 2026-12-05, GLOSSARY), with its icon.
    case "assign": case "received": case "changesRequested":
    case "delegate": case "delegationWait": case "delegationStop": case "delegationClose": case "delegationAccept":
    case "delegationAbandon": case "delegationChanges": case "delegationReopen": case "delegationResume": case "delegationAwait":
      return "delegation";
    default: return "task";
  }
}

export const eventIcon = (kind: EventKind): LucideIcon => EVENT_ICONS[kind];

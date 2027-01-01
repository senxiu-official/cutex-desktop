import type { IconName } from "@cutex-desktop/ui-icons";
import type { MessageKey } from "../i18n";
import type { MessageFold } from "./foldView";
import type { RevertTexts } from "./runtimeWording";

export type MessageActionId = "copy" | "quote" | "fold" | "editResend" | "fork" | "revert" | "revertFiles";
export interface MessageAction {
  id: MessageActionId;
  label: string;
  icon: IconName;
  info?: string;
  blocked?: string | null;
  armed?: string;
  history?: boolean;
}

interface MessageState {
  kind: "agent" | "user" | "sent" | "received";
  text: string;
  readOnly?: boolean;
  turnId: string | null;
  nextTurnId?: string | null;
  count: number;
  fold?: { folded: boolean } | null;
  texts: RevertTexts;
  canFork?: boolean;
  canRevert: boolean;
  canRewindFiles?: boolean;
  forkBlocked?: string | null;
  blocked?: string | null;
}

export function messageFoldAction(fold?: MessageFold) {
  if (fold?.overflowing) return { folded: true, toggle: () => fold.setFolded(false) };
  if (fold?.canFold) return { folded: false, toggle: () => fold.setFolded(true) };
  return null;
}

export function messageActions(state: MessageState, translate: (key: MessageKey, vars?: Record<string, string | number>) => string): MessageAction[] {
  const actions: MessageAction[] = [];
  if (state.text) actions.push({ id: "copy", label: translate("reply.copy"), icon: "copy" });
  if (state.text && !state.readOnly) actions.push({ id: "quote", label: translate("reply.quote"), icon: "quote" });
  if (state.fold) actions.push({ id: "fold", label: translate(state.fold.folded ? "fold.unfold" : "fold.fold"), icon: state.fold.folded ? "expandAll" : "collapseAll" });
  if (state.readOnly || !state.turnId) return actions;
  const count = { n: state.count };
  if (state.kind === "user" && state.canRevert) {
    actions.push({
      id: "editResend", label: translate("menu.editResend"), icon: "editResend", history: true,
      blocked: state.blocked, info: translate(state.texts.editResendHint), armed: translate("reply.editResendArmed", count),
    });
  }
  if (state.kind !== "agent") return actions;
  if (state.canFork) {
    actions.push({
      id: "fork", label: `${translate("menu.forkAgent")}…`, icon: "fork", history: true,
      blocked: state.forkBlocked, info: translate("reply.fork"),
    });
  }
  if (state.canRevert && state.nextTurnId) {
    actions.push({
      id: "revert", label: translate("reply.revert"), icon: "history", history: true,
      blocked: state.blocked, info: translate(state.texts.revertHint, count), armed: translate("reply.revertArmed", count),
    });
    if (state.canRewindFiles) actions.push({
      id: "revertFiles", label: translate("reply.revertWithFiles"), icon: "revertFiles", history: true,
      blocked: state.blocked, info: translate("reply.revertFilesHint", count), armed: translate("reply.revertFilesArmed", count),
    });
  }
  return actions;
}

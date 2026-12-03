// The 个人助理 window-bar entry's icon (owner 2026-11-29): the count badge keeps the top right, so while it shows
// (requests waiting, ./useAssistantsBadge) the 十字星 sits bottom right; with no count it is at S1 top right. Both styles.
import type { ComponentProps } from "react";
import { AssistantIcon } from "../../components/AgentIcons";
import { useAssistantsWaiting } from "./useAssistantsBadge";

export function AssistantNavIcon(p: Omit<ComponentProps<typeof AssistantIcon>, "star">) {
  return <AssistantIcon {...p} star={useAssistantsWaiting() > 0 ? "bottom" : "top"} />;
}

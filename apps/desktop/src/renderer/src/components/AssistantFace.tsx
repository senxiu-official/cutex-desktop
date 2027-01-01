// A 个人助理's face where the surface knows the assistant, not an agent row (需要你, the home 需要你 widget): its agent's
// avatar from the one source (lib/agentAvatar), so a change in its 头像 shows here at once; the assistant icon only
// until its agent is known on this device.
import { Avatar } from "./Avatar";
import { AssistantIcon } from "./AgentIcons";
import { useAgentAvatar } from "../lib/agentAvatar";

export function AssistantFace({ hostId, name, sessionId, size }: { hostId?: string; name: string; sessionId: string | null | undefined; size: number }) {
  const avatar = useAgentAvatar(sessionId, hostId);
  if (!sessionId || avatar === undefined) {
    return <span className="flex shrink-0 items-center justify-center rounded-full bg-attention-soft text-warn-text" style={{ width: size, height: size }} data-need-assistant=""><AssistantIcon size={Math.round(size * 0.54)} /></span>;
  }
  return <span className="inline-flex shrink-0" data-need-assistant="avatar"><Avatar hostId={hostId} name={name} avatar={avatar} seed={sessionId} size={size} /></span>;
}

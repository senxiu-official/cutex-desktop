// Agent-role icons (lib/agentIconStyle, lib/agentIconShapes): one component per role, lucide-compatible
// (size / strokeWidth / className, 24 grid, currentColor), so a module can register it where it would register a
// lucide icon (nav.primary, conversation.status, side.component) and it follows 图标风格 as it renders.
// Not swapped (owner study §9): the owner, groups of agents, the Director's crown, the Operator's shield.
import type { SVGProps } from "react";
import { Bot, BotMessageSquare, User, UserPlus, type LucideIcon } from "lucide-react";
import { MAID_GLYPHS, MAID_STROKE_RATIO, PERSON_STAR, PERSON_STAR_LOW, type GlyphElement } from "../lib/agentIconShapes";
import { useAgentIconStyle } from "../lib/agentIconStyle";

type IconProps = Omit<SVGProps<SVGSVGElement>, "ref"> & { size?: number | string; strokeWidth?: number | string; absoluteStrokeWidth?: boolean };

function Glyph({ els, name, size = 24, strokeWidth = 2, className, absoluteStrokeWidth: _abs, ...rest }: IconProps & { els: readonly GlyphElement[]; name: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-agent-icon={name}
      className={`lucide${className ? ` ${className}` : ""}`}
      {...rest}
    >
      {els.map((e, i) => ("d" in e ? <path key={i} d={e.d} /> : <rect key={i} {...e.rect} />))}
    </svg>
  );
}

/** The bow set: stroke 1.5 at lucide's 2 (owner 2026-11-29), scaled the same way from a caller's width. */
const maidStroke = (w: IconProps["strokeWidth"]) => Number(w ?? 2) * MAID_STROKE_RATIO;

export function MaidAgentIcon({ strokeWidth, ...p }: IconProps) {
  return <Glyph {...p} strokeWidth={maidStroke(strokeWidth)} els={MAID_GLYPHS.agent} name="maid-agent" />;
}
export function MaidNewAgentIcon({ strokeWidth, ...p }: IconProps) {
  return <Glyph {...p} strokeWidth={maidStroke(strokeWidth)} els={MAID_GLYPHS.newAgent} name="maid-new-agent" />;
}
/** Where the personal assistant's 十字星 sits: top right (S1), or bottom right where a count badge takes the top right. */
type StarCorner = "top" | "bottom";
export function MaidAssistantIcon({ strokeWidth, star = "top", ...p }: IconProps & { star?: StarCorner }) {
  return star === "bottom"
    ? <Glyph {...p} strokeWidth={maidStroke(strokeWidth)} els={MAID_GLYPHS.assistantStarLow} name="maid-assistant" data-star="bottom" />
    : <Glyph {...p} strokeWidth={maidStroke(strokeWidth)} els={MAID_GLYPHS.assistant} name="maid-assistant" data-star="top" />;
}
export function MaidSubagentIcon({ strokeWidth, ...p }: IconProps) {
  return <Glyph {...p} strokeWidth={maidStroke(strokeWidth)} els={MAID_GLYPHS.subagent} name="maid-subagent" />;
}
/** Default theme personal assistant: a person + the 十字星 (the bell is gone, owner 2026-11-28). */
export function PersonStarIcon({ star = "top", ...p }: IconProps & { star?: StarCorner }) {
  return <Glyph {...p} els={star === "bottom" ? PERSON_STAR_LOW : PERSON_STAR} name="person-star" data-star={star} />;
}

/** A default lucide icon, marked like the others so a test can tell which one a surface shows. */
function Lucide({ icon: I, name, ...p }: IconProps & { icon: LucideIcon; name: string }) {
  return <I {...(p as object)} data-agent-icon={name} />;
}

/** One agent (转为智能体, 智能体 submenu, project cards, background work, approval source, settings effect marks). */
export function AgentIcon(p: IconProps) {
  return useAgentIconStyle() === "maid" ? <MaidAgentIcon {...p} /> : <Lucide {...p} icon={Bot} name="bot" />;
}
/** The sidebar's 独立智能体 group: a person by default. */
export function StandaloneAgentsIcon(p: IconProps) {
  return useAgentIconStyle() === "maid" ? <MaidAgentIcon {...p} /> : <Lucide {...p} icon={User} name="user" />;
}
/** 新建智能体 (title bar / nav) and 添加成员. */
export function NewAgentIcon(p: IconProps) {
  return useAgentIconStyle() === "maid" ? <MaidNewAgentIcon {...p} /> : <Lucide {...p} icon={UserPlus} name="user-plus" />;
}
/** A personal assistant: the 十字星 on a person, or on the bow; `star="bottom"` where a count badge covers the top right. */
export function AssistantIcon(p: IconProps & { star?: StarCorner }) {
  return useAgentIconStyle() === "maid" ? <MaidAssistantIcon {...p} /> : <PersonStarIcon {...p} />;
}
/** A subagent (status chip, timeline rows, project stream). */
export function SubagentIcon(p: IconProps) {
  return useAgentIconStyle() === "maid" ? <MaidSubagentIcon {...p} /> : <Lucide {...p} icon={Bot} name="bot" />;
}
/** A subagent's side thread (its launcher). */
export function SubagentThreadIcon(p: IconProps) {
  return useAgentIconStyle() === "maid" ? <MaidSubagentIcon {...p} /> : <Lucide {...p} icon={BotMessageSquare} name="bot-message-square" />;
}

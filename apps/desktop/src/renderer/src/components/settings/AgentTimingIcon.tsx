import { BotOff, Zap } from "lucide-react";
import { ICONS, Icon } from "@cutex-desktop/ui-icons";
import type { SettingsAgents } from "../../lib/settingsNav";
import { AgentIcon } from "../AgentIcons";

/** One 16 px marker; its 8 px corner badge has its own background to stay readable. */
export function AgentTimingIcon({ timing }: { timing: SettingsAgents | "mixed" }) {
  if (timing === "none") return <BotOff size={14} aria-hidden />;
  if (timing === "mixed") return <Icon name="mixed" />;
  // newAgents has its own plus: with the restart arrow it looked the same as 下次启动生效 (Director 2026-12-31).
  const Badge = timing === "now" || timing === "chatsNow" ? Zap : timing === "access" ? ICONS.credential : timing === "newAgents" ? ICONS.add : ICONS.retry;
  // chatsNow names quick chats, not agents (owner 2026-11-24: the agent glyph made 自动标题 read as an agent setting).
  const Subject = timing === "chatsNow" ? ICONS.quickChat : AgentIcon;
  return <span aria-hidden className="relative inline-flex h-4 w-4 shrink-0" data-agent-timing-icon={timing}>
    <Subject size={14} className="absolute top-0 left-0" />
    <Badge size={8} strokeWidth={2.5} className="absolute right-0 bottom-0 rounded-full bg-surface ring-1 ring-surface" data-timing-badge />
  </span>;
}

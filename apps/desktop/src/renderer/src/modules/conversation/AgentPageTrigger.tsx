// 「{{agent}}页」 in the conversation's quick bar (owner 2026-12-21: 左上快捷栏保留全部入口 + 加「智能体页」): no list of its
// own, a click opens the agent page in the Shelf (./AgentView, the selected agent's; like 开始 › 试试 › {{agent}}页).
// Drawn like the bar's other entries where it stands: a labelled chip in the history's strip, an icon in the composer's row.
import { ICONS } from "@cutex-desktop/ui-icons";
import type { GutterTriggerProps } from "../slots";
import { useI18n } from "../../i18n";
import { openSide } from "../../lib/sideOpen";
import { AGENT_VIEW } from "./agentViewItem";

function openAgentPage(): void {
  openSide(AGENT_VIEW, {}, { focus: true, reveal: true });
}

export function AgentPageTrigger({ where, toggle }: GutterTriggerProps) {
  const { t } = useI18n();
  const title = t("conversation.agentPage.quickBar");
  const Glyph = ICONS.agentView;
  // toggle: the folded strip's list closes (an entry without a list opens no popover).
  const open = () => { toggle(); openAgentPage(); };
  // In the strip a labelled chip like 要处理 / 变量 beside it; in the composer's row an icon like the others there.
  return where === "gutter" ? (
    // components/gutter/GutterChipTrigger's look, without its popup semantics (this one opens a page).
    <button type="button" onClick={open} data-tip={title} aria-label={title} data-agent-page-quick=""
      className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-subtle hover:bg-hover hover:text-muted">
      <Glyph size={14} />
      <span>{title}</span>
    </button>
  ) : (
    <button type="button" onClick={open} data-tip={title} aria-label={title} data-agent-page-quick=""
      className="flex h-6 items-center rounded-md px-1 text-subtle hover:bg-surface-2 hover:text-foreground">
      <Glyph size={14} />
    </button>
  );
}

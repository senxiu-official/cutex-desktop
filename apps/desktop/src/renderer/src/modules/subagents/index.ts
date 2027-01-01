// 子 agent (collab sub-agents at work): its status category, and a sub-agent's thread as a right-side card.

import { ClaudeAgentRow, CollabRow } from "./CollabRow";
import { isClaudeAgentTool } from "../../lib/claudeTasks";
import { defineModule } from "../slots";
import { SubagentsBody, SubagentsMeta, SubagentsStatusBar } from "./SubagentsStatus";
import { SubagentThreadBody } from "./SubagentThread";
import { parseThreadParams, restoreThread, useThreadTab } from "./threadState";
import { useSubagentsStatus } from "./useSubagentsStatus";
import { SubagentIcon, SubagentThreadIcon } from "../../components/AgentIcons";
import { lazyPage } from "../../lib/lazyPage";

// Loaded on first open (lib/lazyPage).
const SubagentLimitSection = lazyPage(() => import("./SubagentLimitSection").then((m) => m.SubagentLimitSection));

export default defineModule({
  id: "subagents",
  titleKey: "subagents.title",
  descriptionKey: "subagents.description",
  contributes: {
    "timeline.tool": [
      { id: "subagents.tool", order: 300, match: (item) => item.type === "collabAgentToolCall", Row: CollabRow, activity: () => "turn.activity.subagent" },
      // A Claude agent's Agent / Task call: its subagent, openable when the adapter keeps transcripts.
      { id: "subagents.claudeAgent", order: 310, match: isClaudeAgentTool, Row: ClaudeAgentRow, activity: () => "turn.activity.subagent" },
    ],
    // 账号 → Codex 子智能体 → 并行上限 (owner 2026-12-30): after the account modules' cards (Claude 100 … 功能账号 300).
    "settings.section": [
      { id: "subagents.limit", page: "profiles", order: 400, titleKey: "subagents.limit.section", keywords: ["subagents.limit.label"], Section: SubagentLimitSection },
    ],
    "conversation.status": [
      { id: "subagents.status", order: 400, titleKey: "subagents.statusTitle", defaultPlace: "both", useStatus: useSubagentsStatus, Meta: SubagentsMeta, Body: SubagentsBody, Bar: SubagentsStatusBar, icon: SubagentIcon },
    ],
    "side.component": [
      {
        id: "subagents.thread",
        titleKey: "subagents.thread",
        icon: SubagentThreadIcon,
        instances: "multi",
        defaultBinding: "agent",
        placement: { home: "workspace", order: 450 },
        parseParams: parseThreadParams,
        dedupeKey: (p) => p.threadId,
        init: (p) => ({ threadId: p.threadId }),
        restore: restoreThread,
        useTab: useThreadTab,
        Body: SubagentThreadBody,
      },
    ],
  },
});

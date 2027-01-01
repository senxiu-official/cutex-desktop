// The agent card's words (components/AgentHoverCard) and the tool card's structured JSON (components/JsonPreview).
export const zhCN = {
  "agentCard.model": "模型",
  "agentCard.account": "账号",
  "agentCard.queue": "排队",
  "agentCard.queued": "{count} 条",
  "agentCard.project": "项目",
  "agentCard.archived": "已归档",
  "jsonPreview.more": "还有 {count} 项",
  "jsonPreview.showString": "展开",
  "jsonPreview.arguments": "参数",
  "jsonPreview.result": "结果",
} as const;

export const en: Record<keyof typeof zhCN, string> = {
  "agentCard.model": "Model",
  "agentCard.account": "Account",
  "agentCard.queue": "Queued",
  "agentCard.queued": "{count}",
  "agentCard.project": "Project",
  "agentCard.archived": "Archived",
  "jsonPreview.more": "{count} more",
  "jsonPreview.showString": "Show",
  "jsonPreview.arguments": "Arguments",
  "jsonPreview.result": "Result",
};

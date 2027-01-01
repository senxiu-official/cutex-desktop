// Approvals of a workflow's hidden steps in 需要你 (lib/workflowStepNeeds, components/WorkflowStepApprovals).
export const zhCN = {
  "workflowNeeds.title": "工作流步骤待确认",
  "workflowNeeds.stepN": "第 {n} 步",
  "workflowNeeds.reasonOne": "{step} 待确认",
  "workflowNeeds.reasonMany": "{n} 个步骤待确认",
  "workflowNeeds.close": "关闭",
  "workflowNeeds.loading": "正在读取…",
  "workflowNeeds.none": "这个工作流已没有待确认的步骤",
  "workflowNeeds.gone": "这个请求已处理或已失效",
  "workflowNeeds.answering": "正在提交…",
  "workflowNeeds.readFailed": "读取这个步骤失败，稍后再试",
} as const;

export const en: Record<keyof typeof zhCN, string> = {
  "workflowNeeds.title": "Workflow steps waiting for approval",
  "workflowNeeds.stepN": "Step {n}",
  "workflowNeeds.reasonOne": "{step} waits for approval",
  "workflowNeeds.reasonMany": "{n} steps wait for approval",
  "workflowNeeds.close": "Close",
  "workflowNeeds.loading": "Loading…",
  "workflowNeeds.none": "No step of this workflow waits for approval now",
  "workflowNeeds.gone": "This request was handled or is no longer valid",
  "workflowNeeds.answering": "Sending…",
  "workflowNeeds.readFailed": "Could not read this step. Try again later",
};

// 时间线条目全览: a personal assistant's summary line with steps that wait on the owner or stopped (delegation 4cdb3b,
// owner 2026-12-05: 「被拦下」「需要审批」「被拒绝」 vanished into 「N 步」). Its own file: the module cases file is busy.
import { useApp } from "../../../store";
import { agent, cutex, type GalleryCase } from "../types";
import { PA_LIFE } from "./session";

const PA_INSTANCE = "ci-mock-pa-local";
const PROJECT_ACTION = "cutex.personal-assistant-project-action.v1";
const APPROVAL_ID = "apr-psa-photo-sorter";
const receipt = (actionId: string, state: string, over: Record<string, unknown> = {}) => ({ schema: PROJECT_ACTION, actionId, state, assistantId: PA_LIFE, ...over });
const ref = (projectId: string) => ({ instanceId: PA_INSTANCE, projectId });

export const PA_ATTENTION_CASES: GalleryCase[] = [
  {
    id: "module-pa-summary-attention",
    group: "module",
    kind: "个人助理摘要行 · 等主人 / 被拦下的步骤",
    state: "需要审批（agent_create）/ 被拦下（pa_project_action_status）/ 看了图片（imageView）",
    renderer: "WorkGroup ChatWorkLine（lib/paChat stepAttention → 单独成行）",
    note: "个人助理的对话里，结果是需要审批、被拦下、被拒绝的步骤不再折进「N 步」：各自单独成行（行上有琥珀色盾牌和原因），其余步骤照常是一行摘要；图片写「看了图片 文件名」。普通智能体不变：整组折叠。",
    // The agent_create row follows the approval's live state (conversation.agentTools): the request waits for the owner.
    seed: (ids) => useApp.setState((s) => ({
      approvals: [...(s.approvals ?? []).filter((a) => a.approvalId !== APPROVAL_ID), {
        approvalId: APPROVAL_ID, kind: "agent_profile", reason: "profile_requires_approval", requesterCutexSessionId: ids.sessionId, requesterName: "Life", projectId: "photo-archive",
        summary: "创建成员 photo-sorter", details: null, requestSha256: "0".repeat(64), state: "pending", createdAt: new Date().toISOString(),
      }],
    })),
    items: [
      agent("mpsa-a0", "我先翻一下记忆，再把截图和项目状态看一遍。"),
      cutex("mpsa-1", "pa_memory_search", { query: "照片整理 文件夹" }, { results: [{ id: "m-12", text: "照片放在 D:/Photos/2026" }] }),
      { type: "imageView", id: "mpsa-2", path: "D:/Photos/2026/screenshots/folder-error.png" },
      cutex("mpsa-3", "pa_project_action_status", { actionId: "pa-create-photos" },
        receipt("pa-create-photos", "approved", { approvalId: "apr-pac-old", projectRef: ref("photo-archive"), execution: { state: "blocked", code: "project_workspace_changed" } })),
      cutex("mpsa-4", "agent_create", { name: "photo-sorter", project_id: "photo-archive" },
        { ok: false, status: "approval_required", code: "approval_required", detail: "Nothing was done yet: this needs the owner's approval (创建成员 photo-sorter). The owner sees the request in the cutex desktop. When the owner decides you get a message from cutex.", approval_id: APPROVAL_ID }),
      cutex("mpsa-5", "pa_request_read", { requestId: "dr-photos" }, { id: "dr-photos", state: "queued" }),
      agent("mpsa-a1", "照片整理的项目被拦下了：批准之后文件夹变了，要重新提；建整理成员的请求在等你批准。"),
    ],
  },
];

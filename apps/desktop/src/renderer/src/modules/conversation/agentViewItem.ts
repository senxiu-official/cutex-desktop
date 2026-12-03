// 智能体视图 (owner 2026-12-03, the agent's counterpart of 项目视图): the conversation's status panels — 目标, 计划, 委托,
// 闹钟, 后台终端, 作业, 子智能体 — in one Shelf card, one section each (./AgentView). Follows the selected agent.
// The empty Shelf page's launchers offer this one tile instead of one per status panel (components/side/EmptyShelfLaunchers).
import { ICONS } from "@cutex-desktop/ui-icons";
import type { ItemId } from "../types";
import type { SideComponentItem } from "../slots";
import { AgentViewBody, useAgentViewTab } from "./AgentView";

export const AGENT_VIEW = "conversation.agentView" as ItemId;

export const agentViewComponent: SideComponentItem<null, Record<string, never>> = {
  id: AGENT_VIEW,
  titleKey: "conversation.agentView",
  icon: ICONS.agentView,
  instances: "singleton",
  defaultBinding: "follow",
  placement: { home: "workspace", order: 440 },
  parseParams: () => ({}),
  init: () => null,
  useTab: useAgentViewTab,
  Body: AgentViewBody,
  // Beside 项目视图 under 工具.
  launcher: { order: 455, category: "tool", params: () => ({}) },
};

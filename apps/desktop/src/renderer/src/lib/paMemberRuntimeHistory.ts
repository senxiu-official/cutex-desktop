import { toolArgs } from "@cutex-desktop/cutex-client/toolRows";
import type { MessageKey } from "../i18n";
import { runtimeComplete, runtimeFailure, runtimeResult, type PaRuntimeResult, type RuntimeItem } from "./paRuntimeResult";

const NAME = "pa_member_runtime";
const MCP_NAME = "mcp__cutex__pa_member_runtime";

export function isPaMemberRuntimeTool(item: RuntimeItem): boolean {
  if (item.type === "mcpToolCall") {
    return (item.server === "cutex" && (item.tool === NAME || item.tool === MCP_NAME))
      || (item.server === "claude" && item.tool === MCP_NAME);
  }
  return item.type === "dynamicToolCall" && (item.namespace === "cutex" || item.namespace === "claude")
    && (item.tool === NAME || item.tool === MCP_NAME);
}

export function paMemberRuntimeTitle(change: unknown): MessageKey {
  switch (change) {
    case "online": return "conversation.tools.memberRuntime.online";
    case "offline": return "conversation.tools.memberRuntime.offline";
    case "restart": return "conversation.tools.memberRuntime.restart";
    default: return "conversation.tools.memberRuntime";
  }
}

export interface PaMemberRuntimeHistory extends PaRuntimeResult {
  title: MessageKey;
  target: string | null;
}

export function paMemberRuntimeHistory(item: RuntimeItem): PaMemberRuntimeHistory | null {
  if (!isPaMemberRuntimeTool(item)) return null;
  const args = toolArgs(item);
  const target = typeof args.target === "string" && /^cutex\.[a-f0-9-]{6,64}$/i.test(args.target) ? args.target : null;
  // parun::runtime_receipt echoes these three fields and derives ok from the
  // management status. It deliberately omits the full lifecycle observation.
  const result = runtimeResult(item, (receipt) => {
    if (!target || typeof args.actionId !== "string" || !args.actionId.trim()
      || receipt.target !== target || receipt.change !== args.change || receipt.actionId !== args.actionId
      || (args.change !== "online" && args.change !== "offline" && args.change !== "restart")) return { status: "unknown" };
    if (receipt.ok === false) return runtimeFailure(receipt);
    if (receipt.ok !== true || receipt.status !== "complete" || receipt.code != null || receipt.error != null
      || receipt.failure != null || receipt.outcomeUnknown === true) return { status: "unknown" };
    return runtimeComplete(receipt.change);
  });
  return { title: paMemberRuntimeTitle(args.change), target, ...result };
}

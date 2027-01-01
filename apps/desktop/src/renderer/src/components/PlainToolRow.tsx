// Core tool fallback: always available even when a specialized module is disabled.
import { openModifiers } from "../lib/openModifiers";
import { useContext, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ChevronDown, ChevronRight, CircleStop, LoaderCircle, ShieldAlert, ShieldX, SquareTerminal, X } from "lucide-react";
import { toolItemKind } from "@cutex-desktop/cutex-client/toolRows";
import { EVENT_ICONS } from "../lib/eventIcons";
import { ICONS, TOOL_ICONS } from "@cutex-desktop/ui-icons";
import { useI18n, type MessageKey } from "../i18n";
import { contextMenu } from "../lib/contextMenu";
import { toolMenu } from "../lib/menus";
import type { RawItem } from "../lib/timeline";
import { diffCounts, isRunning, toolDetail, toolLiveness, toolOutput, webSearchPending, workToolStatus, type approvalOutcome } from "../lib/workGroups";
import { parseFileLink } from "../lib/workspace";
import { agentState, useApp, viewOf } from "../store";
import { convSignal, useConvHost, useConvScope, useConvSession, useConvWorkspace } from "../lib/conversationScope";
import { toolErrorText, type TaskRowOutcome } from "../lib/taskRows";
import { ToolTimelineContext, turnRunningOf } from "../lib/toolTimeline";
import { ToolErrorText } from "./ToolErrorText";
import { openPath } from "../lib/sideOpen";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";
import { SelectionActions } from "./SelectionActions";
import { HoverText } from "./HoverCard";
import { SubagentIcon } from "./AgentIcons";
import { usePaChat } from "../lib/paChatContext";
import { bareToolName, stepPhrase } from "../lib/paChat";
import { useStepNames } from "../lib/stepNames";
import { cutexToolName } from "../lib/interactionTools";
import { ultrafastReceiptOf } from "../lib/ultrafastReceipt";
import { UltrafastReceiptLine } from "./UltrafastReceipt";

function formatMs(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

function toolLabel(item: RawItem): { key: MessageKey; detail: string } {
  // The kind's words: one table with the phone (cutex-client toolRows toolItemKind).
  const key = `tool.${toolItemKind(item)}` as MessageKey;
  return { key, detail: toolDetail(item) };
}

const NO_ITEMS: readonly string[] = [];

/**
 * toolLiveness for a row of the conversation's timeline (lib/conversationScope; subagent rows: "running" as before).
 * A provided ToolTimelineContext (the iPad conversation, which does not fill the store) replaces the store's view.
 */
function useToolLiveness(item: RawItem): [ReturnType<typeof toolLiveness>, boolean] {
  const provided = useContext(ToolTimelineContext);
  const selectedId = useConvSession();
  const hostId = useConvHost();
  const storeRunning = useApp((s) => provided ? true : turnRunningOf(selectedId ? viewOf(s, hostId, selectedId)?.timeline : undefined, item.id));
  const storeBackground = useApp((s) => (!provided && selectedId ? agentState(s.backgroundItems, hostId, selectedId) : undefined) ?? NO_ITEMS);
  if (provided) {
    const turnRunning = turnRunningOf(provided.timeline, item.id);
    return [toolLiveness(item, turnRunning, provided.background ?? NO_ITEMS), turnRunning];
  }
  return [toolLiveness(item, storeRunning, storeBackground), storeRunning];
}


/**
 * A tool call a runtime safety check stopped (claude-safety-grants: the row's safety-block notice).
 * Not an error: the row reads 已拦截（安全检查） with the check's reason, no red ✕ / 失败.
 */
export interface ToolSafetyBlock {
  reason: string | null;
}

type ToolRowIcon = LucideIcon | typeof SubagentIcon;

function ToolIcon({ item, liveness, blocked, approval, icon, failed, uncertain }: { item: RawItem; liveness: ReturnType<typeof toolLiveness>; blocked: boolean; approval: ReturnType<typeof approvalOutcome>; icon?: ToolRowIcon; failed: boolean; uncertain: boolean }) {
  if (liveness === "background") return <SquareTerminal size={14} className="text-accent" />;
  if (liveness === "interrupted") return <CircleStop size={14} className="text-subtle" />;
  if (isRunning(item)) return <LoaderCircle size={14} className="animate-spin text-accent" />;
  if (blocked) return <ShieldAlert size={14} className="text-warn-text" />;
  if (approval === "required") return <ShieldAlert size={14} className="text-warn-text" />;
  if (approval === "denied") return <ShieldX size={14} className="text-subtle" />;
  if (uncertain) return <ICONS.help size={14} className="text-warn-text" />;
  if (failed) return <X size={14} className="text-danger" />;
  // cutex service_* calls: the services icon (lib/eventIcons), as on the services shelf and their notifications.
  const service = item.type === "mcpToolCall" && item.server === "cutex" && typeof item.tool === "string" && item.tool.startsWith("service_");
  const kind = toolItemKind(item);
  const Icon = icon ?? (service ? EVENT_ICONS.service : kind === "agent" ? SubagentIcon : TOOL_ICONS[kind]);
  return <Icon size={13} className="text-subtle" />;
}

export interface ToolPresentation {
  kind: string;
  key: MessageKey;
  labelNode?: ReactNode;
  detail: string;
  /** Rich display for `detail`, which still supplies the hover text. */
  detailNode?: ReactNode;
  detailStyle?: "prose";
  icon: ToolRowIcon;
  details: ReactNode;
  outcome?: TaskRowOutcome | null;
  outcomeLabel?: MessageKey;
  outcomeText?: string;
  uncertainLabel?: MessageKey;
  /** Raw error text stays in the expanded details. */
  hideCollapsedError?: boolean;
}

export function PlainToolRow({ item, safetyBlock = null, presentation }: { item: RawItem; safetyBlock?: ToolSafetyBlock | null; presentation?: ToolPresentation }) {
  const { t } = useI18n();
  const userToggle = useUserLayoutToggle();
  const conv = useConvScope();
  const [open, setOpen] = useState(false);
  const [liveness, turnRunning] = useToolLiveness(item);
  const ultrafast = ultrafastReceiptOf(item);
  const label = presentation ?? (webSearchPending(item, turnRunning) ? { key: "tool.webSearching" as MessageKey, detail: "" } : toolLabel(item));
  const running = liveness === "running";
  // A personal assistant's chat (lib/paChat, fix 2026-12-05): a tool step says what it did (「看了请求」), not
  // 「调用工具 cutex.pa_request_read」; cutex's own tools need no name after it, an unknown one keeps its bare name.
  const chat = usePaChat() && !presentation && (item.type === "mcpToolCall" || item.type === "dynamicToolCall");
  // Any conversation: cutex's own tools say what they did too (owner 2026-12-05, gallery P7: 「调用工具
  // cutex.pa_request_prepare」 in a normal conversation); a cutex tool without a phrase keeps 「调用工具」 + its bare name.
  const cutexTool = !presentation && cutexToolName(item) !== null;
  const names = useStepNames();
  const phrase = chat || cutexTool ? stepPhrase(item, t, running, names) : null;
  const ownTool = (chat || cutexTool) && cutexToolName(item) !== null;
  const key = label.key;
  const detail = !chat && !cutexTool ? label.detail : phrase && ownTool ? "" : ownTool ? bareToolName(item) : label.detail;
  const prose = presentation?.detailStyle === "prose";
  const output = toolOutput(item);
  const { root } = useConvWorkspace();
  const files = item.type === "fileChange" ? ((item.changes as { path: string }[] | undefined) ?? []).map((c) => ({ raw: c.path, link: parseFileLink(c.path, root) })) : [];
  const linked = files.flatMap((f) => (f.link ? [{ path: f.link.path }] : []));
  const blocked = safetyBlock !== null && !running;
  const outcome = !blocked && !running ? presentation?.outcome : null;
  const status = !blocked && !running ? workToolStatus(item) : null;
  const uncertain = outcome?.kind === "uncertain" || status === "unknown";
  // A gated cutex call that answered approval_required / approval_denied: not a failure. The row says
  // 需要审批 / 已拒绝; the approvals module's line under it carries the request (no raw refusal line).
  const approval = outcome?.kind === "approval" || status === "approvalRequired" ? "required"
    : outcome?.kind === "declined" || status === "approvalDenied" ? "denied" : null;
  const failed = !approval && !uncertain && (status === "failed" || outcome?.kind === "failed");
  // A failed MCP / dynamic tool call: its error text on a muted line, in full when expanded. A
  // safety-stopped call shows the check's reason there instead.
  const error = blocked ? (safetyBlock.reason?.trim() || null) : (failed || uncertain) && (item.type === "mcpToolCall" || item.type === "dynamicToolCall") ? ([outcome?.code, outcome?.detail].filter(Boolean).join(": ") || toolErrorText(item)) : null;
  // One line from the first render to the last (owner 2026-10-24: a running Edit showed ~5 lines of its diff, then
  // collapsed to one when done — the rows above jumped). The live state is inline: the spinner, a file change's
  // +/- counts (the same once done), a running command's newest output line; the rest is one click away.
  const counts = diffCounts(item);
  const lastLine = running && item.type === "commandExecution" && output ? (output.trimEnd().split("\n").pop()?.trim() ?? "") || null : null;
  return (
    <div className="my-0.5 min-w-0 max-w-full text-xs" data-tool-row={item.type} data-tool-view={presentation?.kind} onContextMenu={contextMenu(() => toolMenu(item, linked, t))}>
      {/* Failed (UI review #13): only the ✕ and 「失败」 are red; the rest of the row stays muted. */}
      <div className="flex min-w-0 max-w-full items-center gap-1.5 text-muted">
        <button aria-expanded={open} onClick={() => userToggle(() => setOpen(!open))} className="flex shrink-0 items-center gap-1.5 hover:text-foreground">
          <ToolIcon item={item} liveness={liveness} blocked={blocked} approval={approval} icon={presentation?.icon} failed={failed} uncertain={uncertain} />
          <span className="inline-flex min-w-0 items-center gap-1 font-medium">{presentation?.labelNode ?? phrase ?? t(key)}</span>
          {presentation && (open ? <ChevronDown size={14} /> : <ChevronRight size={14} />)}
        </button>
        {failed && <span className="shrink-0 text-danger">· {t(presentation?.outcomeLabel ?? (item.status === "declined" ? "tool.declined" : "taskrow.outcome.failed"))}</span>}
        {uncertain && <span className="shrink-0 text-warn-text">· {presentation?.outcomeText ?? t(presentation?.outcomeLabel ?? presentation?.uncertainLabel ?? "taskrow.outcome.uncertain")}</span>}
        {approval === "required" && <span data-tool-approval="required" className="shrink-0 text-warn-text">· {t(presentation?.outcomeLabel ?? "tool.approvalRequired")}</span>}
        {approval === "denied" && <span data-tool-approval="denied" className="shrink-0 text-muted">· {t(presentation?.outcomeLabel ?? "tool.declined")}</span>}
        {blocked && <span data-tool-blocked className="shrink-0 text-muted">· {t("tool.safetyBlocked")}</span>}
        {liveness === "background" && (
          <button onClick={() => convSignal(conv, "ps")} title={t("tool.backgroundHint")} className="shrink-0 rounded bg-accent/10 px-1 text-caption/[inherit] text-accent hover:underline">
            {t("tool.background")}
          </button>
        )}
        {liveness === "interrupted" && <span className="shrink-0 text-caption/[inherit] text-subtle">{t("tool.interrupted")}</span>}
        {files.length > 0 ? (
          <span className="flex min-w-0 gap-2 truncate">
            {files.map((f) =>
              f.link ? (
                <button key={f.raw} onClick={(e) => void openPath(f.link!.path, null, "link", openModifiers(e))} onAuxClick={(e) => e.button === 1 && void openPath(f.link!.path, null, "link", openModifiers(e))} className="truncate font-mono text-subtle hover:text-accent hover:underline" title={f.raw}>
                  {f.link.path}
                </button>
              ) : (
                <code key={f.raw} className="truncate font-mono text-subtle">{f.raw}</code>
              ),
            )}
          </span>
        ) : (
          <HoverText as={prose ? "span" : "code"} mono={!prose} includeDescendantClipping={prose}
            className={`min-w-0 truncate text-subtle ${prose ? "font-sans" : "font-mono"}`} text={detail}>{presentation?.detailNode ?? detail}</HoverText>
        )}
        {counts && (
          <span data-tool-counts="" className="shrink-0 font-mono text-caption/[inherit] tabular-nums">
            <span className="text-ok">+{counts.added}</span> <span className="text-danger/80">−{counts.removed}</span>
          </span>
        )}
        {lastLine && !open && (
          <span data-tool-live="" title={lastLine} className="min-w-0 flex-1 truncate font-mono text-caption/[inherit] text-subtle">
            · {lastLine}
          </span>
        )}
        {failed && typeof item.exitCode === "number" && <span className="shrink-0 font-mono text-caption/[inherit] text-subtle">exit {item.exitCode}</span>}
        {typeof item.durationMs === "number" && !running && <span className="ml-auto shrink-0 text-caption/[inherit] text-subtle">{formatMs(item.durationMs)}</span>}
      </div>
      {error && !open && !presentation?.hideCollapsedError && (
        <button onClick={() => userToggle(() => setOpen(true))} title={error} className="mt-0.5 ml-5 block max-w-[calc(100%-1.25rem)] truncate text-left font-mono text-caption/[inherit] text-muted hover:text-foreground">
          {error.replace(/\s+/g, " ")}
        </button>
      )}
      {/* A member create / replace / settings / start receipt with the account's 极速 「总是」 (lib/ultrafastReceipt). */}
      {ultrafast && <UltrafastReceiptLine receipt={ultrafast} />}
      {/* Expanded, a safety-stopped call shows what the agent was told (the reason and the hint). */}
      {open && error && !blocked && <ToolErrorText text={error} className="mt-1 ml-5" />}
      {open && presentation && !blocked && <div className="mt-1 ml-5 min-w-0">{presentation.details}</div>}
      {open && (!presentation || blocked) && (blocked || !(error && output)) && (
        <SelectionActions as="pre" className="selectable mt-1 ml-5 max-h-72 overflow-auto rounded-md bg-surface p-2 font-mono text-caption/[inherit] whitespace-pre-wrap text-muted">{output ?? (approval ? toolErrorText(item) : null) ?? JSON.stringify(item, null, 2)}</SelectionActions>
      )}
    </div>
  );
}

// Composer permission menu footer, Claude agents (cutex `claude-code-sources`): which Claude Code
// settings sources (project CLAUDE.md / .claude, the account's user settings), claude.ai connectors and
// external MCP servers this agent actually has, from `GET /v2/sessions/{id}/claude-code`. Shows what the
// running adapter was launched with (else what the next launch passes) and a restart hint when the
// profile / MCP layers changed since. Read-only: the switches live on the Profile page and in MCP settings.
// `compact` (the 规则 popover's Claude tab, owner 2026-12-11): one line of small tags under the cards — 设置来源 and
// MCP each a tag, the notes (where to change it, next launch, older runtime) behind an (i); restart needed stays visible.
import { useEffect, useState } from "react";
import type { ClaudeCodeLaunchSummary, ClaudeCodeSources } from "../../../shared/ipc";
import { useI18n, type MessageKey } from "../i18n";
import { runtimeOf } from "../lib/agentList";
import { CLAUDE_CODE_SOURCES_FEATURE, claudeCodeShown } from "../lib/claudeCodeSources";
import { featuresOf, useApp } from "../store";
import { convApi, convSidebarOf, useConvScope } from "../lib/conversationScope";
import { InfoMark } from "./InfoMark";

export function ClaudeCodeSourcesNote({ hostId, sessionId, compact = false }: { hostId: string | null | undefined; sessionId: string; compact?: boolean }) {
  const { t } = useI18n();
  const supported = useApp((s) => featuresOf(s, hostId).has(CLAUDE_CODE_SOURCES_FEATURE));
  const conv = useConvScope();
  const claude = useApp((s) => {
    const row = [...(convSidebarOf(conv, s)?.active ?? []), ...(convSidebarOf(conv, s)?.retired ?? [])].find((r) => r.cutexSessionId === sessionId);
    return !!row && runtimeOf(row) === "claude";
  });
  const [view, setView] = useState<ClaudeCodeSources | null>(null);
  useEffect(() => {
    if (!supported || !claude) return;
    let live = true;
    convApi(conv, sessionId).claudeCodeSources(sessionId).then(
      (v) => live && setView(v),
      () => undefined, // An unreadable answer: no note (the permission lines stay).
    );
    return () => {
      live = false;
    };
  }, [supported, claude, sessionId]);
  if (!supported || !claude || !view) return null;
  const shown: ClaudeCodeLaunchSummary = claudeCodeShown(view);
  const none = t("agent-config.claudeCode.none");
  const sources = shown.settingSources.length ? shown.settingSources.map((s) => t(`agent-config.claudeCode.source.${s}` as MessageKey)).join(t("agent-config.claudeCode.separator")) : none;
  const servers = shown.mcpServers.length ? shown.mcpServers.join(t("agent-config.claudeCode.separator")) : none;
  const older = !view.adapterSupports.settingSources || !view.adapterSupports.mcpServers;
  const excluded = view.servers.filter((s) => s.status !== "included").map((s) => `${s.name}: ${t(`agent-config.claudeCode.reason.${s.reason ?? "unknown"}` as MessageKey)}`).join("\n") || undefined;
  if (compact) {
    const tag = "max-w-full truncate rounded-full bg-surface-2 px-2 py-0.5 text-caption text-muted";
    const notes = [t("agent-config.claudeCode.sourcesHint"), !view.running && !view.launched ? t("agent-config.claudeCode.nextLaunch") : null, older ? t("agent-config.claudeCode.olderRuntime") : null].filter(Boolean).join("\n");
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 px-1" data-testid="claude-code-sources" data-compact="">
        <span className="text-caption text-subtle">{t("agent-config.claudeCode.title")}</span>
        <span className={tag} data-tip={t("agent-config.claudeCode.sourcesHint")}>{t("agent-config.claudeCode.sources", { list: sources })}</span>
        <span className={tag} data-tip={excluded}>{t("agent-config.claudeCode.mcp", { list: servers })}</span>
        {shown.claudeAiConnectors && <span className={tag}>{t("agent-config.claudeCode.connectorsOn")}</span>}
        {view.restartNeeded && <span className="rounded-full bg-warn/15 px-2 py-0.5 text-caption text-warn-text">{t("agent-config.claudeCode.restartNeeded")}</span>}
        <InfoMark text={notes} />
      </div>
    );
  }
  return (
    <div className="mt-1 max-w-72 border-t border-border px-2.5 pt-1.5 pb-1 text-xs" data-testid="claude-code-sources">
      <div className="mb-0.5 text-subtle">{t("agent-config.claudeCode.title")}</div>
      <div className="text-muted" title={t("agent-config.claudeCode.sourcesHint")}>{t("agent-config.claudeCode.sources", { list: sources })}</div>
      <div className="truncate text-muted" title={excluded}>
        {t("agent-config.claudeCode.mcp", { list: servers })}
      </div>
      {shown.claudeAiConnectors && <div className="text-muted">{t("agent-config.claudeCode.connectorsOn")}</div>}
      {view.restartNeeded && <div className="mt-0.5 text-warn">{t("agent-config.claudeCode.restartNeeded")}</div>}
      {!view.running && !view.launched && <div className="mt-0.5 text-subtle">{t("agent-config.claudeCode.nextLaunch")}</div>}
      {older && <div className="mt-0.5 text-subtle">{t("agent-config.claudeCode.olderRuntime")}</div>}
    </div>
  );
}

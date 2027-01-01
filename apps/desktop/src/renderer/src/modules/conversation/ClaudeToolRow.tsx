// Claude Code's built-in tools without a row of their own elsewhere (lib/claudeToolRows): the core tool row with words
// and an icon for what the call did, its arguments and output one click away.
import { TOOL_ICONS, type ToolIconKind } from "@cutex-desktop/ui-icons";
import type { RawItem } from "../../lib/timeline";
import { claudeToolRow, type ClaudeToolKind } from "../../lib/claudeToolRows";
import { toolArgs } from "../../lib/taskRows";
import { toolOutput } from "../../lib/workGroups";
import { PlainToolRow } from "../../components/PlainToolRow";
import { SelectionActions } from "../../components/SelectionActions";
import { TimelineRowFallback } from "../TimelineRowFallback";

/** One icon table with the phone (ui-icons TOOL_ICONS, by the shared word id `claude.<kind>`). */
const ICONS = Object.fromEntries(Object.entries(TOOL_ICONS).flatMap(([k, v]) => (k.startsWith("claude.") ? [[k.slice(7), v]] : []))) as Record<ClaudeToolKind, (typeof TOOL_ICONS)[ToolIconKind]>;

function Details({ item }: { item: RawItem }) {
  const args = toolArgs(item);
  const output = toolOutput(item);
  return (
    <div className="max-h-72 overflow-auto rounded-md bg-surface p-2 text-caption/[inherit] text-muted">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 font-mono">
        {Object.entries(args).map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-subtle">{name}</dt>
            <dd className="whitespace-pre-wrap break-all">{typeof value === "string" ? value : JSON.stringify(value, null, 2)}</dd>
          </div>
        ))}
      </dl>
      {output && <SelectionActions as="pre" className="selectable mt-2 font-mono whitespace-pre-wrap break-words">{output}</SelectionActions>}
    </div>
  );
}

export function ClaudeToolRow({ item }: { item: RawItem; sessionId: string }) {
  const model = claudeToolRow(item);
  if (!model) return <TimelineRowFallback />;
  return <PlainToolRow item={item} presentation={{ kind: `claude.${model.kind}`, key: `conversation.tools.claude.${model.kind}`, detail: model.detail, icon: ICONS[model.kind], details: <Details item={item} /> }} />;
}

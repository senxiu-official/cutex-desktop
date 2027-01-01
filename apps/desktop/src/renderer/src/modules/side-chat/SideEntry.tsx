import { Markdown } from "../../components/Markdown";
import { SelectionActions } from "../../components/SelectionActions";
import { useI18n } from "../../i18n";
import { reasoningText } from "../../lib/reasoning";
import type { TimelineEntry } from "../../lib/timeline";
import { toolDetail, toolOutput } from "../../lib/workGroups";
import { splitCarried } from "./archive";
import { splitQuoted } from "./model";

/** Replies use the conversation renderer (components/Markdown: math, highlighted code, CJK, file / cutex links). */
export function SideEntry({ entry }: { entry: TimelineEntry }) {
  const { t } = useI18n();
  if (entry.kind === "user") {
    // 带上之前的内容 (archive.carryBlock): the earlier side chat sent along folds into one line.
    const carried = splitCarried(entry.text), text = carried?.rest ?? entry.text;
    // 批注追问: a message starting with a quote (model.quotedMessage) shows it as one, the note below.
    const quoted = splitQuoted(text);
    return <SelectionActions className="selectable ml-auto max-w-[90%] rounded-2xl bg-surface-2 px-4 py-3 whitespace-pre-wrap break-words text-sm">
      {carried && <details data-side-sent-carried="" className="mb-2 text-xs text-muted"><summary className="cursor-pointer">{t("side-chat.sentCarried")}</summary><div className="mt-1 max-h-48 overflow-auto">{carried.carried}</div></details>}
      {quoted ? <><div data-side-sent-quote="" className="border-l-2 border-subtle/50 pl-2.5 text-muted">{quoted.quote}</div>{quoted.note && <div className="mt-2">{quoted.note}</div>}</> : text}
    </SelectionActions>;
  }
  if (entry.kind === "agent" || entry.kind === "plan" || entry.kind === "review") return <div className="min-w-0" data-side-markdown=""><Markdown text={entry.text} streaming={entry.kind !== "review" && entry.streaming} /></div>;
  if (entry.kind === "tool" || entry.kind === "other") return <details className="min-w-0 rounded-lg border border-border px-3 py-2 text-xs text-muted"><summary className="cursor-pointer truncate">{toolDetail(entry.item) || entry.item.type}</summary><SelectionActions as="pre" className="selectable mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words">{toolOutput(entry.item) ?? JSON.stringify(entry.item, null, 2)}</SelectionActions></details>;
  // What the main conversation shows (lib/reasoning): the full reasoning, else its summaries — never both one after the other.
  if (entry.kind === "reasoning") return <details className="text-xs text-subtle"><summary className="cursor-pointer">{t("side-chat.reasoning")}</summary><div className="mt-2"><Markdown text={reasoningText(entry)?.text ?? ""} streaming={entry.streaming} compact /></div></details>;
  return null;
}

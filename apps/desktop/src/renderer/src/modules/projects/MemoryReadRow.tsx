// 「查看项目记忆 · <name>」 / 「查看项目记忆索引」 / 「搜索项目记忆」 (owner 2026-12-06): a turn's reads (or searches) of a project
// memory directory as one muted row of their own (timeline.tool with `gather`, modules/projects/memoryReads), next to
// the edit row's 「更新项目记忆」 and never merged into it. The full paths on hover and when expanded; a failed call keeps
// its error. Display only: the call itself is unchanged.
import { useMemo, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { EVENT_ICONS } from "../../lib/eventIcons";
import type { RawItem } from "../../lib/timeline";
import { useUserLayoutToggle } from "../../lib/userLayoutToggle";
import { useI18n } from "../../i18n";
import { SelectionActions } from "../../components/SelectionActions";
import { memoryReadOf, memoryReadRow } from "./memoryReads";

/** Names shown before 「等 N 条」. */
const SHOWN = 2;

export function MemoryReadRow({ item, items }: { item: RawItem; sessionId: string; items?: readonly RawItem[] }) {
  const { t } = useI18n();
  const userToggle = useUserLayoutToggle();
  const [open, setOpen] = useState(false);
  const reads = useMemo(() => (items ?? [item]).flatMap((x) => memoryReadOf(x) ?? []), [items, item]);
  const row = useMemo(() => memoryReadRow(reads), [reads]);
  if (!row) return null;
  const running = row.status === "running";
  const failed = reads.filter((r) => r.status === "failed");
  const sep = t("projects.memoryEdit.separator");
  const verb = row.kind === "search" ? t("projects.memoryRead.search") : row.files.length === 0 && row.index ? t("projects.memoryRead.index") : t("projects.memoryRead.read");
  const names = row.kind === "read" ? row.files.slice(0, SHOWN).map((f) => f.replace(/\.md$/, "")).join(sep) : row.queries.length === 1 ? row.queries[0]! : "";
  const more = row.kind === "read" && row.files.length > SHOWN ? t("projects.memoryRead.more", { n: row.files.length, more: row.files.length - SHOWN }) : null;
  const searches = row.kind === "search" && reads.length > 1 ? t("projects.memoryRead.searches", { n: reads.length }) : null;
  const title = [...new Set(reads.map((r) => r.path))].join("\n");
  const error = failed.find((r) => r.error)?.error ?? null;
  return (
    <div className="my-0.5 min-w-0 max-w-full text-xs" data-tool-row="memoryRead" data-memory-read={row.kind}>
      <div className="flex min-w-0 max-w-full items-center gap-1.5 text-subtle">
        <button aria-expanded={open} title={title} onClick={() => userToggle(() => setOpen(!open))} className="flex min-w-0 items-center gap-1.5 hover:text-foreground">
          {running ? <Icon name="loading" size="xs" className="animate-spin" /> : <EVENT_ICONS.memory size={12} className="shrink-0" data-event-icon="memory" />}
          <span className="shrink-0">{verb}</span>
          {names && <span data-memory-names="" className="min-w-0 truncate">· {names}</span>}
          <Icon name={open ? "expand" : "collapsed"} size="xs" />
        </button>
        {more && <span data-memory-count="" className="shrink-0">{more}</span>}
        {searches && <span data-memory-count="" className="shrink-0">· {searches}</span>}
        {row.kind === "read" && row.index && row.files.length > 0 && <span data-memory-index="" className="shrink-0">· {t("projects.memoryEdit.andIndex")}</span>}
        {failed.length > 0 && <span className="shrink-0 text-danger">· {t("projects.memoryEdit.failed")}</span>}
        {error && !open && <span data-memory-read-error="" className="min-w-0 truncate text-danger/80" title={error}>{error.split("\n")[0]}</span>}
      </div>
      {open && (
        <ul className="mt-1 ml-5 min-w-0 space-y-1" data-memory-read-details="">
          {reads.map((r, i) => (
            <li key={`${r.path}:${i}`} className="min-w-0">
              <div className="flex min-w-0 items-center gap-1.5 text-muted">
                {r.query && <span className="shrink-0 font-mono text-foreground/80">{r.query}</span>}
                <code className="selectable min-w-0 break-all font-mono text-subtle">{r.path}</code>
                {r.status === "failed" && <span className="shrink-0 text-danger">· {t("projects.memoryEdit.failed")}</span>}
              </div>
              {r.error && <SelectionActions as="pre" className="selectable mt-1 max-h-48 overflow-auto rounded-md bg-surface p-2 font-mono whitespace-pre-wrap break-words text-caption/[inherit] text-danger">{r.error}</SelectionActions>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

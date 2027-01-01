// 回退面板 › 项目记忆 (cutex memory-revert-v1; owner 2026-12-16): the project memory the reverted turns changed, one row
// per topic. Owner decisions: only the owner restores shared memory (cutex sends this block to the owner only); nothing is
// ticked by default and the block says it affects the whole project; a topic changed later by another session is a
// conflict, never overwritten (its box stays off, saying who); writes without enough evidence are listed apart with 查看
// and 单独处理 (项目 › 记忆, that memory's 版本记录). Layout follows docs/ui/item-with-actions.md like the rest of the panel.
import { useState, type ReactNode } from "react";
import type { MemoryItem, MemoryPreview, MemoryReceipt } from "../../../../shared/memoryRevert";
import { Button } from "../../components/Button";
import { InfoMark } from "../../components/InfoMark";
import { MemoryCompare } from "../../components/MemoryCompare";
import { Tag } from "../../components/Tag";
import { useI18n } from "../../i18n";
import { memoryItemOperation, memoryItemReason, memoryReceiptItemText, memoryReceiptText, type NameOf } from "../../lib/memoryRevertText";
import { itemSides, useNameOf } from "../../lib/memoryRevertModel";
import { hostPageParam } from "../../lib/targetHost";
import { services } from "../app";

function Row({ host, projectId, item, check, nameOf }: { host: string; projectId: string; item: MemoryItem; check: (body: ReactNode) => ReactNode; nameOf: NameOf }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const sides = itemSides(item);
  const reason = memoryItemReason(t, item, nameOf);
  const candidate = item.source === "candidate";
  const body = (
    <span className="block min-w-0">
      <span className="block truncate font-mono text-xs" title={item.file}>{item.file}</span>
      <span className="block text-xs text-muted">{memoryItemOperation(t, item)}</span>
      {reason && <span className="block text-xs text-warn-text" data-memory-item-reason={item.reason ?? undefined}>{reason}</span>}
    </span>
  );
  return <div data-memory-item={item.id} data-memory-item-source={item.source} data-memory-selectable={item.selectable ? "" : undefined}>
    <div className="flex items-start gap-1">
      <div className="min-w-0 flex-1">{check(body)}</div>
      <div className="flex shrink-0 items-center gap-1 pt-1">
        {sides && <Button size="sm" variant="ghost" aria-expanded={open} data-memory-compare="" onClick={() => setOpen((o) => !o)}>
          {t(open ? "memoryRevert.hideCompare" : candidate ? "memoryRevert.view" : "memoryRevert.compare")}
        </Button>}
        {candidate && <Button size="sm" variant="ghost" title={t("memoryRevert.handleHint")} data-memory-handle="" // 项目 › 记忆, that memory's 版本记录 (another module's page: through the page service, never its directory).
          onClick={() => services.ui.openPage("projects.page", { project: projectId, tab: "memory", focus: item.file, ...hostPageParam(host) })}>
          {t("memoryRevert.handle")}
        </Button>}
      </div>
    </div>
    {open && sides && <div className="ml-6 mt-1 space-y-1">
      {sides.restore && <p className="text-caption text-subtle">{t("memoryRevert.compareNow")} → {t("memoryRevert.compareRestored")}</p>}
      <MemoryCompare hostId={host} projectId={projectId} file={item.file} from={sides.from} to={sides.to} />
    </div>}
  </div>;
}

/**
 * The block inside the revert preview. `selected` / `onToggle`: the ticked ids (the panel keeps them per plan digest);
 * `check` draws the panel's own checkbox row.
 */
export function RevertMemory({ host, memory, selected, onToggle, blocked, Check }: {
  host: string; memory: MemoryPreview; selected: ReadonlySet<string>; onToggle(id: string): void; blocked: string;
  Check: (props: { checked: boolean; onChange: () => void; disabled: string; children: ReactNode }) => ReactNode;
}) {
  const { t } = useI18n();
  const nameOf = useNameOf(host);
  const listed = memory.items.filter((i) => i.source !== "candidate");
  const candidates = memory.items.filter((i) => i.source === "candidate");
  return <div className="space-y-2 border-b border-border/70 px-3 py-3" data-revert-memory={memory.coverage}>
    <h3 className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-muted">
      {t("memoryRevert.title")}<span className="font-normal text-subtle tabular-nums">{memory.items.length}</span>
      <Tag tone="attention" data-memory-wide="">{t("memoryRevert.wide")}</Tag>
    </h3>
    {/* What these turns changed is said only for verified items; candidates "may have" changed memory. */}
    {listed.length > 0 && <p className="text-xs text-muted" data-memory-intro="verified">{memory.memberCount > 1 ? t("memoryRevert.intro", { n: memory.memberCount }) : t("memoryRevert.introOne")}</p>}
    {!listed.length && candidates.length > 0 && <p className="text-xs text-muted" data-memory-intro="likely">{t("memoryRevert.introLikely")}</p>}
    <p className="flex items-start gap-1 text-xs text-subtle" data-memory-coverage={memory.coverage}>
      <span className="min-w-0">{t(memory.coverage === "unavailable" ? "memoryRevert.unavailable" : "memoryRevert.partial")}</span>
    </p>
    {!memory.items.length && memory.coverage !== "unavailable" && <p className="text-xs text-subtle">{t("memoryRevert.none")}</p>}
    {listed.map((item) => <Row key={item.id} host={host} projectId={memory.projectId} item={item} nameOf={nameOf}
      check={(body) => <Check checked={selected.has(item.id)} onChange={() => onToggle(item.id)}
        disabled={blocked || (item.selectable ? "" : memoryItemReason(t, item, nameOf) ?? t("memoryRevert.error.memory_not_selectable"))}>{body}</Check>} />)}
    {!!selected.size && <p className="text-xs text-muted" role="status" data-memory-selected={selected.size}>{t("memoryRevert.selected", { n: selected.size })}</p>}
    {!!candidates.length && <div className="space-y-1 pt-1" data-memory-candidates={candidates.length}>
      <h4 className="flex items-center gap-1.5 text-xs font-medium text-muted">
        {t("memoryRevert.candidates")}<span className="font-normal text-subtle tabular-nums">{candidates.length}</span>
        <InfoMark text={t("memoryRevert.candidatesInfo")} />
      </h4>
      {candidates.map((item) => <Row key={item.id} host={host} projectId={memory.projectId} item={item} nameOf={nameOf}
        check={(body) => <div className="px-1 py-1 pl-7">{body}</div>} />)}
    </div>}
  </div>;
}

/** After the revert: what the selected restorations did (cutex's receipt), and that members get a correction. */
export function MemoryReceiptNote({ receipt }: { receipt: MemoryReceipt }) {
  const { t } = useI18n();
  const notApplied = receipt.items.filter((i) => i.status !== "applied");
  return <div className="space-y-1 px-3 pt-2 text-xs" data-memory-receipt={receipt.status}>
    <p className={receipt.status === "applied" ? "text-muted" : "text-warn-text"}>{memoryReceiptText(t, receipt)}</p>
    {!!notApplied.length && <ul className="space-y-0.5">
      {notApplied.map((i) => <li key={i.id} className="flex min-w-0 gap-2" data-memory-receipt-item={i.status}>
        <span className="min-w-0 truncate font-mono text-subtle">{i.file}</span>
        <span className="min-w-0 text-warn-text">{memoryReceiptItemText(t, i)}</span>
      </li>)}
    </ul>}
  </div>;
}

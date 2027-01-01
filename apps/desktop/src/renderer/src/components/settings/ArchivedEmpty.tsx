// The archived lists' empty line (设置 › 归档, 已归档的智能体): 「正在读取…」 while the host has not listed its archived
// agents yet; 「仍在读取 · 重试」 when that read outlasted the wait and 「读取失败 · 重试」 when it was refused
// (lib/archivedRead); else 「没有已归档的{{agent}}」. 重试 keeps the keyboard focus: the line holds it while the read
// runs, and a 重试 that comes back takes it again.
import { useEffect, useRef } from "react";
import { useI18n } from "../../i18n";
import { useArchivedReadFailed } from "../../lib/archivedRead";
import { useApp } from "../../store";
import { Button, EmptyState } from "./Form";

export function ArchivedEmpty({ hostId, pending }: { hostId: string; /** The host's list still has `archivedPending`. */ pending: boolean }) {
  const { t } = useI18n();
  const trouble = useArchivedReadFailed((s) => (pending ? s.failed[hostId] : undefined));
  const box = useRef<HTMLDivElement>(null);
  // 重试 was used from the keyboard / pointer here: the line took the focus and gives it to the next 重试.
  const retried = useRef(false);
  useEffect(() => {
    if (!trouble || !retried.current) return;
    retried.current = false;
    box.current?.querySelector<HTMLButtonElement>("[data-archived-retry]")?.focus();
  }, [trouble]);
  const retry = () => {
    retried.current = true;
    // The button goes while the read runs: the line keeps the focus instead of the page.
    box.current?.focus();
    void useApp.getState().ensureArchived(hostId);
  };
  const state = trouble === "refused" ? "failed" : trouble === "slow" ? "slow" : pending ? "reading" : "empty";
  const text = t(state === "failed" ? "archive.readFailed" : state === "slow" ? "archive.readSlow" : state === "reading" ? "archive.reading" : "archive.archiveEmpty");
  return (
    <div ref={box} tabIndex={-1} data-archived-read-box="" role={pending ? "status" : undefined} className="rounded-ctl outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
      <EmptyState action={trouble ? <Button data-archived-retry="" onClick={retry}>{t("archive.readRetry")}</Button> : undefined}>
        <span data-archived-read={state}>{text}</span>
      </EmptyState>
    </div>
  );
}

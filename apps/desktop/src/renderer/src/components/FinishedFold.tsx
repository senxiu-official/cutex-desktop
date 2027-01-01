// "✓ 已结束 · N ›" at the end of a capsule category (委托 / 作业): expands inline to the most recent
// finished rows (the caller's), then "在…页查看全部 ›" opens the full page filtered to this agent.
import { useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { CAPSULE_LINE } from "../lib/capsuleRows";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";

export function FinishedFold({ label, viewAll, onViewAll, children }: { label: string; viewAll: string; onViewAll(): void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const userToggle = useUserLayoutToggle();
  // lib/capsuleRows line (marked, so a kind with one row and this fold keeps its heading).
  const quiet = `${CAPSULE_LINE} gap-1 hover:bg-hover hover:text-foreground`;
  return (
    <>
      <button onClick={() => userToggle(() => setOpen(!open))} aria-expanded={open} data-capsule-line="" className={quiet}>
        <Icon name="checked" size="xs" className="shrink-0" />
        {label}
        {open ? <Icon name="expand" size="xs" className="shrink-0" /> : <Icon name="collapsed" size="xs" className="shrink-0" />}
      </button>
      {open && (
        <>
          {children}
          <button onClick={onViewAll} data-capsule-line="" className={`${quiet} pl-[1.625rem]`}>
            {viewAll}
            <Icon name="collapsed" size="xs" className="shrink-0" />
          </button>
        </>
      )}
    </>
  );
}

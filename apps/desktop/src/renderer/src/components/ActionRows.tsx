// A menu's actions as rows on a page (the agent page's 规则 / 信息, owner 2026-12-21: what the agent menu holds also on
// its page). Same objects as the menu (lib/contextMenu MenuAction), so a row does exactly what its menu row does:
// `confirm` asks first, `armed` / `prepare` arm in place (click again within ARMED_TIMEOUT_MS), `disabled` shows why
// (`title`) beside it, a submenu's rows follow as rows of their own. `info` says what the row does: under its label
// when `explain` (lifecycle actions: what happens, what stays, how to undo), else as an ⓘ.
import { useEffect, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { confirmDialog, type MenuAction, type MenuEntry } from "../lib/contextMenu";
import { actionRows } from "../lib/actionRows";
import { ARMED_TIMEOUT_MS } from "../lib/armedConfirm";
import { InfoMark } from "./InfoMark";

export function ActionRows({ entries, explain = false, onDone, testId }: { entries: readonly MenuEntry[]; explain?: boolean; /** After a row's action ran (the page draws its rows again). */ onDone?(): void; testId?: string }) {
  const rows = actionRows(entries);
  if (!rows.length) return null;
  return (
    <div className="flex flex-col" data-action-rows={testId ?? ""}>
      {rows.map((a, i) => <ActionRow key={`${i}:${a.label}`} action={a} explain={explain} onDone={onDone} />)}
    </div>
  );
}

function ActionRow({ action: a, explain, onDone }: { action: MenuAction; explain: boolean; onDone?(): void }) {
  const [armed, setArmed] = useState<string | null>(null);
  const [empty, setEmpty] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!armed && !empty) return;
    const timer = setTimeout(() => { setArmed(null); setEmpty(null); }, ARMED_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [armed, empty]);
  const run = async () => {
    if (a.disabled || busy) return;
    if (armed) { setArmed(null); await a.onSelect(); onDone?.(); return; }
    if (a.prepare) {
      setBusy(true);
      try {
        const r = await a.prepare();
        if ("armed" in r) setArmed(r.armed); else setEmpty(r.empty);
      } finally { setBusy(false); }
      return;
    }
    if (a.armed) { setArmed(a.armed); return; }
    if (a.confirm && !(await confirmDialog(a.confirm, !!a.danger))) return;
    await a.onSelect();
    onDone?.();
  };
  const danger = !!a.danger || (!!armed && a.armedTone !== "accent");
  const prompt = armed ?? empty ?? (busy ? a.preparing : undefined);
  // The whole row is the action (like its menu row): label (or the armed / preparing prompt in its place), what it does
  // under it, why it is unavailable; a hint (a shortcut, a state) at the right.
  return (
    <button type="button" onClick={() => void run()} disabled={a.disabled || busy} aria-pressed={a.checked}
      title={a.disabled ? a.title : undefined} data-action-row={a.label} data-action-row-button="" data-armed={armed ? "" : undefined}
      className={`press flex w-full min-w-0 items-start gap-2 rounded-lg px-2.5 py-2 text-left enabled:hover:bg-hover disabled:cursor-default ${armed ? (a.armedTone === "accent" ? "bg-accent-soft" : "bg-danger/10") : ""}`}>
      {a.icon && <span aria-hidden className={`mt-px inline-flex shrink-0 ${danger ? "text-danger-text" : "text-subtle"}`}>{a.icon}</span>}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={`flex min-w-0 items-center gap-1.5 text-ui/[inherit] ${a.disabled ? "text-subtle" : danger ? "text-danger-text" : prompt ? "text-accent" : ""}`}>
          <span className="min-w-0 truncate" data-action-row-label="">{prompt ?? a.label}</span>
          {a.info && !explain && <InfoMark text={a.info} />}
        </span>
        {a.info && explain && <span className="mt-0.5 text-meta/[inherit] text-subtle" data-action-row-info="">{a.info}</span>}
        {a.disabled && a.title && <span className="mt-0.5 text-meta/[inherit] text-subtle" data-action-row-why="">{a.title}</span>}
      </span>
      {a.hint && !prompt && <span className="shrink-0 text-meta/[inherit] text-subtle" data-action-row-hint="">{a.hint}</span>}
      {a.checked && !prompt && <Icon name="checked" size="sm" className="mt-0.5 shrink-0 text-accent" data-action-row-checked="" />}
    </button>
  );
}

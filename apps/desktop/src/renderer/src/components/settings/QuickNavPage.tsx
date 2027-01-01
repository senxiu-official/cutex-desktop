// Settings › 快捷导航 (owner 2026-12-28): what people want to do, in their words, each row going straight to its setting.
// The list is lib/settingsIntents; lib/quickNavView makes the rows (the same ones settings search shows on top).
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { useQuickNavOpen, useQuickNavRows, type QuickNavItem } from "../../lib/quickNavView";
import { dataFlags, useSizeFlags, widthAtLeast } from "../../lib/sizeFlags";
import { PAGE_INTENTS, type SettingsIntentGroup } from "../../lib/settingsIntents";
import { ReasonButton } from "../ReasonButton";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-accent";

function Row({ item }: { item: QuickNavItem }) {
  if (item.kind === "text") return <p className="px-3 pt-0.5 pb-1 text-xs text-muted">{item.text}</p>;
  if (item.kind === "account") return (
    <button type="button" data-quick-nav={item.id} onClick={(e) => item.run(e.currentTarget)} className={`press max-w-full truncate rounded-md border border-border bg-surface px-2 py-1 text-left text-xs hover:bg-surface-2 ${FOCUS}`}>{item.label}</button>
  );
  const asks = item.expanded !== undefined;
  return (
    <ReasonButton
      data-quick-nav={item.id}
      reason={item.reason}
      onBlocked={item.fix}
      title={asks ? undefined : item.path}
      aria-expanded={asks ? item.expanded : undefined}
      onClick={(e) => item.run(e.currentTarget)}
      className={`press flex w-full items-center gap-3 rounded-md px-3 py-1.5 text-left hover:bg-surface-2 ${FOCUS} ${item.reason ? "text-muted" : ""}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm">{item.label}</span>
        {(item.reason || item.note) && <span className="block text-xs text-subtle">{item.reason || item.note}</span>}
      </span>
      {asks
        ? <Icon name="expand" className={`text-subtle transition-transform ${item.expanded ? "rotate-180" : ""}`} />
        : !item.reason && <span className="flex max-w-[45%] shrink-0 items-center gap-1 text-right text-xs text-subtle"><span className="min-w-0 text-balance break-words" data-quick-nav-at="">{item.at}</span><Icon name="go" size="xs" /></span>}
    </ReasonButton>
  );
}

function Group({ group, rows }: { group: SettingsIntentGroup; rows: ReturnType<typeof useQuickNavRows> }) {
  const { t } = useI18n();
  return (
    <section aria-label={t(group.label)} data-quick-nav-group={group.id}>
      <h2 className="mb-1 px-3 text-xs font-medium text-subtle">{t(group.label)}</h2>
      {group.intents.map((intent) => {
        const items = rows(intent);
        return (
          <div key={intent.id} className={items.length > 1 ? "rounded-md bg-surface-2/50 pb-1.5" : undefined}>
            {items.map((item, i) => {
              if (item.kind !== "account") return <Row key={item.id} item={item} />;
              // The accounts of an answer wrap side by side.
              if (items[i - 1]?.kind === "account") return null;
              const end = items.findIndex((x, n) => n > i && x.kind !== "account");
              return <div key={item.id} className="flex flex-wrap gap-1.5 px-3 pt-0.5 pb-1.5">{items.slice(i, end < 0 ? undefined : end).map((x) => <Row key={x.id} item={x} />)}</div>;
            })}
          </div>
        );
      })}
    </section>
  );
}

const WIDE = { columns: widthAtLeast(42) };

export function QuickNavPage() {
  const [ref, flags] = useSizeFlags(WIDE);
  const open = useQuickNavOpen();
  const rows = useQuickNavRows(open, (next) => useQuickNavOpen.setState(next));
  // Two columns that stack on their own (an expanded question leaves no gap beside it); one below the other when narrow.
  const half = PAGE_INTENTS.length / 2;
  return (
    <div ref={ref} data-quick-nav-page="" {...dataFlags(flags)} className="group/quicknav -mx-3">
      <div className="flex flex-col gap-x-6 gap-y-5 group-data-[columns]/quicknav:flex-row">
        {[PAGE_INTENTS.slice(0, half), PAGE_INTENTS.slice(half)].map((groups, i) => (
          <div key={i} className="min-w-0 flex-1 space-y-5">{groups.map((g) => <Group key={g.id} group={g} rows={rows} />)}</div>
        ))}
      </div>
    </div>
  );
}

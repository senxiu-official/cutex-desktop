// 备忘 surfaces (owner 2026-11-10): the card (tabs 要处理 = what agents left with owner_pin, from cutex; 书签 = this
// module's own device-local bookmarks list, unchanged), the tray button (open 要你做 / 要你定 count), the desktop widget
// and the tool strip's 要处理 (this agent's). Without a host that has `owner-pins` the card is the bookmarks list alone.
import { IconBtn } from "../../../components/Button";
import { useMemo, type MouseEvent } from "react";
import { CountBadge } from "../../../components/Tag";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../../i18n";
import { queryAppWindows } from "../../../lib/appWindowSet";
import { ownerWindowOf } from "../../../lib/ownerWindow";
import { agentHost, useApp } from "../../../store";
import { services } from "../../app";
import type { GutterBodyProps, GutterTriggerProps, SideBodyProps } from "../../slots";
import type { DesktopWidgetProps } from "../../widgetTypes";
import { BookmarksList } from "../BookmarksList";
import { ALL_PINS, BOOKMARKS, type ListState } from "../model";
import { PinBoard } from "./Board";
import { PinDetail } from "./Detail";
import { useCounts, useMemoPins, usePinsAvailable } from "./hooks";
import { usePins } from "./store";

export function MemoCard(props: SideBodyProps<ListState>) {
  const { t } = useI18n();
  const { hostId, instance, setState } = props;
  const pins = usePinsAvailable();
  const { action, selected, other, agent } = useMemoPins(props);
  const state = instance.state;
  const tab = pins ? (state.tab ?? "pins") : "bookmarks";
  // Another conversation's agent the list was opened for: named by its own chip, gone once the owner picks another one.
  const otherName = usePins((s) => (other ? (s.byHost[hostId ?? ""]?.pins.find((p) => p.agentId === other)?.agentName ?? other) : ""));
  const agentOnly = !!agent;
  const chip = (on: boolean, label: string, value: boolean) => (
    <button type="button" aria-pressed={on} onClick={() => setState({ ...state, agentOnly: value, agentId: null })} className={`rounded-full px-2 py-0.5 text-xs ${on ? "bg-accent/10 text-accent" : "text-subtle hover:bg-hover"}`}>{label}</button>
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-memo-card={instance.id}>
      {pins && (
        <div role="tablist" className="flex items-center gap-1 border-b border-border px-2 pt-1.5">
          {(["pins", "bookmarks"] as const).map((id) => (
            <button key={id} role="tab" type="button" aria-selected={tab === id} data-memo-tab={id} onClick={() => setState({ ...state, tab: id })}
              className={`-mb-px flex items-center gap-1.5 border-b-2 px-2 pb-1.5 text-xs ${tab === id ? "border-accent font-medium text-foreground" : "border-transparent text-subtle hover:text-foreground"}`}>
              {t(id === "pins" ? "bookmarks.memo.tab.pins" : "bookmarks.memo.tab.bookmarks")}
              {id === "pins" && action > 0 && <CountBadge count={action} tone="accent" data-tip={t("bookmarks.memo.tray", { n: action, board: t("bookmarks.memo.tab.pins") })} />}
            </button>
          ))}
        </div>
      )}
      {tab === "pins" && state.pin ? (
        <PinDetail key={`${state.pin.hostId}
${state.pin.pinId}`} memo={state.pin} onBack={() => setState({ ...state, pin: null })} />
      ) : tab === "pins" ? (
        <div className="flex min-h-0 flex-1 flex-col" data-owner-pins-card="">
          <div className="flex items-center gap-1 px-2 py-1.5">
            {chip(!agentOnly, t("bookmarks.memo.filter.all"), false)}
            {selected && chip(agentOnly && !other, t("bookmarks.memo.filter.agent"), true)}
            {other && <span className="min-w-0 truncate rounded-full bg-accent/10 px-2 py-0.5 text-xs text-accent" title={otherName} data-memo-agent={other}>{otherName}</span>}
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-1"><PinBoard agent={agent} onOpen={(r) => setState({ ...state, pin: { hostId: r.hostId, pinId: r.pin.pinId } })} /></div>
        </div>
      ) : (
        <BookmarksList {...props} />
      )}
    </div>
  );
}

export function PinsTrayButton() {
  const { t } = useI18n();
  const { action, notes } = useCounts();
  const hostId = useApp((s) => s.hosts?.active ?? "local");
  if (!action && !notes) return null;
  const board = t("bookmarks.memo.title");
  const label = action ? t("bookmarks.memo.tray", { n: action, board }) : t("bookmarks.memo.trayNotes", { n: notes, board });
  return (
    <button type="button" data-tray-item="" data-owner-pins-tray="" className="tray-item relative" data-tip={label} aria-label={label} onClick={() => services.side.open(BOOKMARKS, ALL_PINS, { binding: { kind: "host", hostId } })}>
      <Icon name="pin" size="md" className={action ? "text-accent" : undefined} />
      {action > 0 && <CountBadge count={action} tone="accent" className="absolute -top-0.5 -right-0.5" />}
    </button>
  );
}

export function PinsWidget({ settings }: DesktopWidgetProps) {
  const { t } = useI18n();
  const { action } = useCounts();
  const max = typeof settings.maxRows === "number" ? settings.maxRows : 6;
  return (
    <section className="flex h-full flex-col overflow-hidden px-2 py-3" data-owner-pins-widget="">
      <h4 className="mb-1 flex items-center gap-2 px-1.5 text-ui/[inherit] font-semibold">
        <Icon name="pin" />
        {t("bookmarks.memo.title")}
        {action > 0 && <CountBadge tone="accent" count={action} className="ml-auto" />}
      </h4>
      <div className="min-h-0 flex-1 overflow-auto"><PinBoard max={max} compact showResolved={false} /></div>
    </section>
  );
}

/** The composer quick bar's count (components/gutter/QuickBarIcon): the same number as the full trigger. */
export function usePinsBadge(hostId: string, sessionId: string): { text: string; tip: string } | null {
  const { t } = useI18n();
  const agent = useMemo(() => ({ hostId, sessionId }), [hostId, sessionId]);
  const { action, notes } = useCounts(agent);
  const n = action + notes;
  if (!n) return null;
  const actions = t("bookmarks.memo.tray", { n: action, board: t("bookmarks.memo.tab.pins") });
  return { text: String(n), tip: notes ? `${actions} · ${t("bookmarks.memo.kind.note")} ${notes}` : actions };
}

export function PinsTrigger({ hostId, sessionId, open, toggle }: GutterTriggerProps) {
  const { t } = useI18n();
  const badge = usePinsBadge(hostId, sessionId);
  return (
    <button onClick={toggle} aria-expanded={open} aria-label={t("bookmarks.memo.tab.pins")} title={badge?.tip ?? t("bookmarks.memo.tab.pins")} className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs ${open ? "bg-accent/10 text-accent" : "text-subtle hover:bg-hover"}`} data-owner-pins-trigger="" data-owner-pins-count={badge?.text}>
      <Icon name="pin" size="md" fill={badge ? "currentColor" : "none"} />
      <span>{t("bookmarks.memo.tab.pins")}</span>
      {badge && <span>{badge.text}</span>}
    </button>
  );
}

/** The conversation's 要处理 popover: this agent's pins, and top right the same list as the 备忘 card (owner 2026-12-30). */
export function PinsGutter({ hostId, sessionId, docked, close }: GutterBodyProps) {
  const { t } = useI18n();
  const agent = useMemo(() => ({ hostId, sessionId }), [hostId, sessionId]);
  const openCard = (e: MouseEvent<HTMLElement>) => {
    const win = ownerWindowOf(e.currentTarget);
    // Choices not sent yet stay: they live in ./answerDrafts, not in this list. A docked list stays too.
    if (!docked) close();
    // The open agent's list follows the selection (null); another conversation's names its agent.
    const app = useApp.getState();
    const open = agentHost(app) === hostId && app.selectedId === sessionId;
    const opened = services.side.open(BOOKMARKS, { tab: "pins", agentOnly: true, agentId: open ? null : sessionId, pin: null }, { binding: { kind: "host", hostId }, focus: true });
    if (opened.status !== "opened") return;
    // The keyboard goes to the card's tab in view. Two frames later: a Shelf that just opened is still hidden, and a hidden element takes no focus.
    const card = `[data-memo-card="${CSS.escape(opened.instanceId)}"] [role="tab"][aria-selected="true"]`;
    win.requestAnimationFrame(() => win.requestAnimationFrame(() => queryAppWindows<HTMLElement>(card)?.focus()));
  };
  return (
    <div className="group/pins relative p-1">
      <IconBtn label={t("pageHeader.openInShelf")} size="sm" className="absolute top-2 right-2 z-10 group-has-[[data-long-list-bar]]/pins:top-3.5" onClick={openCard} data-owner-pins-open-shelf=""><Icon name="openSide" /></IconBtn>
      <PinBoard agent={agent} />
    </div>
  );
}

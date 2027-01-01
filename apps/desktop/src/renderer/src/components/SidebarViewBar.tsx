// 侧栏视图 switcher (owner 2026-12-26, lib/sidebarViews): 「全部」 always first and always visible — one click (or
// Mod+Shift+A) from any view back to every project — then the owner's views (scrolling sideways when many), then ⌄
// with every view, 新建视图… and 编辑当前视图…. Without views the sidebar shows only a small 「＋」 by the search
// field (SidebarViewAdd), so an owner who never uses views loses no height.
import { useEffect, useRef } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { contextMenu, openMenuFrom, type MenuEntry } from "../lib/contextMenu";
import { showSidebarView, useUiPrefs } from "../lib/prefs";
import { editSidebarView } from "../lib/sidebarViewActions";
import { activeView, type SidebarView } from "../lib/sidebarViews";
import { useBindingLabel } from "../lib/useKeybindings";

const CHIP = "press flex h-6 shrink-0 items-center rounded-full px-2.5 text-meta whitespace-nowrap";
const ON = "bg-accent/15 font-medium text-accent";
const OFF = "text-muted hover:bg-hover hover:text-foreground";

export function SidebarViewBar() {
  const { t } = useI18n();
  const { sidebarViews, sidebarView } = useUiPrefs();
  const current = activeView(sidebarViews, sidebarView);
  const key = useBindingLabel("sidebarViewToggle");
  const strip = useRef<HTMLDivElement>(null);
  // The shown view's chip scrolled into the strip (switched by the key or the ⌄ menu).
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>("[data-view-chip][aria-pressed=true]")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [current?.id]);
  const viewMenu = (v: SidebarView): MenuEntry[] => [
    { label: t("sidebarViews.edit"), icon: <Icon name="edit" size="sm" />, onSelect: () => editSidebarView(v) },
  ];
  const menu = (): MenuEntry[] => [
    { label: t("sidebarViews.all"), checked: !current, hint: key || undefined, onSelect: () => showSidebarView(null) },
    ...sidebarViews.map((v) => ({ label: v.name, checked: v.id === current?.id, onSelect: () => showSidebarView(v.id) })),
    "separator",
    { label: t("sidebarViews.new"), icon: <Icon name="add" size="sm" />, onSelect: () => editSidebarView(null) },
    current && { label: t("sidebarViews.editCurrent", { name: current.name }), icon: <Icon name="edit" size="sm" />, onSelect: () => editSidebarView(current) },
  ];
  const allTip = [t("sidebarViews.allTip"), key].filter(Boolean).join(" · ");
  return (
    <div data-sidebar-views="" role="toolbar" aria-label={t("sidebarViews.bar")} className="flex shrink-0 items-center gap-1 px-2 pt-2">
      <button type="button" data-view-chip="all" aria-pressed={!current} data-tip={allTip} onClick={() => showSidebarView(null)} className={`${CHIP} ${current ? OFF : ON}`}>
        {t("sidebarViews.all")}
      </button>
      <div ref={strip} className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
        {sidebarViews.map((v) => (
          <button key={v.id} type="button" data-view-chip={v.id} aria-pressed={v.id === current?.id}
            data-tip={v.id === current?.id ? [t("sidebarViews.backTip"), key].filter(Boolean).join(" · ") : t("sidebarViews.projectCount", { n: v.projects.length })}
            // A double click opens the editor on that view: its second click neither switches back nor away.
            onClick={(e) => { if (e.detail <= 1) showSidebarView(v.id === current?.id ? null : v.id); }}
            onDoubleClick={() => { showSidebarView(v.id); void editSidebarView(v); }}
            onContextMenu={contextMenu(() => viewMenu(v))}
            className={`${CHIP} max-w-[10rem] ${v.id === current?.id ? ON : OFF}`}>
            <span className="truncate">{v.name}</span>
          </button>
        ))}
      </div>
      <button type="button" data-view-menu="" aria-label={t("sidebarViews.more")} data-tip={t("sidebarViews.more")} aria-haspopup="menu"
        onClick={(e) => openMenuFrom(e.currentTarget, menu(), { toggle: true })}
        className="press-icon flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-subtle hover:bg-hover hover:text-foreground">
        <Icon name="expand" size="sm" />
      </button>
    </div>
  );
}

/** No views yet: a small 「＋」 by the search field opens the editor (the bar shows once there is a view). */
export function SidebarViewAdd() {
  const { t } = useI18n();
  return (
    <button type="button" data-view-add="" aria-label={t("sidebarViews.new")} data-tip={t("sidebarViews.addTip")} onClick={() => editSidebarView(null)}
      className="press-icon flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-subtle hover:bg-hover hover:text-foreground">
      <Icon name="filter" size="sm" />
    </button>
  );
}

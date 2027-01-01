// 快捷栏位置 · 输入框左上 (owner 2026-12-17: 「快捷栏的位置可以移动吗？比如变成输入框左上」): the gutter's top entries
// (搜索 / 备忘 / 变量 / 书签 / 批注) as icon buttons at the start of the row above the input, before the 需要你 bell
// (components/StatusBar). Same items, Badges and popovers as the strip in the history (components/gutter/GutterHost, which
// then draws no strip); a popover opens upward from its button. A docked list (常驻) folds / shows like from the strip.
// Fixed height (h-6, like the row's other chips) from its first draw: the row never jumps when an entry's Badge changes.
import { useRef } from "react";
import { useI18n } from "../../i18n";
import { POPOVER_MAX, POPOVER_MIN } from "../../lib/gutterLayout";
import { useGutterItems, type GutterEntry } from "../../lib/gutterItems";
import { setGutterPopover, toggleFolded, useGutter } from "../../lib/gutterStore";
import { useOwnerWindow } from "../../lib/ownerContext";
import { useUiPrefs } from "../../lib/prefs";
import { ItemBoundary } from "../../modules/Outlet";
import { GutterPopover } from "./GutterPopover";
import { QuickBarIcon } from "./QuickBarIcon";

/** Mounted by StatusBar only while 快捷栏位置 is 输入框左上. */
export function StatusQuickBar({ hostId, sessionId }: { hostId: string; sessionId: string }) {
  const { gutterDocked } = useUiPrefs();
  const items = useGutterItems(sessionId, hostId);
  const popover = useGutter((s) => s.popover);
  const folded = useGutter((s) => s.folded);
  const geometry = useGutter((s) => s.geometry);
  const win = useOwnerWindow();
  const { t } = useI18n();
  const buttons = useRef(new Map<string, HTMLDivElement>());
  const top = (side: "left" | "right") => items[side].filter((e) => e.item.anchor === "top" && (e.item.Body || e.item.Trigger)).map((e) => ({ e, side }));
  const entries = [...top("left"), ...top("right")];
  if (!entries.length) return null;
  const dockable = (e: GutterEntry, side: "left" | "right") => !!e.item.Body && !!e.item.dockMinWidth && gutterDocked.includes(e.item.id) && (geometry?.[side].width ?? 0) >= e.item.dockMinWidth;
  const open = entries.find(({ e, side }) => e.item.id === popover && e.item.Body && !dockable(e, side));
  const anchor = open ? buttons.current.get(open.e.item.id) : undefined;
  const rect = anchor?.getBoundingClientRect();
  const width = Math.max(POPOVER_MIN, Math.min(POPOVER_MAX, win.innerWidth - 32));
  return (
    <div data-gutter-root="" data-quick-bar="composer" className="flex h-6 shrink-0 items-center gap-0.5">
      {entries.map(({ e, side }) => {
        const ref = (el: HTMLDivElement | null) => void (el ? buttons.current.set(e.item.id, el) : buttons.current.delete(e.item.id));
        // An entry without a list keeps its own Trigger (it decides what a click does).
        if (!e.item.Body) return (
          <div key={e.item.id} ref={ref} data-gutter-trigger={e.item.id} className="flex">
            <ItemBoundary moduleId={e.moduleId} resetKey={sessionId}>{e.item.Trigger && <e.item.Trigger hostId={hostId} sessionId={sessionId} open={false} toggle={() => {}} where="composer" />}</ItemBoundary>
          </div>
        );
        const docked = dockable(e, side);
        const shown = docked ? !folded.includes(e.item.id) : popover === e.item.id;
        const title = docked ? t(folded.includes(e.item.id) ? "gutter.dockShow" : "gutter.dockHide") : t(e.item.titleKey);
        return (
          <div key={e.item.id} ref={ref} data-gutter-trigger={e.item.id} className="flex">
            <button
              type="button"
              onClick={() => (docked ? toggleFolded(e.item.id) : setGutterPopover(popover === e.item.id ? null : e.item.id, buttons.current.get(e.item.id) ?? null))}
              data-tip={title}
              aria-label={title}
              aria-expanded={shown}
              className={`flex h-6 items-center rounded-md px-1 hover:bg-surface-2 hover:text-foreground ${shown ? "text-accent" : "text-subtle"}`}
            >
              <QuickBarIcon entry={e} hostId={hostId} sessionId={sessionId} size={14} />
            </button>
          </div>
        );
      })}
      {/* Not while the row is hidden (an approval card in the input's place): the history's strip has it then. */}
      {open && anchor && rect && rect.width > 0 && (
        <GutterPopover
          entry={open.e}
          hostId={hostId}
          sessionId={sessionId}
          side={open.side}
          anchor={anchor}
          edge={open.side === "left" ? Math.max(8, rect.left) : Math.max(8, win.innerWidth - rect.right)}
          top={8}
          width={width}
          direction="up"
          close={() => setGutterPopover(null)}
        />
      )}
    </div>
  );
}

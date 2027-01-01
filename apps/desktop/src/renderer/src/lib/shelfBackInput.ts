// Alt+← and the mouse's back button for 返回上一页 in a Shelf (lib/shelfHistoryStore). One key for every 返回 (the
// `jumpBack` command, rebindable): where the focus is decides —
// - focus (else the last click) in a Shelf or the Settings Shelf that has a page to go back to: that Shelf goes back,
//   unless a timeline jump made after the Shelf's last move is still offering 「回到」 (the jump wins: it was the
//   later move, e.g. a 书签 clicked in the Shelf scrolled the conversation);
// - otherwise as before: the jump's 「回到」 (components/gutter/ReturnChip), then 返回上一个 (lib/workspaceEffects).
// The mouse's back button (button 3) follows the same order wherever it is pressed (owner 2026-12-16: the main area too):
// over a Shelf with a page to go back to, that Shelf; else 「回到」, then 返回上一个 (lib/workspaceEffects goMainBack). Not
// over an open dialog, menu or popover (the press belongs to it).
// Never in a text field (Alt+← is a word jump there).
import { isEditableTarget } from "./escInterrupt";
import { matchesCommand } from "./keybindings";
import { onEveryAppWindow } from "./appWindowSet";
import { isElement } from "./ownerWindow";
import { useJump } from "./jump";
import { findShelf, locate, shelfOfPage, type SideLayout } from "./sideLayout";
import { useSide } from "./sideLayoutStore";
import { goSettingsBack, goShelfBack, shelfBackStop, useSettingsHistory } from "./shelfHistoryStore";
import { goMainBack } from "./workspaceEffects";

/** A press here belongs to an open float or dialog: the back button leaves it alone. */
const OVERLAY = "[role=dialog], [role=alertdialog], [role=menu], [role=listbox], .float, [data-popover]";

export type BackScope = { kind: "shelf"; shelfId: string } | { kind: "settings" };

/** The Shelf `el` is in (its panes are drawn in the instance layer, outside the Shelf's box: found by instance). */
export function backScopeOf(el: Element | null, layout: SideLayout): BackScope | null {
  if (!el) return null;
  if (el.closest("[data-settings-shelf]")) return { kind: "settings" };
  const inst = el.closest("[data-side-instance]")?.getAttribute("data-side-instance");
  if (inst) {
    const at = locate(layout, inst);
    const shelf = at ? shelfOfPage(layout, at.page.id) : null;
    return shelf ? { kind: "shelf", shelfId: shelf.id } : null;
  }
  const id = el.closest("[data-shelf]")?.getAttribute("data-shelf") ?? el.closest("[data-shelf-rail]")?.getAttribute("data-shelf-rail");
  return id && findShelf(layout, id) ? { kind: "shelf", shelfId: id } : null;
}

/** When the timeline's 「回到」 started offering its return point (0: not offering). */
let jumpSince = 0;

function lastMoveAt(scope: BackScope): number | null {
  if (scope.kind === "settings") return useSettingsHistory.getState().stops.at(-1)?.at ?? null;
  return shelfBackStop(scope.shelfId)?.at ?? null;
}

/** Goes back in `scope` when it has somewhere to go and no later timeline jump is waiting. */
export function backIn(scope: BackScope): boolean {
  const at = lastMoveAt(scope);
  if (at === null) return false;
  if (useJump.getState().back && jumpSince > at) return false;
  return scope.kind === "settings" ? goSettingsBack() : goShelfBack(scope.shelfId);
}

export function startShelfBackInput(): () => void {
  const offJump = useJump.subscribe((s, prev) => {
    if (s.back !== prev.back) jumpSince = s.back ? Date.now() : 0;
  });
  const offWindows = onEveryAppWindow((win) => {
    let lastPointer: Element | null = null;
    const down = (e: PointerEvent) => {
      lastPointer = isElement(e.target) ? e.target : null;
    };
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !matchesCommand("jumpBack", e)) return;
      const active = win.document.activeElement;
      if (isEditableTarget(e.target) || isEditableTarget(active)) return;
      const from = active && active !== win.document.body ? active : lastPointer;
      const scope = backScopeOf(from, useSide.getState().layout);
      if (scope && backIn(scope)) e.preventDefault();
    };
    const mouse = (e: MouseEvent) => {
      if (e.button !== 3 || !isElement(e.target) || e.target.closest(OVERLAY)) return;
      e.preventDefault();
      const scope = backScopeOf(e.target, useSide.getState().layout);
      if (scope && backIn(scope)) return;
      goMainBack();
    };
    // Capture: ahead of the jump chip's and 返回上一个's own window listeners (they skip a handled key).
    win.addEventListener("pointerdown", down, true);
    win.addEventListener("keydown", key, true);
    win.addEventListener("mouseup", mouse, true);
    return () => {
      win.removeEventListener("pointerdown", down, true);
      win.removeEventListener("keydown", key, true);
      win.removeEventListener("mouseup", mouse, true);
    };
  });
  return () => {
    offJump();
    offWindows();
  };
}

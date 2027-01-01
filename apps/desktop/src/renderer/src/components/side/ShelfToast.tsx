// The Shelves' toast (docs/desktop-modules.md §24.12): a deleted page or a closed Shelf with 撤销, and short
// notices (a drop that became a pane of its own because the Shelf does not allow mixing). One at a time,
// centred low in the window but never over the tray or a composer (lib/toastSpot); hovering holds nothing
// (7 s, lib/shelves SHELF_TOAST_MS). Long text wraps to at most four lines (owner 2026-12-10: runtime results were cut to
// one); a tooltip only when its text is still cut off (lib/tips `data-tip-overflow`).
// Multi-window P3.5: App and every desk (components/DeskWindows) mount it; it shows in the window the change happened in.
// Above it (main window), the Shelf's unfinished clean-ups (lib/closeCleanups, review of a0c4df3cc P2-1): one card that no
// toast replaces, folded by its × into a small mark that opens it again.
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { dismissShelfToast, settleShelfToast, undoShelfToast, useShelfToast } from "../../lib/shelves";
import { useOwnerWindow } from "../../lib/ownerContext";
import { MAIN_WINDOW, useWindowKey } from "../../lib/windowScope";
import { useToastSpot } from "../../lib/toastSpot";
import { foldUnfinishedCleanups, forgetUnfinishedCleanups, retryUnfinishedCleanups, useUnfinishedCleanups } from "../../lib/closeCleanups";

export function ShelfToast() {
  const win = useOwnerWindow();
  const { t } = useI18n();
  const here = useWindowKey();
  const toast = useShelfToast((s) => (s.toast && (s.toast.win ?? MAIN_WINDOW) === here ? s.toast : null));
  const card = useRef<HTMLDivElement>(null);
  const pending = useUnfinishedCleanups((s) => (here === MAIN_WINDOW && s.items.length ? s : null));
  const spot = useToastSpot(card, toast || pending ? `${toast?.id ?? ""}|${pending?.items.length ?? 0}|${pending?.folded ?? ""}` : null);
  // The app (the main document) goes with an undo pending: it is final (the removed panes' components close them now).
  useEffect(() => {
    if (here !== MAIN_WINDOW) return;
    win.addEventListener("beforeunload", settleShelfToast);
    return () => win.removeEventListener("beforeunload", settleShelfToast);
  }, [here, win]);
  if (!toast && !pending) return null;
  // On the window body, beside the gutter popovers (z-160, also portalled there): inside the app root (`isolate`) a
  // toast under an open popover was covered, e.g. 备忘 完成 with 撤销 (2026-12-18).
  return createPortal(
    <div role="status" data-shelf-toast="" className="pointer-events-none fixed z-[170] flex justify-center" style={spot.wrapper}>
      <div ref={card} className="flex max-w-[min(34rem,calc(100vw-2rem))] flex-col items-center gap-2" style={spot.maxWidth === undefined ? undefined : { maxWidth: `min(34rem, ${spot.maxWidth}px)` }}>
      {pending && <UnfinishedCleanups items={pending.items} folded={pending.folded} retrying={pending.retrying} />}
      {toast && <div key={toast.id} className="float float-toast max-w-full">
        <span className="min-w-0 flex-1 whitespace-pre-line break-words line-clamp-4" data-tip={toast.text} data-tip-overflow="">
          {toast.text}
        </span>
        {toast.undo && (
          <button data-shelf-undo="" onClick={undoShelfToast} className="shrink-0 rounded-md px-2 py-0.5 font-medium text-accent hover:bg-hover">
            {t("shelf.toast.undo")}
          </button>
        )}
        {toast.action && (
          <button
            data-shelf-toast-action=""
            onClick={() => {
              dismissShelfToast(toast.id);
              toast.action!.run();
            }}
            className="shrink-0 rounded-md px-2 py-0.5 font-medium text-accent hover:bg-hover"
          >
            {toast.action.label}
          </button>
        )}
        <button onClick={() => dismissShelfToast(toast.id)} aria-label={t("shelf.toast.dismiss")} className="flex size-6 shrink-0 items-center justify-center rounded-md text-subtle hover:bg-hover hover:text-foreground">
          <Icon name="close" />
        </button>
      </div>}
      </div>
    </div>,
    win.document.body,
  );
}

/** The unfinished clean-ups: one card (重试 · 不再处理 · × folds it), or folded, the small mark that opens it. */
function UnfinishedCleanups({ items, folded, retrying }: { items: readonly { key: number; name: string; page?: boolean }[]; folded: boolean; retrying: boolean }) {
  const { t } = useI18n();
  const names = items.map((i) => i.name).join("\n");
  const pages = items.every(item => item.page);
  if (folded)
    return (
      <button data-cleanup-mark="" data-tip={names} onClick={() => foldUnfinishedCleanups(false)} className={pages ? "float float-toast" : "float float-toast text-warn-text"}>
        <Icon name={pages ? "info" : "warning"} />
        {t("side.closeCleanupMark", { n: items.length })}
      </button>
    );
  const text = items.length === 1
    ? t(pages ? "side.closePagePending" : "side.closeCleanupFailed", { name: items[0]!.name })
    : t(pages ? "side.closePagesPending" : "side.closeCleanupFailedN", { n: items.length });
  const button = "shrink-0 rounded-md px-2 py-0.5 font-medium hover:bg-hover disabled:opacity-50";
  return (
    <div data-cleanup-pending={items.length} className="float float-toast max-w-full">
      <Icon name={pages ? "info" : "warning"} className={pages ? "shrink-0 text-muted" : "shrink-0 text-warn-text"} />
      <span className="min-w-0 flex-1 whitespace-pre-line break-words line-clamp-4" data-tip={items.length > 1 ? names : text}>{text}</span>
      <button data-cleanup-retry="" disabled={retrying} onClick={() => void retryUnfinishedCleanups()} className={`${button} text-accent`}>
        {t(retrying ? "side.closeCleanupRetrying" : pages ? "side.closePageRetry" : "side.closeCleanupRetry")}
      </button>
      <button data-cleanup-forget="" data-tip={t(pages ? "side.closePageForgetHint" : "side.closeCleanupForgetHint")} onClick={forgetUnfinishedCleanups} className={`${button} text-muted`}>
        {t(pages ? "side.closePageForget" : "side.closeCleanupForget")}
      </button>
      <button data-cleanup-fold="" onClick={() => foldUnfinishedCleanups(true)} aria-label={t("side.closeCleanupFold")} className="flex size-6 shrink-0 items-center justify-center rounded-md text-subtle hover:bg-hover hover:text-foreground">
        <Icon name="close" />
      </button>
    </div>
  );
}

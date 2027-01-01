// The conversation's 新建 / 修改 of a {{owner}}变量 in a dialog (UI audit 2026-12-17 D1: nine fields do not fit the quick
// list's popover). The quick list stays open under it: the popover counts a `role="dialog"` as inside, and Esc here
// closes the dialog only (marked handled, so the popover's Esc leaves it open). Esc does nothing while a save is under
// way (`canClose`, like the disabled 取消) or while an input method is composing (review 2026-12-18 P2: Esc ends the
// composition, it never drops the form). Settings and the project page keep the editor in the list.
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { isImeComposing } from "../../lib/ime";
import { useOverlayRoot } from "../../lib/ownerContext";
import { dialogNative } from "../../lib/dialogShell";

export function EditorDialog({ label, onClose, canClose, children }: { label: string; onClose(): void; canClose(): boolean; children: ReactNode }) {
  const root = useOverlayRoot();
  const dialog = useRef<HTMLDialogElement>(null);
  const composing = useRef(false);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    // jsdom has no showModal: the dialog is then just open.
    if (typeof el.showModal === "function") el.showModal(); else el.setAttribute("open", "");
    return () => { if (el.open && typeof el.close === "function") el.close(); };
  }, []);
  const tryClose = () => { if (!composing.current && canClose()) onClose(); };
  return createPortal(
    <dialog ref={dialog} role="dialog" aria-modal="true" aria-label={label} data-owner-variable-dialog=""
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={() => { composing.current = false; }}
      // The browser's own close request (Esc): never closes by itself; the same checks as the key below.
      onCancel={(e) => { e.preventDefault(); tryClose(); }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        // Kept here either way: the popover under it stays open. A composing Esc is the input method's, left to it.
        e.stopPropagation();
        if (isImeComposing(e)) return;
        e.preventDefault();
        tryClose();
      }}
      // The shared frame (docs/ui/dialog.md): 10vh from the top, a short form's width, scrolling inside past 80vh.
      className={dialogNative({ width: "md", className: "p-4" })}>
      {children}
    </dialog>,
    root,
  );
}

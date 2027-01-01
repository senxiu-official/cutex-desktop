import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { dialogReturnFocus, dialogScrim, trackDialogFocus } from "../lib/dialogShell";
import { isImeComposing } from "../lib/ime";
import { useNativeOverlay } from "../lib/nativeOverlayLayer";
import { OwnerDocumentContext, useOwnerDocument } from "../lib/ownerContext";
import { isHTMLElement } from "../lib/ownerWindow";

/** Keep one opener for the dialog's lifetime, including a move between the owner and child documents. */
export function NativeDialogSurface({ children, onDismiss }: { children: ReactNode; onDismiss(): void }) {
  const ownerDocument = useOwnerDocument();
  const [opener] = useState(() => isHTMLElement(ownerDocument.activeElement) ? ownerDocument.activeElement : undefined);
  const panel = useRef<HTMLDivElement>(null);
  const source = useRef<Document | null>(null);
  const lastDocument = useRef<Document | undefined>(undefined);
  const restore = useRef<ReturnType<typeof dialogReturnFocus>>(undefined);
  const attach = useCallback((node: HTMLDivElement | null) => {
    panel.current = node;
    if (!node) return;
    const doc = node.ownerDocument;
    if (!source.current) {
      source.current = doc;
      restore.current = dialogReturnFocus(node, opener);
    }
    lastDocument.current = doc;
    trackDialogFocus(doc);
  }, [opener]);
  useLayoutEffect(() => () => restore.current?.(lastDocument.current), []);
  const portal = useNativeOverlay(true, panel, "modal");

  useLayoutEffect(() => {
    const doc = source.current;
    if (!portal || !doc) return;
    const onKey = (event: KeyboardEvent) => {
      if (isImeComposing(event) || !["Escape", "Enter", " "].includes(event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === "Escape" && !event.repeat) onDismiss();
    };
    doc.addEventListener("keydown", onKey, true);
    return () => doc.removeEventListener("keydown", onKey, true);
  }, [portal, onDismiss]);

  const scrim = <div {...dialogScrim({ onDismiss })} ref={attach}>{children}</div>;
  return portal ? <>
    <span data-dialog-in-child="" hidden />
    {createPortal(<OwnerDocumentContext.Provider value={portal.layer.root.ownerDocument}>{scrim}</OwnerDocumentContext.Provider>, portal.layer.root)}
  </> : scrim;
}

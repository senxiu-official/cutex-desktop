// The overlay dialog's frame (lib/dialogShell; docs/ui/dialog.md): scrim, position, panel, width step, and focus back to
// the opener when the dialog closes. What is inside (title, fields, buttons, keys) stays the dialog's own. Existing
// dialogs with their own layout spread `dialogScrim()` and use `dialogPanel()` instead (same look, same rules).
import type { HTMLAttributes, ReactNode } from "react";
import { dialogPanel, dialogScrim, type DialogLayer, type DialogWidth } from "../lib/dialogShell";

export interface DialogShellProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  /** A press on the scrim (outside the panel): usually the dialog's cancel. Absent: the scrim does nothing. */
  onDismiss?: () => void;
  /** Width step (default sm); null when `className` carries the dialog's own `w-…`. */
  width?: DialogWidth | null;
  /** Long content scrolls inside the panel (default); false when the dialog lays out its own header / footer. */
  scroll?: boolean;
  /** Inner padding (default p-4); false when the dialog lays out its own header and body. */
  padded?: boolean;
  /** A dialog opened over another dialog (040 §2.1 layers). */
  layer?: DialogLayer;
}

export function DialogShell({ children, onDismiss, width = "sm", scroll = true, padded = true, layer = 150, className = "", ...panel }: DialogShellProps) {
  return (
    <div {...dialogScrim({ layer, onDismiss })}>
      {/* role: Esc anywhere else stops the running turn unless a dialog is open (lib/escInterrupt). */}
      <div role="dialog" aria-modal="true" {...panel} data-dialog-shell="" className={dialogPanel({ width, scroll, className: `${padded ? "p-4" : ""} ${className}` })}>
        {children}
      </div>
    </div>
  );
}

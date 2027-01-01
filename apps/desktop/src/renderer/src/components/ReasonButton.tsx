// 带原因的禁用按钮 (owner 2026-12-09, feedback-disabled-button-reason): a button that cannot act yet says, on hover and
// on keyboard focus, what is missing and how to fix it. A disabled `<button>` gets no hover or focus, so a blocked one
// stays enabled with `aria-disabled` and its reason as the app tip (lib/tips `data-tip`); a press runs `onBlocked`
// (e.g. focus the empty field, open the missing step) instead of `onClick`. `disabled` is for a short busy state only.
import { forwardRef, type ButtonHTMLAttributes, type MouseEvent } from "react";

export type ReasonButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Why the button cannot act now, as one sentence with the fix (「先为项目「测试2」选择目录」); null/empty = it can. */
  reason?: string | null;
  /** A press while blocked: lead the user to the fix. */
  onBlocked?(): void;
};

export const ReasonButton = forwardRef<HTMLButtonElement, ReasonButtonProps>(function ReasonButton({ reason, onBlocked, onClick, onAuxClick, title, ...rest }, ref) {
  const blocked = !!reason;
  return (
    <button
      ref={ref}
      type="button"
      {...rest}
      aria-disabled={blocked || undefined}
      data-disabled-reason={reason || undefined}
      // The reason replaces the plain label as the tip; the label stays the accessible name.
      data-tip={reason || title || undefined}
      aria-description={reason || undefined}
      onClick={(e: MouseEvent<HTMLButtonElement>) => {
        if (blocked) {
          e.preventDefault();
          onBlocked?.();
          return;
        }
        onClick?.(e);
      }}
      // A middle click (new tab) is a press too: blocked, it does nothing (review P1-12 r1 P2).
      onAuxClick={(e: MouseEvent<HTMLButtonElement>) => {
        if (blocked) {
          e.preventDefault();
          return;
        }
        onAuxClick?.(e);
      }}
    />
  );
});

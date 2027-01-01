// A click-twice button on the shared mechanism (lib/armedConfirm useArmed + components/ArmedHint): the
// first click arms the same button — same label, same footprint, the danger face with the countdown — and
// a floating hint says what the second click does; the second click runs `onConfirm`. Esc, the timeout
// and the 「未开始」 note come from useArmed. `shape`: the classes both states share (size, padding, font);
// `idle`: the face while not armed. Medium-risk actions only (docs: confirm by risk); big ones use confirmDialog.
import { useEffect, useRef, type ReactNode } from "react";
import { ARMED_FACE, useArmed } from "../lib/armedConfirm";
import { ArmedHint } from "./ArmedHint";

export function ArmedButton({
  shape,
  idle,
  hint,
  onConfirm,
  onArmedChange,
  resetKey,
  disabled,
  title,
  tip,
  label,
  testId,
  hintPlacement,
  children,
  ...data
}: {
  shape: string;
  idle: string;
  hint: string;
  onConfirm(): void;
  onArmedChange?(armed: boolean): void;
  resetKey?: unknown;
  disabled?: boolean;
  title?: string;
  /** The hover tip (data-tip, lib/tips) while not armed; armed, the hint says what the next click does. */
  tip?: string;
  /** The accessible name while not armed (an icon-only face); armed, it is the hint. */
  label?: string;
  testId?: string;
  /** The hint under the button instead of above it (a dialog footer: above would cover the row over it). */
  hintPlacement?: "above" | "below";
  children: ReactNode;
  /** data-* attributes for anchors and tests (e.g. a guide's selector). */
  [data: `data-${string}`]: string | undefined;
}) {
  const [armed, setArmed] = useArmed(resetKey);
  const ref = useRef<HTMLButtonElement>(null);
  // Turning disabled (busy elsewhere, a form opened) ends the confirmation: hidden while disabled, it would come back
  // armed when the button is enabled again and the next single click would act (review P0-1 050a7bf8e P2).
  useEffect(() => {
    if (disabled) setArmed(false);
  }, [disabled, setArmed]);
  const live = armed && !disabled;
  const report = useRef(onArmedChange);
  report.current = onArmedChange;
  useEffect(() => {
    report.current?.(live);
  }, [live]);
  // Unmounted while armed (e.g. 回复 replaced the actions): the parent's armed look goes with it (review P1-12 r1 P3).
  useEffect(() => () => report.current?.(false), []);
  return (
    <>
      <button
        {...data}
        ref={ref}
        type="button"
        disabled={disabled}
        title={live ? undefined : title}
        data-tip={live ? undefined : tip}
        aria-label={live ? hint : label}
        data-armed={live || undefined}
        data-testid={testId}
        className={`${shape} ${live ? ARMED_FACE : idle}`}
        // A held Enter / Space never activates it, armed or not: the press that armed it can neither confirm nor, after
        // Esc or the timeout, arm it again (review board-avatars P3; the armed case is also in useArmed).
        onKeyDown={(e) => {
          if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (!live) return setArmed(true);
          setArmed(false);
          onConfirm();
        }}
      >
        {children}
      </button>
      {live && <ArmedHint anchor={ref} text={hint} prefer={hintPlacement} />}
    </>
  );
}

// The composer's notice (已中断, 已复制, an error) and the multi-line Enter hint, as a float (040 §2.1's one toast face)
// over the bottom of the timeline. It used to be a status line reserved under the toolbar — a permanent blank row
// (owner 2026-12-04: 「为什么底下状态栏有一个空行」); collapsing it would make the composer jump when a notice comes
// (「那可能会导致jitter……改成气泡或者飘浮的」). Now it takes no room at all: it floats right-aligned above the
// composer, and above the status row when that is the composer's neighbour (components/StatusBar), so it never covers
// the send / stop buttons, the footer controls or the status chips; only the timeline's faded last lines.
import { useLayoutEffect, useState, type RefObject } from "react";
import { Icon } from "@cutex-desktop/ui-icons";

export interface ComposerNoticeProps {
  /** The composer's root: the float is placed above it (and above the status row right before it). */
  anchor: RefObject<HTMLElement | null>;
  notice: { text: string; tone?: string } | null;
  /** The multi-line Enter hint (shown when there is no notice). */
  hint: string | null;
}

/** Gap between the float and what it sits above. */
const GAP = 6;

export function ComposerNotice({ anchor, notice, hint }: ComposerNoticeProps) {
  const shown = !!notice || !!hint;
  const [lift, setLift] = useState(0);
  useLayoutEffect(() => {
    if (!shown) return;
    const prev = anchor.current?.previousElementSibling as HTMLElement | null | undefined;
    setLift(prev?.hasAttribute("data-status-row") ? prev.offsetHeight : 0);
  }, [anchor, shown]);
  if (!shown) return null;
  return (
    <div
      className="pointer-events-none absolute right-4 bottom-full z-[8] flex max-w-[calc(100%-2rem)] justify-end"
      style={{ marginBottom: lift + GAP }}
      data-testid="composer-notice-slot"
      data-composer-notice-float=""
    >
      {notice ? (
        // An error leads with a danger icon, not a red box.
        <div role="status" data-tip={notice.text} data-tip-overflow="" data-tone={notice.tone === "error" ? "error" : undefined}
          className="float float-toast max-w-full gap-1.5 py-1 pr-2.5 pl-2 text-xs"
          data-testid="composer-notice">
          <Icon name={notice.tone === "error" ? "error" : "info"} size="xs" aria-hidden data-toast-icon="" />
          <span className="min-w-0 truncate">{notice.text}</span>
        </div>
      ) : (
        <span role="status" className="float float-toast max-w-full truncate py-1 pr-2.5 pl-2.5 text-xs text-muted" data-testid="composer-multiline-hint">{hint}</span>
      )}
    </div>
  );
}

// The line above a message bubble (owner 2026-11-30, the shared user's style): a small avatar and name in small grey
// text on the bubble's outer edge, the labels after the name. It stays one line: the labels never wrap or shrink, the
// name gives way (ellipsis, full name on hover); the line may be wider than its bubble, up to the column.
import { Fragment, type ReactNode } from "react";

export function BubbleHead({ side = "left", avatar = null, name, labels = [] }: { side?: "left" | "right"; /** Outer edge; null when `name` carries its own (components/Parties Who). */ avatar?: ReactNode; name: ReactNode; labels?: readonly ReactNode[] }) {
  const shown = labels.filter((l) => l !== null && l !== false && l !== undefined && l !== "");
  const rest = shown.length > 0 && (
    <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
      {shown.map((label, i) => (
        <Fragment key={i}>
          <span aria-hidden className="text-subtle">·</span>
          {label}
        </Fragment>
      ))}
    </span>
  );
  const who = <span className="flex min-w-0 shrink items-center gap-1 [&>*]:min-w-0">{side === "left" && avatar}{name}</span>;
  return (
    <div data-bubble-head={side} className={`flex max-w-full min-w-0 items-center gap-1.5 text-xs text-muted ${side === "right" ? "justify-end self-end" : ""}`}>
      {who}
      {rest}
      {side === "right" && avatar}
    </div>
  );
}

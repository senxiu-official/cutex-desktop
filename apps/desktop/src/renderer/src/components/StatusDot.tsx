// A small round status mark (UI audit P1-14, design 040 §1.3): one size and one set of state colours instead of
// hand-drawn `size-[7px] rounded-full bg-…` spans. `ok` = running / online, `off` = offline, `accent` = something to
// see (e.g. 「⋯ has folded items」). Pass `label` when the dot is the only place the state is said.
const TONE = { ok: "bg-ok", off: "bg-subtle/50", accent: "bg-accent" } as const;

export type StatusDotTone = keyof typeof TONE;

export function StatusDot({ tone, label, className = "", ...data }: { tone: StatusDotTone; label?: string; className?: string } & { [key: `data-${string}`]: string | undefined }) {
  return (
    <span
      {...data}
      data-status-dot={tone}
      aria-hidden={label ? undefined : true}
      role={label ? "img" : undefined}
      aria-label={label}
      className={`size-1.5 shrink-0 rounded-full ${TONE[tone]} ${className}`}
    />
  );
}

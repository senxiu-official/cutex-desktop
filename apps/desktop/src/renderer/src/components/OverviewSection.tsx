// The overview's section (owner 2026-12-03, 「项目 › 概览」 is the look to follow): the title outside the card
// (「委托 2」), a text link on the right (「全部 →」), the card under it. Shared by the project overview
// (modules/projects/pages/Overview, also the Shelf's project view) and the agent view (modules/agent-view).
import type { ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";

export interface OverviewFold {
  open: boolean;
  toggle(): void;
}

/** The section title: name, a quiet count, then (right) its buttons and the 「… →」 link. `fold`: the title folds it. */
export function OverviewHeading({ title, count, link, onLink, fold, actions }: { title: ReactNode; count?: ReactNode; link?: string; onLink?(): void; fold?: OverviewFold; actions?: ReactNode }) {
  const { t } = useI18n();
  const label = fold ? (
    <button onClick={fold.toggle} aria-expanded={fold.open} title={t(fold.open ? "projects.overview.collapse" : "projects.overview.expand")} className="press flex min-w-0 items-center gap-1 rounded-sm text-left">
      <Icon name={fold.open ? "expand" : "collapsed"} size="sm" className="shrink-0 text-subtle" />
      <span>{title}</span>
      {count !== undefined && <span className="font-normal text-subtle">{count}</span>}
    </button>
  ) : (
    <>
      <span>{title}</span>
      {count !== undefined && <span className="font-normal text-subtle">{count}</span>}
    </>
  );
  return (
    <h3 className="mb-2 flex min-w-0 items-center gap-1.5 text-sm font-semibold">
      {label}
      {(link || actions) && (
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {actions}
          {link && onLink && (
            <button onClick={onLink} className="press rounded-sm text-xs font-normal text-accent hover:underline" data-overview-link="">
              {link}<Icon name="go" size="xs" inline className="ml-1" />
            </button>
          )}
        </span>
      )}
    </h3>
  );
}

/**
 * The section's card. `maxHeight` (px): taller content scrolls inside it (the section stays one size). `flat` (the agent
 * page, owner 2026-12-22 「少边框」): no card — the title, the page's hairline between sections and space tell them apart.
 */
export function OverviewCard({ children, tone, maxHeight, flat = false }: { children: ReactNode; tone?: "warn"; maxHeight?: number; flat?: boolean }) {
  const look = flat ? (tone === "warn" ? "rounded-lg bg-warn/5" : "") : `rounded-xl border px-1 py-1 ${tone === "warn" ? "border-warn/40 bg-warn/5" : "border-border bg-surface"}`;
  return (
    <div
      className={`${look} ${maxHeight ? "overflow-y-auto overscroll-contain" : ""}`}
      style={maxHeight ? { maxHeight } : undefined}
      data-overview-card={flat ? "flat" : ""}
    >
      {children}
    </div>
  );
}

/** A card's last line: a quiet summary, and a link at the right. */
export function OverviewFooter({ children, link, onLink }: { children: ReactNode; link?: string; onLink?(): void }) {
  return (
    <div className="mt-1 flex items-center gap-1.5 border-t border-border px-2 pt-1.5 pb-1 text-xs text-subtle">
      <span className="min-w-0 truncate">{children}</span>
      {link && onLink && (
        <button onClick={onLink} className="press ml-auto shrink-0 rounded-sm text-accent hover:underline">
          {link}
        </button>
      )}
    </div>
  );
}

/** Title + card in one: what most sections are. */
export function OverviewSection({ title, count, link, onLink, actions, maxHeight, tone, flat, children, ...rest }: { title: ReactNode; count?: ReactNode; link?: string; onLink?(): void; actions?: ReactNode; maxHeight?: number; tone?: "warn"; flat?: boolean; children: ReactNode } & { [data: `data-${string}`]: string | undefined }) {
  return (
    <section className={flat ? "[&>h3]:flex-wrap" : undefined} {...rest}>
      <OverviewHeading title={title} count={count} link={link} onLink={onLink} actions={actions} />
      <OverviewCard tone={tone} maxHeight={maxHeight} flat={flat}>{children}</OverviewCard>
    </section>
  );
}

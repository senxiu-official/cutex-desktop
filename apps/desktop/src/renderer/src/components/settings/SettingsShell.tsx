// The settings page shell (owner 2026-12-16: 「顶栏变成始终固定，顶栏下面给导航」). What is above it (the page's title bar:
// title, host picker, page actions) stays put; under it the page's sections, then the scroller. The page
// declares its sections (<ShellSection id label>, in page order) so a card can move between pages later without the
// shell knowing; a top-level titled card outside any declared section is a section by its own title (Form Section).
// A section that renders nothing gets no nav item, and the row shows only with two or more.
// - Click: jump to the section (instant under reduced motion); while scrolling, the section reached is highlighted.
// - Narrow (a Shelf): sections wrap in document and keyboard order.
// - Inside the shell, a card's title row with its actions (保存, 恢复…) stays pinned while its card scrolls by
//   (components/settings/Form Section, lib/settingsShellContext).
// The settings pages' column (components/Page PageBody `shell`) uses the same nav (lib/useShellNav) over its own scroller.
import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../../i18n";
import { SettingsShellContext, ShellGroupContext } from "../../lib/settingsShellContext";
import { useShellNav, type ShellNavState } from "../../lib/useShellNav";

export function SettingsShell({ children, className = "px-3 pb-2", label, scrollerProps }: { children: ReactNode; /** Markers on the scroller (e.g. a surface's own data-* hooks). */ scrollerProps?: Readonly<Record<`data-${string}`, string>>; /** The scroller's padding (no top padding: a pinned card title sticks at the very top; the room above the first card is a spacer). */ className?: string; /** The nav's accessible name (default 「本页分区」). */ label?: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const nav = useShellNav(scroller);
  return (
    <SettingsShellContext value={nav.api}>
      <div className="flex h-full min-h-0 flex-col" data-settings-shell="">
        <ShellNav nav={nav} label={label} className="shrink-0 border-b border-border" rowClassName="px-3 py-1.5" />
        <div ref={scroller} {...scrollerProps} className={`min-h-0 flex-1 overflow-y-auto ${className}`} data-settings-shell-scroll="">
          <div className="h-2" aria-hidden />
          {children}
        </div>
      </div>
    </SettingsShellContext>
  );
}

/** The row of a shell's sections (nothing with fewer than two). */
export function ShellNav({ nav, label, className, rowClassName }: { nav: ShellNavState; label?: string; className?: string; rowClassName?: string }) {
  const { t } = useI18n();
  if (nav.shown.length < 2) return null;
  return (
    <nav aria-label={label ?? t("settings.shell.nav")} className={className} data-settings-shell-nav="">
      <div className={`flex min-w-0 flex-wrap gap-y-1 ${rowClassName ?? ""}`}>
        {nav.shown.map((e) => (
          <button key={e.id} type="button" data-shell-nav-item={e.id} aria-current={nav.current === e.id ? "location" : undefined} onClick={() => nav.jump(e.id)}
            className={`min-w-0 max-w-full break-words rounded-ctl px-2 py-0.5 text-meta focus-visible:outline-2 focus-visible:outline-accent ${nav.current === e.id ? "bg-surface-2 font-medium text-foreground" : "text-muted hover:text-foreground"}`}>
            {e.label}
          </button>
        ))}
      </div>
    </nav>
  );
}

/**
 * One section of a page in the shell: its nav label; without a shell around it, just its children. Cards and sections
 * in it are not sections of their own (the nav row is one level: a page that groups its module sections names the groups).
 */
export function ShellSection({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const shell = useContext(SettingsShellContext);
  const grouped = useContext(ShellGroupContext);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!shell || !el || grouped) return;
    return shell.register({ id, label, el });
  }, [shell, el, id, label, grouped]);
  return <div ref={setEl} data-shell-section={id}><ShellGroupContext value>{children}</ShellGroupContext></div>;
}

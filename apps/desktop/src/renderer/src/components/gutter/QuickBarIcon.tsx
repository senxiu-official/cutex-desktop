// One quick-bar entry drawn as its icon only (the folded strip's button, the composer's row; owner 2026-12-17): the
// item's icon and, when it declares `useBadge`, its mark (e.g. 变量 in effect: their number, a neutral CountBadge like the labelled trigger's) with the mark's tooltip
// over the icon (what it counts). Without a mark the icon looks as before. The mark runs in its own boundary (module
// contract §5, review 2026-12-17): a failing `useBadge` is reported against its module and that entry falls back to its
// plain icon; the other entries and the conversation stay.
import { Component, type ErrorInfo, type ReactNode } from "react";
import { bridge } from "../../bridge";
import type { GutterEntry } from "../../lib/gutterItems";
import { appModules } from "../../modules/app";
import { CountBadge } from "../Tag";

type Props = { entry: GutterEntry; hostId: string; sessionId: string; size: number };

export function QuickBarIcon(props: Props) {
  if (!props.entry.item.useBadge) return <Plain {...props} />;
  return (
    <BadgeBoundary moduleId={props.entry.moduleId} resetKey={props.sessionId} fallback={<Plain {...props} />}>
      <WithBadge {...props} />
    </BadgeBoundary>
  );
}

function Plain({ entry, size }: Props) {
  const Icon = entry.item.icon;
  return <span className="inline-flex shrink-0 items-center" data-quick-bar-icon={entry.item.id}><Icon size={size} /></span>;
}

function WithBadge({ entry, hostId, sessionId, size }: Props) {
  const badge = entry.item.useBadge!(hostId, sessionId);
  const Icon = entry.item.icon;
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5" data-quick-bar-icon={entry.item.id} data-tip={badge?.tip || undefined}>
      <Icon size={size} className={badge ? "text-foreground" : undefined} />
      {badge && <CountBadge count={badge.text} tone="neutral" data-quick-bar-badge="" />}
    </span>
  );
}

/** Like modules/Outlet ItemBoundary (reported against the module, logged), but with a fallback that fits an icon button. */
class BadgeBoundary extends Component<{ moduleId: GutterEntry["moduleId"]; resetKey: string; fallback: ReactNode; children: ReactNode }, { error: boolean; key: string }> {
  state = { error: false, key: this.props.resetKey };

  static getDerivedStateFromError() {
    return { error: true };
  }

  static getDerivedStateFromProps(props: { resetKey: string }, state: { error: boolean; key: string }) {
    return props.resetKey !== state.key ? { error: false, key: props.resetKey } : null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    try { appModules().reportError(this.props.moduleId, error); } catch { /* no module host (tests) */ }
    const stack = [error.stack, info.componentStack].filter(Boolean).join("\n");
    void bridge.shell?.logError({ kind: "error", message: `[${this.props.moduleId}] ${error.message}`, stack })?.catch(() => {});
  }

  render() {
    return this.state.error ? this.props.fallback : this.props.children;
  }
}

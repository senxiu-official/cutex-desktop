// Small status glyphs (one circle family, StatusShape; used by Services, projects and delegations), plus the status cell.
import type { StatusKind } from "../lib/status";
import type { ProjectIconChoice } from "../lib/projectIcons";
import { ProjectBadge } from "./ProjectBadge";

const TONE: Record<StatusKind, string> = {
  blocked: "text-danger",
  review: "text-warn",
  active: "text-accent",
  closed: "text-subtle",
  error: "text-danger",
  starting: "text-accent",
  running: "text-ok",
  stopped: "text-subtle",
};

/**
 * One status family (owner 2026-12-16, icon page §5: all as recommended): a circle of radius 5.5 at the icon stroke (2)
 * with a mark inside, for services, projects, delegations and jobs alike. Colour stays with the caller.
 */
export type StatusShapeKind = "running" | "waiting" | "starting" | "done" | "failed" | "error" | "stopped" | "blocked" | "review" | "active";

export function StatusShape({ shape, size, className }: { shape: StatusShapeKind; size: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className ?? ""}`} aria-hidden data-status-shape={shape}>
      {shape === "running" ? <circle cx="8" cy="8" r="5.5" fill="currentColor" stroke="none" />
        : shape === "starting" ? <circle cx="8" cy="8" r="5.5" strokeDasharray="2.6 2.4" className="origin-center animate-spin [animation-duration:3s]" />
        : <circle cx="8" cy="8" r="5.5" />}
      {shape === "done" && <path d="m5.6 8.2 1.7 1.7 3.1-3.4" />}
      {shape === "failed" && <path d="m6 6 4 4m0-4-4 4" />}
      {shape === "error" && (
        <>
          <path d="M8 5.4v3" />
          <circle cx="8" cy="10.6" r="0.5" fill="currentColor" />
        </>
      )}
      {shape === "stopped" && <rect x="6.2" y="6.2" width="3.6" height="3.6" rx="0.5" fill="currentColor" stroke="none" />}
      {shape === "blocked" && <path d="M4.2 11.8 11.8 4.2" />}
      {shape === "review" && <path d="M8 2.5a5.5 5.5 0 0 1 0 11Z" fill="currentColor" stroke="none" />}
      {shape === "active" && <path d="M8 8V2.5a5.5 5.5 0 0 1 5.5 5.5Z" fill="currentColor" stroke="none" />}
    </svg>
  );
}

const SHAPE: Record<StatusKind, StatusShapeKind> = {
  blocked: "blocked",
  review: "review",
  active: "active",
  closed: "done",
  error: "error",
  starting: "starting",
  running: "running",
  stopped: "stopped",
};

export function StatusIcon({ kind, size = 14 }: { kind: StatusKind; size?: number }) {
  return <StatusShape shape={SHAPE[kind]} size={size} className={TONE[kind]} />;
}

export function StatusCell({ kind, label, title }: { kind: StatusKind; label: string; title?: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5" title={title}>
      <StatusIcon kind={kind} />
      <span className="truncate text-xs text-muted">{label}</span>
    </span>
  );
}

/** Project as a group label: the badge (or chosen icon) + name. `color` is already a CSS colour. */
export function ProjectLabel({ name, badge, color, icon }: { name: string; badge?: string; color: string; icon?: ProjectIconChoice | null }) {
  return (
    <>
      <ProjectBadge icon={icon} badge={badge || name.slice(0, 1)} color={color} />
      <span>{name}</span>
    </>
  );
}

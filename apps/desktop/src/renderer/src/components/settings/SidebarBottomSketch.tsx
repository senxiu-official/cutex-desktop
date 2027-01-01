// 侧栏底部's choices as tiny sidebar sketches (owner 2026-12-05: 「一眼能看出区别」): a few lines with icon squares —
// separate: four rows; merged: two rows, the first with indented children; compact: one row of icons with numbers.
import type { SidebarBottom } from "../../lib/prefs";

const W = 30;
const H = 18;

function Row({ y, x = 1, line = 18, dim = false }: { y: number; x?: number; line?: number; dim?: boolean }) {
  return (
    <g opacity={dim ? 0.55 : 1}>
      <rect x={x} y={y - 1.5} width={3} height={3} rx={0.8} fill="currentColor" />
      <rect x={x + 5} y={y - 0.75} width={line} height={1.5} rx={0.75} fill="currentColor" />
    </g>
  );
}

export function SidebarBottomSketch({ mode }: { mode: SidebarBottom }) {
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden data-sidebar-bottom-sketch={mode} className="shrink-0">
      {mode === "separate" && (
        <>
          <Row y={2.5} />
          <Row y={6.8} line={15} />
          <Row y={11.1} line={15} />
          <Row y={15.4} line={12} />
        </>
      )}
      {mode === "merged" && (
        <>
          <Row y={2.5} />
          <Row y={6.8} x={5} line={13} dim />
          <Row y={11.1} line={15} />
          <Row y={15.4} x={5} line={10} dim />
        </>
      )}
      {mode === "compact" && (
        <>
          <Row y={3} line={20} dim />
          <Row y={8} line={16} dim />
          {[1, 11, 21].map((x) => (
            <g key={x}>
              <rect x={x} y={12.5} width={3.5} height={3.5} rx={0.8} fill="currentColor" />
              <rect x={x + 4.6} y={13.5} width={3} height={1.5} rx={0.75} fill="currentColor" />
            </g>
          ))}
        </>
      )}
    </svg>
  );
}

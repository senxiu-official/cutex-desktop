// `tray.entry` items with `shelfRail` (§29.1, v1.40) at the bottom of a Shelf Rail while 托盘显示 is 关闭 (owner
// 2026-12-16: 正在播放 stays reachable). One rail of the window draws them (lib/railEntries); the same components as in
// the tray, each deciding itself whether it shows (nothing plays: nothing).
import { useSlot } from "../../modules/react";
import { startedAppModules } from "../../modules/app";
import { ItemBoundary } from "../../modules/Outlet";
import { useRailEntrySpot } from "../../lib/railEntries";

/** `rank` 0: this window's focused workspace's rail; 1: another workspace's. `row`: a horizontal rail (portrait). */
export function RailTrayEntries({ rank, row = false }: { rank: number; row?: boolean }) {
  // Only the rail holding the spot (the tray off) reads the slot; before the module host starts there is nothing to draw.
  return useRailEntrySpot(rank) && startedAppModules() ? <SpotEntries row={row} /> : null;
}

function SpotEntries({ row }: { row: boolean }) {
  const entries = useSlot("tray.entry");
  const shown = entries.filter((e) => e.item.shelfRail);
  if (!shown.length) return null;
  return (
    <div data-shelf-rail-entries="" className={`shelf-rail-entries flex shrink-0 items-center gap-[3px] ${row ? "ml-auto flex-row" : "mt-auto flex-col"}`}>
      {shown.map((e) => (
        <ItemBoundary key={e.item.id} moduleId={e.moduleId}>
          <e.item.Button />
        </ItemBoundary>
      ))}
    </div>
  );
}

// What the Services overview pieces (PinnedStrip, ServiceTiles, ServiceGroups, TriageView, BatchBar) need from the
// page: one object built by ServicesPage, so the pieces can be laid out on one page or split (entry / management)
// without moving logic. Types, and the drag type a row uses to be pinned.
import type { ReactNode } from "react";
import type { ServicePin } from "../../../lib/servicePinList";
import type { MenuEntry } from "../../../lib/contextMenu";
import type { HostLook } from "../../../lib/hostScope";
import type { IdlePreset } from "../lifecycle";
import type { KindGroup, OverviewRow, Tile } from "../overview";

export type Row = OverviewRow;

/** dataTransfer type of a service dragged onto 置顶 (its row key). */
export const PIN_DRAG = "application/x-cutex-service-pin";

export interface RowProject { hostId: string; id: string; name: string; badge?: string; color: string; icon?: unknown; directorId: string | null; director: string | null }

export interface OverviewGroup { key: string; label: ReactNode; hostId: string; projectId: string | null; rows: Row[] }

/** A row's timing words (「19 小时后休眠」), the exact time / deadline on hover, amber for a failed wake. */
export interface Timing { text: string; title: string; warn: boolean; reclaim: "idle" | "expires" | null }

export interface OverviewApi {
  now: number;
  /** Below ~40rem: rows fold into two lines, the pinned area has 2 columns. */
  narrow: boolean;
  /** A wide row short of ~64rem: the uptime column is dropped first. */
  dense?: boolean;
  /** Pinned cards per row (2 narrow, 3–4 wide). */
  pinColumns: number;
  hostLook(hostId: string): HostLook | undefined;
  /** Several hosts are shown: each row carries its host mark. */
  marks: boolean;
  idleOn(hostId: string): boolean;
  stale(row: Row): boolean;
  organizable(row: Row): boolean;
  /** The host serves tiles (a pinned card shows its tile title / badge). */
  tileEnabled(row: Row): boolean;
  policyEditable(row: Row): boolean;
  /** Supervised, manageable, running or starting: 停止 applies. */
  stoppable(row: Row): boolean;
  setPreset(rows: readonly Row[], preset: IdlePreset): void;
  action(rows: readonly Row[], kind: "stop" | "start" | "restart"): void;
  hide(rows: readonly Row[]): void;
  /** The ⋯ / context menu of a row (the service menu with 置顶 / 取消置顶 first). */
  menu(row: Row): MenuEntry[];
  open(row: Row): void;
  toggleLogs(row: Row): void;
  logs(row: Row): ReactNode;
  /** 「N 后休眠」 / 「已休眠于…」 under the state word, or null. */
  /** When it sleeps next / slept / failed to wake / is reclaimed: shown after the stop policy. */
  timing(row: Row): Timing | null;
  projectOf(row: Row): RowProject | null;
  /** Opens the project's Director with a drafted request to choose these services' stop policy; null: not possible (why). */
  askDirector(rows: readonly Row[]): (() => void) | null;
  /** The listed tile's badge (no tile request from a row). */
  badgeOf(row: Row): string | null;

  selected: ReadonlySet<string>;
  toggleSelected(key: string): void;
  clearSelected(): void;

  /** Pins of the hosts shown whose lists are loaded (a host still loading shows none rather than 已不存在). */
  pins: readonly ServicePin[];
  pinned: ReadonlySet<string>;
  /** 管理服务: 「置顶 N」 shows only the pinned rows. */
  pinnedOnly?: boolean;
  setPinnedOnly?(on: boolean): void;
  /** 管理服务: the kind filter (网页服务 / 后台应用 / 静态页 / 外部). */
  kind?: KindGroup | null;
  setKind?(kind: KindGroup | null): void;
  pin(row: Row, at?: { key: string; after: boolean }): void;
  unpin(key: string): void;
  movePin(key: string, target: string, after: boolean): void;

  tile: Tile | null;
  setTile(tile: Tile | null): void;
  purpose: string | null;
  setPurpose(purpose: string | null): void;
}

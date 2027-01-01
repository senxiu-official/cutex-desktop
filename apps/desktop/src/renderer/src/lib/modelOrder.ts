// One display order for the account catalog and picker. The host's raw ids (including
// the base of a named configuration), never editable labels, determine the version.
import { claudeIdInfo, foldClaudeModels } from "@cutex-desktop/cutex-client/models";
import type { SessionResource } from "@cutex-desktop/protocol";
import type { ProfileModelsView } from "../../../shared/ipc";
import { agentsByModelRow } from "./modelModalities";
import { modelListColumns } from "./profileModels";

export interface ModelOrder {
  defaultId: string | null;
  users: ReadonlyMap<string, readonly SessionResource[]>;
  baseIds: ReadonlyMap<string, string>;
  positions: ReadonlyMap<string, number>;
}

export function catalogRows(view: ProfileModelsView) {
  return modelListColumns(view).claude
    ? foldClaudeModels(view.models, r => r.id, r => r.displayName, view.selectedModel ?? null)
    : null;
}

export function catalogOrder(view: ProfileModelsView, sessions: readonly SessionResource[], folded = catalogRows(view)): ModelOrder {
  const users = agentsByModelRow(sessions, view.profile, view.models.map(r => r.id));
  const baseIds = new Map(view.models.map(r => [r.id, r.requestModel || r.id]));
  let defaultId = view.selectedModel || view.models.find(r => r.isDefault)?.id || null;
  // An alias's folded context option belongs to that row. Its fixed target still has its own row.
  for (const row of folded ?? []) {
    const id = row.item.id;
    if (defaultId && row.folded.includes(defaultId)) defaultId = id;
    for (const other of row.folded) {
      const extra = users.get(other);
      if (extra) users.set(id, [...(users.get(id) ?? []), ...extra]);
    }
  }
  const positions = new Map((folded?.map(r => r.item) ?? view.models).map((r, i) => [r.id, i]));
  return { defaultId, users, baseIds, positions };
}

export interface OrderRow {
  id: string;
  isDefault?: boolean;
  primary?: boolean;
  current?: boolean;
}

export function usagePriority(row: OrderRow, order?: ModelOrder): number {
  if (order?.defaultId ? order.defaultId === row.id : row.isDefault) return Infinity;
  return order?.users.get(row.id)?.length ?? (row.current && !order ? 1 : 0);
}

function versionOf(id: string): number[] {
  const claude = claudeIdInfo(id);
  if (claude.version) return claude.version;
  // Exclude dates and build stamps. Compare segments as integers so 6.10 ranks above 6.9.
  const base = id.replace(/-(?:\d{2}-\d{4}|\d{4}-\d{2}-\d{2}|\d{8})$/, "");
  const version = /(?:^|[-_v])(\d{1,2}(?:\.\d+)*)(?=$|[-_\[])/i.exec(base)?.[1];
  return version ? version.split(".").map(Number) : [];
}

export function orderedModels<T>(rows: readonly T[], identify: (item: T) => OrderRow, order?: ModelOrder): T[] {
  return rows.map(item => {
    const row = identify(item);
    return { item, position: order?.positions.get(row.id) ?? Infinity, priority: usagePriority(row, order), primary: !!row.primary, version: versionOf(order?.baseIds.get(row.id) ?? row.id) };
  }).sort((a, b) => {
    if (a.priority !== b.priority) return b.priority - a.priority;
    if (a.primary !== b.primary) return Number(b.primary) - Number(a.primary);
    for (let i = 0; i < Math.max(a.version.length, b.version.length); i++) {
      const diff = (b.version[i] ?? -1) - (a.version[i] ?? -1);
      if (diff) return diff;
    }
    // The runtime may enumerate equal versions in a different order from the catalog.
    return a.position === b.position ? 0 : a.position - b.position;
  }).map(r => r.item);
}

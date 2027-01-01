import type { SidebarSnapshot } from "../../../shared/ipc";
import { resolveId } from "./shortIds";

type Row = SidebarSnapshot["active"][number];
type Sidebar = SidebarSnapshot | null | undefined;
// A published list is immutable. Keep the last row per id, as rowsOf does.
const indexes = new WeakMap<readonly Row[], Map<string, Row>>();
function index(rows: readonly Row[] | undefined) {
  if (!rows) return;
  let map = indexes.get(rows);
  if (!map) {
    map = new Map();
    for (const row of rows) map.set(row.cutexSessionId, row);
    indexes.set(rows, map);
  }
  return map;
}

export function sessionRow(sidebar: Sidebar, id: string) {
  return index(sidebar?.active)?.get(id) ?? index(sidebar?.retired)?.get(id) ?? null;
}

function* ids(sidebar: Sidebar) {
  yield* index(sidebar?.active)?.keys() ?? [];
  yield* index(sidebar?.retired)?.keys() ?? [];
}

// Keep just this subscriber's last answer. A short reference must be unique across both
// hosts, even though the row that will supply its avatar can only come from one of them.
export function sessionResolver(ref: string | null | undefined) {
  let focus: Sidebar, conversation: Sidebar, result: string | null = null;
  return (a: Sidebar, b: Sidebar) => {
    if (!ref || (a === focus && b === conversation)) return result;
    focus = a;
    conversation = b;
    if (sessionRow(a, ref) || (b !== a && sessionRow(b, ref))) return (result = ref);
    function* candidates() {
      yield* ids(a);
      if (b !== a) yield* ids(b);
    }
    result = resolveId(ref, candidates());
    return result;
  };
}

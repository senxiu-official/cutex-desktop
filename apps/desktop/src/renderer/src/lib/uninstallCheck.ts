// 撤销安装 → 再检查一次 (review of audit3 P3-15, R1): a read only, never the uninstall itself. It reads the host's
// component list (GET) and says how many agents still pin that version; the uninstall button comes back only when none
// do. cutex still decides on the uninstall press (undo records, an agent pinning it meanwhile): a refusal then greys
// the button again.
import { apiFor } from "../bridge";

export type UninstallUse = { pinnedBy: number } | { error: string };

/** Agents / sessions pinning `version` of `component` on the host now (the components list's `pinnedBy`). */
export async function uninstallUse(hostId: string, component: string, version: string): Promise<UninstallUse> {
  try {
    const list = await apiFor(hostId).components();
    const row = list?.components.find((c) => c.name === component)?.versions.find((v) => v.version === version);
    if (!row) return { error: "version_not_listed" };
    return { pinnedBy: row.pinnedBy };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

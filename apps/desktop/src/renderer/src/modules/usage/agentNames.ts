// 用量 by 成员 (owner 2026-12-07): each row's agent shows the name the agent lists know (lib/spendMember), not the
// ledger's key. A session ID that names no agent we know keeps its ID as the series (one series per agent) and reads
// 未知成员, the ID in the tooltip. Pure; non-component file.
import type { UsageReport } from "../../../../shared/ipc";
import type { SpendMember } from "../../lib/spendMember";

export interface AgentNamed {
  report: UsageReport;
  /** Series that are raw session IDs (shown as 未知成员). */
  unknown: ReadonlySet<string>;
}

type Resolve = (key: string, ledgerName: string | null | undefined, hostId: string | null) => Pick<SpendMember, "name">;

export function withAgentNames(report: UsageReport, resolve: Resolve): AgentNamed {
  const unknown = new Set<string>();
  const rows = report.rows.map((r) => {
    const key = r.key.agent;
    if (!key) return r;
    const hostId = (r.key as { hostId?: string }).hostId ?? null;
    const name = resolve(key, r.key.agentName, hostId).name;
    if (!name) unknown.add(key);
    const shown = name ?? key;
    return shown === r.key.agentName ? r : { ...r, key: { ...r.key, agentName: shown } };
  });
  return { report: { ...report, rows }, unknown };
}

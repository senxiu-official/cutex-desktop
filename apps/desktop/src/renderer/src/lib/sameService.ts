import type { JobResult } from "../../../shared/ipcJobs";
import type { SwitchIssue } from "../../../shared/sameService";
import type { translate } from "../i18n";
import { knownOr } from "./unknownCode";

export function switchProblem(t: typeof translate, issue: SwitchIssue): string {
  return knownOr(t, "sameService.error", issue.code, "sameService.error");
}

export async function switchCall<Value>(call: () => Promise<JobResult<Value>>): Promise<JobResult<Value>> {
  try {
    return await call();
  } catch {
    return { ok: false, code: "unreachable", message: "" };
  }
}

export const uncertainSwitch = (issue: SwitchIssue) => issue.code === "unreachable" || issue.code === "invalid_reply" || issue.code === "outcome_unknown";

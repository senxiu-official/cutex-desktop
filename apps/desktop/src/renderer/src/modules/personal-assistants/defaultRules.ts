// 新建个人助理 「默认自动批准」 (owner 2026-11-29, cutex r303): the host's create-options name the approval-rule kinds a new
// assistant starts with; the owner flips any of them and only the flipped kinds are sent (omitted = the host's default).
import { PA_DEFAULT_RULE_KINDS, type PaApprovalRulesOptions, type PaCreateInput, type PaDefaultRuleKind } from "../../../../shared/personalAssistants";

export type DefaultRules = Record<PaDefaultRuleKind, boolean>;

/** The kinds whose choice differs from the host's default; undefined when none does (send nothing). */
export function changedRules(options: PaApprovalRulesOptions | null | undefined, chosen: DefaultRules | null): PaCreateInput["approvalRules"] {
  if (!options || !chosen) return undefined;
  const changed = PA_DEFAULT_RULE_KINDS.filter((k) => chosen[k] !== options.defaults[k]);
  return changed.length ? Object.fromEntries(changed.map((k) => [k, chosen[k]])) as PaCreateInput["approvalRules"] : undefined;
}

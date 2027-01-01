// 批量换模型's 应用 reason (review P1-7), apart from lib/batchModel so its mocks stay as they are.
import type { BatchRow } from "./batchModel";
/**
 * Why 应用 cannot act now, by the step the dialog is at (review P1-7): no source model in scope, no source / target
 * chosen yet, the account's model list could not be read (review 083af0269: a failed read is not 「没有别的模型」),
 * no other model on that account, nobody on that model, every listed agent blocked, or none ticked.
 */
export type BatchApplyBlock = "noSources" | "pickFirst" | "catalogFailed" | "noTargets" | "noneToChange" | "allBlocked" | "tickFirst";
export function batchApplyBlock(o: { sources: number; source: boolean; catalogFailed?: boolean; targets: number | null; target: boolean; rows: readonly Pick<BatchRow, "block">[]; ticked: number }): BatchApplyBlock | null {
  if (o.ticked > 0) return null;
  if (o.sources === 0) return "noSources";
  if (o.source && o.catalogFailed) return "catalogFailed";
  if (o.source && o.targets === 0) return "noTargets";
  if (!o.source || !o.target) return "pickFirst";
  if (o.rows.length === 0) return "noneToChange";
  if (o.rows.every((r) => r.block)) return "allBlocked";
  return "tickFirst";
}

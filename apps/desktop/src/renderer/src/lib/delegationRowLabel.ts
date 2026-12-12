// The words for a delegation on a tool row (components/DelegationRowRef). Pure, so it is unit-tested.
import { isSessionRef } from "./shortIds";
import type { TaskRowDelegation } from "./taskRows";

/** The store's record fields the label uses. */
export interface DelegationRecordLike { askId?: string; title?: string | null; targetName?: string | null; target?: string | null }

/**
 * `text`: 「title → handler」, the title alone, or the id when nothing is known. `title` (tooltip): the id,
 * with the full title when the line is truncated. `name` / `handler`: the two parts, so the row can put the handler's
 * avatar before its name (owner 2026-12-05: 「→ Mika」 had none, unlike the 留言 rows); `name` is the id only when
 * neither the title nor the handler is known.
 */
export function delegationRowLabel(ref: TaskRowDelegation, record: DelegationRecordLike | null | undefined, sessionName: string | null): { text: string; title: string; name: string | null; handler: string | null } {
  const title = record?.title?.trim() || ref.title?.trim() || null;
  // The handler's current name when its session resolves (owner 2026-12-11: a renamed agent shows its new name), else
  // the name the record or transcript kept.
  const handler = sessionName || record?.targetName?.trim() || (ref.target && !isSessionRef(ref.target) ? ref.target : null);
  const text = title ? (handler ? `${title} → ${handler}` : title) : handler ? `${ref.id} → ${handler}` : ref.id;
  return { text, title: title ? `${text}\n${ref.id}` : ref.id, name: title ?? (handler ? null : ref.id), handler };
}

// 进展's short sections (owner 2026-12-21: 「要处理经常容易太小，不好选」): on the agent page a status section shows at most
// `limit` rows of its list and a 「还有 N 条 · 全部 ›」 line that opens the section as its own sub-page (the full list).
// Owner 2026-12-22 (方案 1): 进展 is an overview — `compact` asks for one line per row (no options, no bodies, no
// finished / recent folds); the whole list is the section's own tab or sub-page.
// App-internal (the status slot's public Body contract is unchanged): the long lists of the bundled modules (要处理,
// 委托, 闹钟) read it; another section is clipped by height instead (modules/conversation/AgentView).
import { createContext, useContext } from "react";
import { CAPSULE_LINE } from "./capsuleRows";
import { useI18n } from "../i18n";

export interface StatusListLimit {
  /** Rows a list shows at most. */
  limit: number;
  /** Opens the section's full list (its sub-page or tab). */
  openAll(): void;
  /** The overview: one line per row, nothing folded under the list. */
  compact?: boolean;
}

export const StatusListLimitContext = createContext<StatusListLimit | null>(null);

/** An agent page can be bound to another host from the focused conversation. */
export const StatusHostContext = createContext<string | null>(null);

/** The limit the section is drawn under; null: the full list (the sub-page, the capsule, a Shelf page). */
export const useStatusListLimit = (): StatusListLimit | null => useContext(StatusListLimitContext);

/** The first `limit` rows and how many are left out (all of them without a limit). */
export function limitRows<T>(rows: readonly T[], limit: StatusListLimit | null, used = 0): { shown: T[]; hidden: number } {
  if (!limit) return { shown: [...rows], hidden: 0 };
  const room = Math.max(0, limit.limit - used);
  return { shown: rows.slice(0, room), hidden: Math.max(0, rows.length - room) };
}

/** 「还有 N 条 · 全部 ›」 under a limited list. */
export function MoreRows({ n }: { n: number }) {
  const { t } = useI18n();
  const limit = useStatusListLimit();
  if (!limit || n <= 0) return null;
  return (
    <button type="button" onClick={limit.openAll} data-status-more={n} className={`${CAPSULE_LINE.replace("text-subtle", "text-accent")} press hover:bg-hover`}>
      {t("conversation.agentView.more", { n })}
    </button>
  );
}

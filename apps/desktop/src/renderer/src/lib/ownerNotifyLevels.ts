// 主人通知's levels live in one place (owner 2026-12-09): the owner_notify tool card says what the tool is (who may
// use it, its limits) and has one row 「这些消息怎么提醒你」 with the event preset's name, which opens 通知 › 高级规则
// at the 主人通知 rows. The table of what an agent marked → the level you get is only there (it was in the card too,
// with the same words on both sides: 「告知 → 记录」 read as a contradiction). The notifications module renders that
// row (it has the host's levels) and hands it to the card (module owner-notify) through this context.
import { createContext, useContext, type ReactNode } from "react";

export interface OwnerNotifyLevelsSlot {
  /** The row linking to the 主人通知 levels on 高级规则 (null: the host has no notification levels). */
  link: ReactNode;
}

export const OwnerNotifyLevelsContext = createContext<OwnerNotifyLevelsSlot | null>(null);

/** The 主人通知 card's link row to its levels on 高级规则 (null when `show` is false or the host has none). */
export function useOwnerNotifyLevelsLink(show: boolean): ReactNode {
  const slot = useContext(OwnerNotifyLevelsContext);
  return show ? (slot?.link ?? null) : null;
}

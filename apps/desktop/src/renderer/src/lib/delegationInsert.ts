// 插入 (a queued message steered now) while the agent may be running a delegation turn (owner 2026-12-17: 「这是第几次回退
// 了」「不是都可以选择加入此委托，怎么隔三差五就要搞成不能插话」). The composer offers 加入此委托 / 保持排队 whenever the host's
// running turn is a delegation turn — whether or not the timeline holds its ASK row — and, when the host refuses a 插入
// with delegationTurn anyway (its turn moved on after the composer looked), reads again and offers it on the spot.
import type { OwnerJoinDelegation } from "@cutex-desktop/protocol";
import { translate, type MessageKey } from "../i18n";
import { agentState, featuresOf, useApp, viewOf } from "../store";
import { hostDelegations, loadSessionDelegations, useDelegations } from "./delegationStore";
import { currentDelegationTurn, delegationJoinIntent, delegationTurnUnconfirmed, OWNER_JOIN_FEATURE, queueSendNowMode, type DelegationTurn } from "./delegationTurn";
import { DelegationTurnRefused } from "./queueSteer";

export interface InsertContext {
  hostId: string;
  sessionId: string;
  /** The composer's view as it rendered (null = no delegation turn known). */
  delegation: DelegationTurn | null;
  joinIntent: OwnerJoinDelegation | undefined;
  /** The host runs a turn the composer cannot classify yet (lib/delegationTurn delegationTurnUnconfirmed). */
  unconfirmed: boolean;
  allowSteerKeys: boolean;
  notify(text: string): void;
  /** 加入此委托 (true) or keep it queued (false). */
  confirmJoin(preview: string): Promise<boolean>;
}

const t = (key: MessageKey) => translate(key);

/**
 * The host's turn and this agent's delegations read again: before a 插入 while the composer cannot tell whether the turn
 * is a delegation turn, and after the host refused one with delegationTurn. Says it is checking at once (a click is
 * never silent). `delegation`: it is (or may still be) a delegation turn; `intent`: the join to send.
 */
export async function recheckDelegationTurn(ctx: Pick<InsertContext, "hostId" | "sessionId" | "notify">): Promise<{ delegation: boolean; intent?: OwnerJoinDelegation }> {
  const { hostId, sessionId } = ctx;
  ctx.notify(t("delegationTurn.checking"));
  await Promise.all([useApp.getState().refreshInputs(sessionId, hostId), loadSessionDelegations(sessionId, true, hostId)]).catch(() => {});
  const s = useApp.getState();
  const delivery = agentState(s.inputs, hostId, sessionId)?.delivery;
  const view = viewOf(s, hostId, sessionId);
  const features = featuresOf(s, hostId);
  const turn = currentDelegationTurn(view?.timeline ?? null, hostDelegations(useDelegations.getState().byKey, hostId), features, delivery?.turn ?? null, sessionId);
  if (!turn) return { delegation: delegationTurnUnconfirmed(delivery, null) };
  return { delegation: true, intent: delegationJoinIntent(turn, delivery?.turn?.turnId, delivery?.runtimeGeneration ?? view?.runtimeGeneration ?? 0, features) };
}

/**
 * The join to send with a 插入: `undefined` = no delegation turn (a plain 插话); null = keep the message queued (the
 * owner chose so, or the delegation could not be confirmed); else the owner's 加入此委托.
 */
export async function joinForInsert(ctx: InsertContext, preview: string): Promise<OwnerJoinDelegation | undefined | null> {
  let isDelegation = !!ctx.delegation, intent = ctx.delegation ? ctx.joinIntent : undefined, rechecked = false;
  // Read again while the turn cannot be classified, or is known as a delegation turn but its join is not (the record not
  // loaded yet, e.g. after a compaction: no ASK row, attempt 0); never a joinChanged note from a half-loaded view.
  if (ctx.unconfirmed || (ctx.delegation && !ctx.joinIntent)) {
    ({ delegation: isDelegation, intent } = await recheckDelegationTurn(ctx));
    rechecked = isDelegation;
  }
  if (!isDelegation) return undefined;
  const features = featuresOf(useApp.getState(), ctx.hostId);
  if (!intent || !features.has(OWNER_JOIN_FEATURE)) {
    ctx.notify(t(rechecked ? "delegationTurn.stillChecking" : "queue.steer.joinChanged"));
    return null;
  }
  if ((rechecked || queueSendNowMode({ delegation: true, allowSteerKeys: ctx.allowSteerKeys }) === "confirm") && !(await ctx.confirmJoin(preview))) return null;
  return intent;
}

/**
 * Run a 插入 (`send`, with the join or undefined). A delegationTurn refusal of a plain 插入 reads again and offers
 * 加入此委托 on the spot; only when no join can be made does it say the message stays queued.
 */
export async function insertWithDelegationCheck(ctx: InsertContext, preview: string, send: (join: OwnerJoinDelegation | undefined, refusal: "throw" | undefined) => Promise<void>): Promise<void> {
  const join = await joinForInsert(ctx, preview);
  if (join === null) return;
  try {
    await send(join, "throw");
  } catch (error) {
    if (!(error instanceof DelegationTurnRefused)) throw error;
    const fresh = await recheckDelegationTurn(ctx);
    if (!fresh.intent || !featuresOf(useApp.getState(), ctx.hostId).has(OWNER_JOIN_FEATURE)) { ctx.notify(t("queue.steer.delegationTurn")); return; }
    if (await ctx.confirmJoin(preview)) await send(fresh.intent, undefined);
  }
}

// Browser-preview data for delegations (委托): two agents, Lead (requester) and Helper (handler),
// with agent_delegate calls, ASK / ANSWER events with their views, the cutex asks API and a timed
// replay (progress → answered → closed, the next queued delegation starting). Between them the
// delegations cover every status row of the card table (DESIGN §4.21). Collected by dev/mockModules.ts (dev/mockTypes.ts).
import type { MockCore, ModuleMock } from "../../dev/mockTypes";
import { CONT_LEGACY, CONT_STALL, R357, ROUTING_SCENE, RECEIPTS, PROJECT_PAUSE } from "./mock.fixtures";
import { continuationAllowApi, routingMockApi } from "./mock.routing";
import { asks } from "./mock.scenarios";
import { SHORT_ID_OFF, mockDelegationApi, admissionOf, currentTurnOf } from "./mock.asks";
import { leadThread, helperThread, startDelegationReplay } from "./mock.replay";
import { actionReceiptThread, RECEIPT_SCENE } from "./mock.actionReceipts";
import { withRunControl, withProjectPause } from "./mock.projectBatch";
import { createUpgradeMock } from "./mock.upgrade";

export { mockActivityLink } from "./mock.asks";
export { createUpgradeMock, type UpgradeMockOptions } from "./mock.upgrade";

export const mock: ModuleMock = {
  features: { new: [...(RECEIPTS ? ["peer-delivery-receipts-v1"] : []), "owner-ask-disposition-v1", "ask-stop-settlement-v1", "stop-answer-admission-v1", "delegation-tree-stop-v1", "delegation-routing-v1", "project-run-control-v1", "delegation-continuation-v1", ...(CONT_LEGACY ? [] : ["delegation-continuation-approval-v1"]), ...(CONT_STALL ? ["delegation-continuation-stall-v1"] : []), ...(R357 ? ["delegation-continuation-conditions-v1"] : []), "agent-activity-v1", "agent-archive-kind-v1", ...(SHORT_ID_OFF ? [] : ["asks-short-id-lookup-v1"]), ...(ROUTING_SCENE ? ["delegation-review-refs"] : [])] },
  api: (core) => {
    const control = withRunControl(createUpgradeMock("local"));
    const base = { ...mockDelegationApi(), ...(!core.legacy ? (PROJECT_PAUSE ? withProjectPause(control, core) : control) : {}) };
    const withAllow = continuationAllowApi(base, asks, core);
    return ROUTING_SCENE ? routingMockApi(withAllow, asks, core) : withAllow;
  },
  remote: (hostId) => ({ ...mockDelegationApi(), ...withRunControl(createUpgradeMock(hostId)) }),
  admission: (sessionId) => admissionOf(sessionId),
  currentTurn: (sessionId) => currentTurnOf(sessionId),
  thread: (sessionId) => actionReceiptThread(sessionId) ?? (sessionId === "lead" ? leadThread() : sessionId === "helper" ? helperThread() : null),
  start(core: MockCore) {
    if (ROUTING_SCENE || RECEIPT_SCENE) return;
    if (core.legacy) return;
    // Helper's delegation turns count as busy, so sends while one runs queue / steer like a live agent.
    core.markBusy("helper", "helper-t2");
    startDelegationReplay(
      (sessionIds, method, params) => core.emitCutex(sessionIds, method, params),
      (sessionId, method, params) => {
        const turnId = (params as { turn?: { id?: string } }).turn?.id;
        if (method === "turn/started" && turnId) core.markBusy(sessionId, turnId);
        if (method === "turn/completed") core.markIdle(sessionId);
        core.nativeEvent(sessionId, method, params);
      },
    );
  },
};

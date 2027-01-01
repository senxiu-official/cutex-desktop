import { validatePressKey } from "@cutex-desktop/browser-cdp";
import { endsBrowserActionBatch, isBrowserEditAction, ProtocolError,
  type BrowserAction, type BrowserOperation, type BrowserOperationResult } from "@cutex-desktop/browser-protocol";
import { BrowserRelayError, EDIT_ACTIONS_CAPABILITY } from "./relayTypes";

/** Shape validation belongs to the wire parser. Key vocabulary depends on this connection. */
export function validateEditAction(action: BrowserAction, enabled: boolean): void {
  if (!enabled && isBrowserEditAction(action)) throw new ProtocolError("unsupported_operation", `Requires ${EDIT_ACTIONS_CAPABILITY}`);
  if (action.kind === "press") validatePressKey(action.key, enabled);
}

export function validateEditRequest(operation: BrowserOperation, enabled: boolean): void {
  if (operation.kind === "tab.act") validateEditAction(operation.action, enabled);
  if (operation.kind !== "tab.actBatch") return;
  for (const [i, action] of operation.actions.entries()) {
    validateEditAction(action, enabled);
    if (isBrowserEditAction(action) && i < operation.actions.length - 1 && endsBrowserActionBatch(action))
      throw new ProtocolError("invalid_request", "Double-click and Space must be the final action");
  }
}

/** Only the existing, action-appropriate fields may leave main for these inputs. */
export function validateEditReceipt(operation: BrowserOperation, result: BrowserOperationResult, readback: boolean): void {
  if (operation.kind === "tab.act" && result.kind === "tab.act" && isBrowserEditAction(operation.action) && result.scroll)
    throw new BrowserRelayError("invalid_result");
  if (result.kind !== "tab.actBatch" || operation.kind !== "tab.actBatch") return;
  for (const [i, step] of result.steps.entries()) {
    const action = operation.actions[i]!;
    if (step.status === "failed" && step.kind === "dblclick" && action.kind !== "dblclick")
      throw new BrowserRelayError("invalid_result");
    if (!isBrowserEditAction(action)) continue;
    if (step.status === "done" && step.value !== undefined) throw new BrowserRelayError("invalid_result");
    if (step.status === "failed" && (step.kind !== undefined || step.ref !== undefined)
      && (!readback || step.kind !== action.kind || !("ref" in action) || step.ref !== action.ref))
      throw new BrowserRelayError("invalid_result");
  }
}

import { ProtocolError, type BrowserAction, type BrowserClickDialogResult, type BrowserOperation, type BrowserOperationResult } from "@cutex-desktop/browser-protocol";

export const CLICK_DIALOG_CAPABILITY = "browser-click-dialog-v1";

export function hasDialogAcceptPreset(operation: BrowserOperation): boolean {
  const preset = (action: BrowserAction) => action.kind === "dialog" && action.response === "accept";
  return operation.kind === "tab.act" ? preset(operation.action)
    : operation.kind === "tab.actBatch" && operation.actions.some(preset);
}

const bound = (action?: BrowserAction) => action?.kind === "click" ? action.dialog : undefined;
export function acceptsImplicitPrompt(operation: BrowserOperation): boolean {
  const implicit = (action: BrowserAction) => {
    const dialog = bound(action);
    return dialog?.type === "prompt" && dialog.response === "accept" && dialog.text === undefined;
  };
  return operation.kind === "tab.act" ? implicit(operation.action)
    : operation.kind === "tab.actBatch" && operation.actions.some(implicit);
}
export function wantsClickDialog(operation: BrowserOperation): boolean {
  const requested = (action: BrowserAction) => action.kind === "click" && Object.hasOwn(action, "dialog");
  return operation.kind === "tab.act" ? requested(operation.action)
    : operation.kind === "tab.actBatch" && operation.actions.some(requested);
}

/** A receipt belongs to the exact negotiated click, never to another step or the legacy preset. */
export function checkClickDialogResult(operation: BrowserOperation, result: BrowserOperationResult): void {
  function check(dialog: BrowserClickDialogResult | undefined, action?: BrowserAction) {
    if (!dialog) return;
    const expected = bound(action);
    if (!expected || (dialog.matched && dialog.actualType !== undefined && dialog.actualType !== expected.type)
      || (dialog.responseApplied && (!dialog.matched || !dialog.handled || dialog.expired || dialog.reason !== undefined))
      || (dialog.reason === "not_opened" && (dialog.matched || dialog.handled || dialog.actualType || dialog.dialogId))
      || (dialog.reason === "expired" && !dialog.expired)
      || (dialog.reason === "mismatch" && dialog.matched))
      throw new ProtocolError("invalid_request", "Invalid click dialog receipt");
  }
  if (result.kind === "tab.act" && operation.kind === "tab.act") {
    if (result.dialog && result.scroll) throw new ProtocolError("invalid_request", "Unexpected scroll on a dialog click");
    check(result.dialog, operation.action);
  }
  if (result.kind === "tab.actBatch" && operation.kind === "tab.actBatch") {
    result.steps.forEach((step, index) => {
      if (step.status === "not_run" || !step.dialog) return;
      const action = operation.actions[index];
      if (index !== result.steps.length - 1 || (step.status === "done" && step.value !== undefined)
        || (step.status === "failed" && ((step.kind && step.kind !== "click")
          || (step.ref && action?.kind === "click" && action.ref !== step.ref))))
        throw new ProtocolError("invalid_request", "Unexpected dialog batch receipt");
      check(step.dialog, action);
    });
  }
}

// Observe only runtime runs started by this desktop. Existing cutex run snapshots own progress.
import type { RuntimePackageRun, RuntimePackageRunItem, RuntimePackagesView } from "../../../shared/ipc";
import { translate, type MessageKey } from "../i18n";
import { beginOperation, replaceOperationItems, itemRunning, type OperationItem } from "./backgroundOperations";

interface RuntimeReceipt {
  host: string;
  id: string;
  starting: boolean;
  native: RuntimePackageRun | null;
  claude: RuntimePackageRun | null;
  failures: OperationItem[];
  retryNative(id: string): Promise<unknown>;
  retryClaude(id: string): Promise<unknown>;
  retryOnline(id: string): Promise<unknown>;
}
const receipts = new Map<string, RuntimeReceipt>();
/** cutex's refusal of a saved model / reasoning effort the runtime no longer offers (profiles/pinned_selection Unavailable),
 *  as it ends a review refusal of an active agent: 「current runtime home is invalid: Model X is unavailable …」. */
const SELECTION_GONE = /\bmodel \S+ is unavailable\b|\breasoning effort \S+ is not offered by model\b/i;
function detailOf(item: RuntimePackageRunItem): string | undefined {
  // cutex's own words for this skip are English diagnostics; the owner reads ours.
  if (item.code === "historyArchived") return translate("runtimePackages.skip.historyArchived");
  if (item.code === "archived") return translate("runtimePackages.skip.archived");
  // An archived agent whose saved model or reasoning effort is gone (cutex skips it); an active one fails review.
  if (item.code === "modelUnavailable") return translate("runtimePackages.skip.modelUnavailable");
  if (item.code === "reviewRefused" && item.reason && SELECTION_GONE.test(item.reason)) return translate("runtimePackages.fail.modelUnavailable");
  if (item.reason) return item.reason;
  if (item.code === "hostBusy") return translate("hostAction.exhausted");
  if (["busy","alreadyCurrent","notFound","contractChanged","notEligible"].includes(item.code ?? "")) return translate(`runtimePackages.skip.${item.code}` as MessageKey);
  if (["offlineFailed","staleClaim","reviewRefused","targetMismatch","selectedChanged","applyFailed","revertFailed","interrupted"].includes(item.code ?? "")) return translate(`runtimePackages.fail.${item.code}` as MessageKey);
  return undefined;
}
/** Skips that only say an archived agent cannot move now: one grey line each (「跳过 4 个已归档（模型已不可用）」). */
const FOLDS: Partial<Record<string, MessageKey>> = { modelUnavailable: "runtimePackages.fold.modelUnavailable", historyArchived: "runtimePackages.fold.historyArchived" };
function itemsOf(run: RuntimePackageRun | null, retry: RuntimeReceipt["retryNative"], online: RuntimeReceipt["retryOnline"]): OperationItem[] {
  return (run?.items ?? []).map((item: RuntimePackageRunItem) => {
    const offlineFailure = item.state === "moved" && item.wasOnline === true && item.backOnline === false;
    const state = offlineFailure ? "failed" : item.state === "moved" ? "done" : item.state === "pending" ? "queued" : item.state;
    const detail = detailOf(item);
    return { key: item.cutexSessionId, name: item.name, state, agentId: item.cutexSessionId,
      detail, detailTip: item.reason && item.reason !== detail ? item.reason : undefined,
      fold: state === "skipped" ? FOLDS[item.code ?? ""] : undefined,
      retry: state === "failed" ? () => (offlineFailure ? online : retry)(item.cutexSessionId) : undefined };
  });
}
function publish(receipt: RuntimeReceipt) {
  const items = [...itemsOf(receipt.native, receipt.retryNative, receipt.retryOnline), ...itemsOf(receipt.claude, receipt.retryClaude, receipt.retryOnline), ...receipt.failures];
  if (!items.length) items.unshift({key:"request",name:"",state:receipt.starting?"running":"done"});
  replaceOperationItems(receipt.id, items);
  if (!receipt.starting && !items.some(itemRunning)) receipts.delete(receipt.id);
}
export function beginRuntimeOperation(host: string, revert: boolean, retryNative: RuntimeReceipt["retryNative"], retryClaude: RuntimeReceipt["retryClaude"], retryOnline: RuntimeReceipt["retryOnline"]) {
  const id = beginOperation(host, revert ? "operations.kind.runtimeRevert" : "operations.kind.runtimeUpgrade", [{key:"request",name:""}]);
  const receipt: RuntimeReceipt = { host, id, starting:true, native:null, claude:null, failures:[], retryNative, retryClaude, retryOnline };
  receipts.set(id, receipt);
  publish(receipt);
  return {
    native(run: RuntimePackageRun) { receipt.native = run; publish(receipt); },
    claude(run: RuntimePackageRun) { receipt.claude = run; publish(receipt); },
    failure(detail: string) { receipt.failures.push({key:`request-${receipt.failures.length}`,name:"",state:"failed",detail}); publish(receipt); },
    finish() { receipt.starting = false; publish(receipt); },
  };
}
export function observeRuntimeOperations(host: string, view: RuntimePackagesView | null) {
  for (const receipt of receipts.values()) {
    if (receipt.host !== host || !receipt.native) continue;
    const native = [view?.activeRun, view?.lastRun].find(run => run?.runId === receipt.native!.runId);
    if (native) { receipt.native = native; publish(receipt); }
  }
}

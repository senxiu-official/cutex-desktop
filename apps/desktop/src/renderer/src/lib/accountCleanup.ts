import { ACCOUNT_CLEANUP_FEATURE, ACCOUNT_CLEANUP_TIMEOUT_MS, type CleanupError, type CleanupPreview, type CleanupReceipt, type CleanupReply, type CleanupRequest } from "../../../shared/accountCleanup";
import { isOwnerFeatures } from "../../../shared/users";
import { captureHostAction, onHostReset } from "./hostSwitch";

export const supportsAccountCleanup = (features: ReadonlySet<string>) =>
  isOwnerFeatures(features) && (features.has(ACCOUNT_CLEANUP_FEATURE) || features.has("profileAccountCleanup"));

export interface CleanupView {
  phase: "loading" | "preview" | "running" | "failed" | "completed" | "cancelled" | "interrupted" | "unknown" | "loadError";
  preview?: CleanupPreview;
  receipt?: CleanupReceipt;
  requestId?: string;
  error?: CleanupError;
  cancelling?: boolean;
  canRepreview?: boolean;
}

// A request whose reply was lost can only be followed by its original ID.
// Keep the target across closing and reopening the page, not the review token.
interface Pending { requestId: string; deadline: number }
const pending = new Map<string, Pending>();
type Call = (request: CleanupRequest) => Promise<CleanupReply>;
export function accountCleanupFlow(hostId: string, profileId: string, call: Call, publish: (view: CleanupView) => void) {
  const key = JSON.stringify([hostId, profileId]);
  let view: CleanupView = { phase: "loading" };
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let serial = 0;
  const update = (next: CleanupView) => {
    if (disposed) return;
    view = next;
    publish(next);
  };
  const send = async (request: CleanupRequest): Promise<CleanupReply> => {
    try { return await call(request); }
    catch (e) { return { kind: "error", error: { code: "request_outcome_unknown", message: String(e), outcomeUnknown: true } }; }
  };
  const preview = async () => {
    if (disposed || view.phase === "running" || pending.has(key)) return;
    const ticket = ++serial;
    update({ phase: "loading" });
    const result = await send({ action: "preview", profileId });
    if (ticket !== serial || disposed) return;
    if (result.kind === "preview" && result.plan.profileId === profileId) update({ phase: "preview", preview: result });
    else update({ phase: "loadError", error: result.kind === "error" ? result.error : { code: "invalid_response" } });
  };

  function follow(operation: Pending, execute?: Extract<CleanupRequest, { action: "execute" }>) {
    const ticket = ++serial;
    clearTimeout(timer);
    const { requestId, deadline } = operation;
    const connected = captureHostAction(hostId);
    let awaitingPost = !!execute;
    let misses = 0;
    pending.set(key, operation);
    update({ ...view, requestId, phase: "running", error: undefined, canRepreview: false });
    const current = () => !disposed && ticket === serial && connected() && view.phase === "running";
    const end = (phase: CleanupView["phase"], error?: CleanupError, receipt = view.receipt, canRepreview = false) => {
      clearTimeout(timer);
      if (phase !== "unknown" && pending.get(key) === operation) pending.delete(key);
      update({ ...view, receipt, phase, error, cancelling: false, canRepreview });
    };
    const accept = (result: CleanupReply, post: boolean, queriedAfterTimeout = false) => {
      if (!current()) return;
      if (result.kind === "receipt" && result.requestId === requestId && (!result.profileId || result.profileId === profileId)) {
        misses = 0;
        const { status } = result;
        if (status === "completed" || status === "failed" || status === "cancelled" || status === "interrupted") {
          end(status, result.error, result);
        } else if (status !== "running") end("unknown", { code: status }, result);
        else if (result.steps.length >= (view.receipt?.steps.length ?? 0)) update({ ...view, receipt: result });
      } else {
        const error = result.kind === "error" ? result.error : { code: "invalid_response", outcomeUnknown: true };
        if (post && !error.outcomeUnknown) end("failed", error);
        // A first poll can race admission. A lost POST reply does not authorize another deletion.
        else if (!post && queriedAfterTimeout && error.code === "request_not_found" && !error.outcomeUnknown) {
          // A fresh lookup sent after the POST deadline can offer a new review.
          end("unknown", error, view.receipt, true);
        } else if (!post && ++misses >= 3) {
          if (awaitingPost) return update({ ...view, error });
          end("unknown", error);
          if (error.code !== "request_not_found" || error.outcomeUnknown) return;
          timer = setTimeout(() => {
            if (!disposed && ticket === serial && connected() && pending.get(key) === operation) follow(operation);
          }, Math.max(0, deadline - Date.now()));
        }
      }
    };
    const poll = async () => {
      if (!current()) return;
      const queriedAfterTimeout = Date.now() >= deadline;
      accept(await send({ action: "receipt", requestId }), false, queriedAfterTimeout);
      if (current()) timer = setTimeout(poll, 750);
    };
    if (!execute) return void poll();
    // execute waits for the final receipt. Poll and cancel independently.
    timer = setTimeout(poll, 350);
    void send(execute).then((result) => {
      awaitingPost = false;
      accept(result, true);
    });
  }

  const off = onHostReset((id) => {
    if (disposed || id !== hostId || ["completed", "failed", "cancelled", "interrupted"].includes(view.phase)) return;
    ++serial;
    clearTimeout(timer);
    update({ phase: pending.has(key) ? "unknown" : "loadError", requestId: pending.get(key)?.requestId, error: { code: "host_connection_changed" } });
  });
  const read = () => {
    if (disposed || view.phase === "running") return;
    const operation = pending.get(key);
    if (operation) follow(operation);
    else void preview();
  };
  return {
    read,
    repreview() {
      if (disposed || view.phase !== "unknown" || !view.canRepreview || pending.get(key)?.requestId !== view.requestId) return;
      pending.delete(key);
      void preview();
    },
    execute() {
      const p = view.preview;
      if (disposed || view.phase !== "preview" || !p?.ready || !p.planToken || pending.has(key)) return;
      const requestId = crypto.randomUUID();
      follow({ requestId, deadline: Date.now() + ACCOUNT_CLEANUP_TIMEOUT_MS }, { action: "execute", profileId, requestId, planToken: p.planToken, confirmation: p.confirmation });
    },
    async cancel() {
      if (disposed || view.phase !== "running" || !view.requestId || view.cancelling) return;
      const ticket = serial;
      update({ ...view, cancelling: true, error: undefined });
      const reply = await send({ action: "cancel", requestId: view.requestId });
      if (ticket !== serial || view.phase !== "running" || disposed) return;
      if (reply.kind !== "cancelledRequest") update({ ...view, cancelling: false, error: reply.kind === "error" ? reply.error : { code: "invalid_response" } });
    },
    dispose() { disposed = true; off(); clearTimeout(timer); },
  };
}

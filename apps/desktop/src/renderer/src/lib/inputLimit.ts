import { FILE_ATTACHMENTS_PER_MESSAGE } from "@cutex-desktop/cutex-client";
import { MAX_EXTRA_INPUTS } from "../../../shared/input";
import { translate } from "../i18n";
import type { InputLimit } from "./transientError";

export function limitText(code: InputLimit): string {
  return code === "input_items_too_many"
    ? translate("composer.extraLimit", { n: MAX_EXTRA_INPUTS })
    : translate("fileUpload.tooMany", { n: FILE_ATTACHMENTS_PER_MESSAGE });
}

/** A merged turn shares one outbox id and one set of receipts. Reject it whole. */
export function mergedInputLimit(steers: readonly { extra?: readonly unknown[] }[], tail: readonly unknown[] = [], phase: "waiting" | "paused" = "waiting"): string | null {
  const extra = [...steers.flatMap(p => p.extra ?? []), ...tail];
  const files = extra.filter(item => (item as { type?: unknown } | null)?.type === "cutexFileUpload");
  if (extra.length <= MAX_EXTRA_INPUTS && files.length <= FILE_ATTACHMENTS_PER_MESSAGE) return null;
  const limit = extra.length > MAX_EXTRA_INPUTS
    ? translate("steer.merge.items", { n: MAX_EXTRA_INPUTS })
    : translate("steer.merge.files", { n: FILE_ATTACHMENTS_PER_MESSAGE });
  // Waiting rows have no restore/dismiss controls. A paused row can be moved back
  // only when composerAttachments can represent all its parts, including after restart.
  if (phase === "waiting") return translate("steer.merge.wait", { limit });
  const restorable = extra.every(item => ["image", "localImage", "skill"].includes((item as { type?: string } | null)?.type ?? ""));
  return translate(restorable ? "steer.merge.restore" : "steer.merge.dismiss", { limit });
}

import { MAX_FILE_SELECTION, MAX_IMAGE_SELECTION } from "../../../shared/fileUploads";
import { translate } from "../i18n";
import { safeActionCode } from "./actionFailure";
import { readIssue } from "./transientError";
import { uiFailureCode } from "./uiFailure";
import { withCode } from "./unknownCode";

/** Picker errors may contain local paths. Accept structured codes and bare picker codes only. */
export function attachmentFailure(kind: "file" | "image", error: unknown): string {
  const bare = error instanceof Error || typeof error === "string" ? readIssue(error).detail : "";
  const code = uiFailureCode(error) ?? safeActionCode(/^(?:file|image)_[a-z0-9_]+$/.test(bare) ? bare : null);
  if (kind === "file" && code === "file_selection_too_many") return translate("fileUpload.selectionLimit", { n: MAX_FILE_SELECTION });
  if (kind === "image" && code === "image_selection_too_many") return translate("composer.image.selectionLimit", { n: MAX_IMAGE_SELECTION });
  const words = translate(kind === "file" ? "fileUpload.failed" : "image.actionFailed");
  return code ? withCode(translate, words, code) : words;
}

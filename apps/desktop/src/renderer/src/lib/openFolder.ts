import { translate } from "../i18n";
import { showShelfToast } from "./shelves";

/** Folder buttons share one visible failure, including when main cannot prepare the directory. */
export function showFolderResult(operation: Promise<unknown> | undefined): void {
  void operation?.catch(() => showShelfToast(translate("folder.openFailed")));
}

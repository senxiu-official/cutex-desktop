import { open } from "node:fs/promises";
import { toNamespacedPath } from "node:path";
import type { FileInputTarget, OperationOptions } from "@cutex-desktop/browser-cdp";
import type { BrowserTaskFileOperation, BrowserTaskFileResult } from "@cutex-desktop/browser-protocol";
import type { InAppProvider } from "./provider";
import { BrowserRelayError } from "./relayTypes";
import { preflightTaskFiles, stageTaskFiles } from "./taskFileTransfer";
import type { BrowserTaskFiles, TaskFileBinding } from "./taskFiles";

type Selection = Extract<BrowserTaskFileOperation, { mode: "set" }>;
type TargetCheck = (target: FileInputTarget) => boolean;

/** Catches a staged file that was removed or shortened before it reaches the page. It cannot
 * catch a path that is too long for Chromium: Node adds the long-path prefix itself, so this
 * read succeeds either way. toNamespacedPath below is what makes long paths work. */
async function readable(path: string, bytes: number): Promise<boolean> {
  try {
    const handle = await open(path, "r");
    try {
      const info = await handle.stat();
      return info.isFile() && info.size === bytes && (!bytes || (await handle.read(Buffer.alloc(1), 0, 1, 0)).bytesRead === 1);
    } finally { await handle.close(); }
  } catch { return false; }
}

export async function selectTaskFiles(
  operation: Selection, scope: BrowserTaskFiles, binding: TaskFileBinding, provider: Pick<InAppProvider, "fileInput">,
  control: OperationOptions & { signal: AbortSignal; deadline: number },
  approve: (signal: AbortSignal) => Promise<void | TargetCheck>,
): Promise<BrowserTaskFileResult> {
  const deadline = AbortSignal.timeout(Math.max(0, Math.floor(control.deadline - Date.now())));
  const finished = new AbortController();
  const signal = AbortSignal.any([control.signal, scope.revocationSignal, deadline, finished.signal]);
  try {
    const { guestId, check } = binding;
    const { files, ref } = operation;
    const before = await provider.fileInput(guestId, ref, undefined, {
      signal, deadline: control.deadline, fileReservation: control.fileReservation, checkTarget: check,
    });
    if (files.length > 1 && !before.multiple) throw new BrowserRelayError("invalid_request", undefined, undefined,
      { stage: "check_target", reason: "single_file_only", rule: "one_file" });
    const result = { kind: "tab.files" as const, mode: "set" as const, count: files.length, multiple: before.multiple };
    check();
    await preflightTaskFiles({ ...binding, signal }, files);
    check();
    if (operation.checkOnly) return { ...result, selected: false };
    const bytes = files.reduce((total, file) => total + file.bytes, 0);
    return await scope.select(signal, bytes, async (folder, _scoped, markDispatched) => {
      check();
      const allowed = await approve(signal);
      check();
      // Node adds the Windows long-path prefix itself, Chromium does not: past MAX_PATH the
      // page would get an empty file. The page still sees only the file name.
      const paths = (await stageTaskFiles({ ...binding, signal }, folder, files)).map(path => toNamespacedPath(path));
      check();
      if (paths.length !== files.length || !paths.length) throw new BrowserRelayError("invalid_result");
      const ready = await Promise.all(paths.map((path, index) => readable(path, files[index]!.bytes)));
      check();
      if (ready.includes(false)) throw new BrowserRelayError("browser_unavailable", undefined, undefined,
        { stage: "stage_files", reason: "storage_unavailable" });
      await provider.fileInput(guestId, ref, {
        paths,
        verify(current) {
          check();
          if (signal.aborted || current.backendNodeId !== before.backendNodeId || current.multiple !== before.multiple
            || current.name !== before.name || current.formOwner !== before.formOwner || allowed && !allowed(current)) return false;
          markDispatched();
          return true;
        },
      }, { ...control, signal, checkTarget: check });
      return { ...result, selected: true };
    });
  } finally {
    // Release the debugger idle hold even if preflight or owner consent fails.
    finished.abort();
  }
}

import { useLayoutEffect, useRef } from "react";
import type { DaemonApi, PickedImage } from "../../../shared/ipc";
import { api as focusApi, apiFor } from "../bridge";
import { translate } from "../i18n";
import { onHostReset, onHostSwitch } from "./hostSwitch";
import { imageHostChanged, pickImagesForDraft } from "./images";
import { attachmentFailure } from "./attachmentFailure";

/** New-agent and quick-chat drafts belong to their page and target host. */
export function useImageDraftSignal(hostId: string) {
  const current = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    current.current = controller;
    return () => controller.abort();
  }, [hostId]);
  return () => current.current!.signal;
}

/** A focus proxy can be rebound between chunks. Cancel the whole batch once,
 * and send cleanup to the originating host after preload delivers the switch. */
export async function pickHostImagesForDraft(hostId: string, api: DaemonApi, draft: AbortSignal, maxBytes?: number): Promise<PickedImage[]> {
  if (draft.aborted) return [];
  const batch = new AbortController();
  const cancel = () => batch.abort();
  draft.addEventListener("abort", cancel, { once: true });
  const offFocus = api === focusApi ? onHostSwitch(cancel) : undefined;
  const offReset = onHostReset(id => { if (id === hostId) cancel(); });
  try {
    const result = await pickImagesForDraft({
      pickImages: limit => api.pickImages(limit),
      readPickedImage: ticket => api.readPickedImage(ticket),
      releasePickedImages: async tickets => {
        await Promise.resolve();
        await apiFor(hostId).releasePickedImages(tickets);
      },
    }, maxBytes, batch.signal);
    if (!batch.signal.aborted) return result;
  } catch (error) {
    if (!batch.signal.aborted && !imageHostChanged(error)) {
      throw new Error(attachmentFailure("image", error));
    }
  } finally {
    offFocus?.();
    offReset();
    draft.removeEventListener("abort", cancel);
  }
  if (draft.aborted) return [];
  throw new Error(translate("hostAction.cancelled"));
}

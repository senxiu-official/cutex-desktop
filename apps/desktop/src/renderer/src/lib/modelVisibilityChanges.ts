// A visibility change can be undone after navigating from the preview to the full list or
// opening a menu. Send the host reply to the currently mounted views of just that account.
import type { DaemonApi, ProfileModelsView } from "../../../shared/ipc";
import { setModelVisibility } from "./modelVisibility";
import { offerUndo } from "./undoToast";

type Listener = (hostId: string, view: ProfileModelsView) => void;
const listeners = new Set<Listener>();

export function onVisibilityChange(listener: Listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export async function changeModelVisibility(api: Pick<DaemonApi, "patchModel" | "profileModels">, hostId: string,
  profile: string, row: { id: string; revision?: string | null }, hide: boolean, message: string) {
  const publish = (view: ProfileModelsView) => {
    for (const listener of listeners) listener(hostId, view);
  };
  const next = await setModelVisibility(api, profile, row, hide);
  publish(next);
  const saved = next.models.find(m => m.id === row.id);
  if (hide && saved) offerUndo(message, async () => {
    const restored = await setModelVisibility(api, next.profile.id, saved, false);
    publish(restored);
  });
  return next;
}

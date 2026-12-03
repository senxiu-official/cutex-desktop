// The composer menu's view of a Profile's model visibility (lib/modelVisibility): read on open, overlaid on the
// runtime's model list by id, and the hide write.
import { useCallback, useState } from "react";
import type { ProfileModelsView } from "../../../shared/ipc";
import { canHideModels, rowHidden, setModelVisibility } from "./modelVisibility";
import { daemonApiOf, useFocusHostId } from "./targetHost";
import { useHostData } from "./useHostScope";

export interface ProfileVisibility {
  /** Model id → hidden, from the Profile's current catalogue; null until read (or no capability). */
  overlay: ReadonlyMap<string, boolean> | null;
  /** Model id → `modelSpecialty` from the catalogue (fills in what a running Native does not report). */
  specialty: ReadonlyMap<string, string>;
  /** Reads the Profile's catalogue again (the menu calls it on open). */
  refresh(): void;
  /** Hides one model in the menu; null when the host cannot store it. */
  hide: ((modelId: string) => Promise<void>) | null;
}

const NO_SPECIALTY: ReadonlyMap<string, string> = new Map();

/** The composer host's Profile visibility for the model menu. */
export function useProfileVisibility(hostId: string, profile: string | null): ProfileVisibility {
  const features = useHostData(hostId)?.features;
  const focus = useFocusHostId();
  const can = !!features && canHideModels(features) && !!profile;
  const [view, setView] = useState<ProfileModelsView | null>(null);
  const apply = (v: ProfileModelsView) => setView(v.modelVisibilitySupported === false ? null : v);
  const refresh = useCallback(() => {
    if (!can) return;
    void daemonApiOf(hostId, focus).profileModels(profile!).then(apply, () => {});
  }, [can, hostId, focus, profile]);
  const shown = view && view.profile.name === profile ? view : null;
  const overlay = shown ? new Map(shown.models.map((m) => [m.id, rowHidden(m)])) : null;
  const specialty = shown ? new Map(shown.models.flatMap((m) => (m.modelSpecialty ? [[m.id, m.modelSpecialty] as const] : []))) : NO_SPECIALTY;
  const hide = can && shown?.modelVisibilitySupported === true ? async (modelId: string) => {
    const row = shown.models.find((m) => m.id === modelId) ?? { id: modelId, revision: null };
    apply(await setModelVisibility(daemonApiOf(hostId, focus), profile!, row, true));
  } : null;
  return { overlay, specialty, refresh, hide };
}

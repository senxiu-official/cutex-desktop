// The composer menu's view of a Profile's model visibility (lib/modelVisibility): read on open, overlaid on the
// runtime's model list by id, and the hide write.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ProfileModelsView } from "../../../shared/ipc";
import { catalogOrder, type ModelOrder } from "./modelOrder";
import { changeModelVisibility, onVisibilityChange } from "./modelVisibilityChanges";
import { canHideModels, rowHidden } from "./modelVisibility";
import { daemonApiOf, useFocusHostId } from "./targetHost";
import { useHostData } from "./useHostScope";

export interface ProfileVisibility {
  order?: ModelOrder;
  account?: ProfileModelsView["profile"];
  /** Model id → hidden, from the Profile's current catalogue; null until read (or no capability). */
  overlay: ReadonlyMap<string, boolean> | null;
  /** Model id → `modelSpecialty` from the catalogue (fills in what a running Native does not report). */
  specialty: ReadonlyMap<string, string>;
  /** Reads the Profile's catalogue again (the menu calls it on open). */
  refresh(): void;
  /** Hides one model in the menu; null when the host cannot store it. */
  hide: ((modelId: string, message: string) => Promise<void>) | null;
}

const NO_SPECIALTY: ReadonlyMap<string, string> = new Map();

/** The composer host's Profile visibility for the model menu. */
export function useProfileVisibility(hostId: string, profile: string | null): ProfileVisibility {
  const host = useHostData(hostId);
  const features = host?.features;
  const focus = useFocusHostId();
  const can = !!features && canHideModels(features) && !!profile;
  const [state, setState] = useState<{ hostId: string; view: ProfileModelsView } | null>(null);
  const generation = useRef(0);
  useEffect(() => onVisibilityChange((host, view) => {
    if (host !== hostId || (profile !== view.profile.name && profile !== view.profile.id)) return;
    generation.current++;
    setState({ hostId, view });
  }), [hostId, profile]);
  const refresh = useCallback(() => {
    if (!can || !profile) return;
    const read = ++generation.current;
    void daemonApiOf(hostId, focus).profileModels(profile).then(view => {
      if (generation.current === read) setState({ hostId, view });
    }, () => {});
  }, [can, hostId, focus, profile]);
  const view = state?.hostId === hostId ? state.view : null;
  const shown = view && (view.profile.name === profile || view.profile.id === profile) ? view : null;
  const active = host?.sidebar?.active;
  const order = useMemo(() => shown ? catalogOrder(shown, active ?? []) : undefined, [shown, active]);
  const overlay = can && shown && shown.modelVisibilitySupported !== false ? new Map(shown.models.map((m) => [m.id, rowHidden(m)])) : null;
  const specialty = shown ? new Map(shown.models.flatMap((m) => (m.modelSpecialty ? [[m.id, m.modelSpecialty] as const] : []))) : NO_SPECIALTY;
  const hide = can && shown?.modelVisibilitySupported === true ? async (modelId: string, message: string) => {
    const row = shown.models.find((m) => m.id === modelId) ?? { id: modelId, revision: null };
    await changeModelVisibility(daemonApiOf(hostId, focus), hostId, profile!, row, true, message);
  } : null;
  return { order, account: shown?.profile, overlay, specialty, refresh, hide };
}

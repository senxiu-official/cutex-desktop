// Open the 维护升级 card: Settings → 后端更新 on that host, scrolled to the card.
import { requestSettingsReveal } from "../../lib/settingsSearchView";
import { setSettingsHost } from "../../lib/settingsHost";
import { useApp } from "../../store";

/** Anchor of the card on the 后端更新 page (settingsAnchorId). */
export const MAINTENANCE_ANCHOR = "host-maintenance.card";
/**
 * The agents' maintenance permissions card. On a host with 升级主机 (host-upgrade-v1) it is the only card of this
 * section while no agent maintenance runs, with its own anchor and nav entry (no 维护升级 entry there).
 */
export const GRANTS_ANCHOR = "host-maintenance.grants";

export function openMaintenance(hostId: string): void {
  setSettingsHost(hostId);
  useApp.getState().openSettings("backend");
  requestSettingsReveal(MAINTENANCE_ANCHOR);
}

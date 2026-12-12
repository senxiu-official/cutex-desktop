// 置顶: the owner's pinned services (prefs `servicePins`, lib/servicePinList). Owner-only desktop state.
import { getUiPrefs, setUiPref } from "../../lib/prefs";
import { movePin, withoutPin, withPin } from "../../lib/servicePinList";

export const pinService = (key: string, name: string, index?: number) => setUiPref("servicePins", withPin(getUiPrefs().servicePins, key, name, index));
export const unpinService = (key: string) => setUiPref("servicePins", withoutPin(getUiPrefs().servicePins, key));
export const moveServicePin = (key: string, target: string, after = false) => setUiPref("servicePins", movePin(getUiPrefs().servicePins, key, target, after));

// Browser preview data of the alert window's quick panel (/owner-alert.html, no Electron): three sample displays
// (a portrait side screen among them) and the 紧急 level's methods. `?displays=gone` previews a picked display
// that is not connected; `?quick=event` an alert without a methods table.
import type { AlertDisplayPref, DisplayInfo } from "../../../shared/alertDisplay";
import type { OwnerAlertQuick, QuickMethod } from "../../../shared/ownerAlert";

const DISPLAYS: DisplayInfo[] = [
  { id: 2528732444, key: "DELL U2720Q|3840x2160", label: "DELL U2720Q", width: 3840, height: 2160, portrait: false, primary: true },
  { id: 2779098405, key: "LG HDR 4K|3840x2160", label: "LG HDR 4K", width: 2160, height: 3840, portrait: true, primary: false },
  { id: 1, key: "|2560x1600", label: "", width: 2560, height: 1600, portrait: false, primary: false },
];

export function previewQuick(params: URLSearchParams): {
  state(): OwnerAlertQuick;
  setDisplay(display: AlertDisplayPref): OwnerAlertQuick;
  setMethod(method: QuickMethod, on: boolean): OwnerAlertQuick;
} {
  const gone = params.get("displays") === "gone";
  let display: AlertDisplayPref = gone ? { mode: "display", id: 99, key: "BenQ PD2700U|3840x2160", label: "BenQ PD2700U" } : { mode: "display", id: DISPLAYS[1]!.id, key: DISPLAYS[1]!.key, label: DISPLAYS[1]!.label };
  const methods: NonNullable<OwnerAlertQuick["methods"]> = {
    desktop: { on: true, fixed: false },
    bigAlert: { on: true, fixed: true },
    phone: { on: false, fixed: false },
    sound: { on: true, fixed: false },
  };
  const event = params.get("quick") === "event";
  const state = (): OwnerAlertQuick => ({ displays: DISPLAYS, display, level: event ? null : "urgent", methods: event ? null : { ...methods }, phonePaired: true });
  return {
    state,
    setDisplay: (next) => {
      display = next;
      return state();
    },
    setMethod: (method, on) => {
      const cell = methods[method];
      if (cell && !cell.fixed) methods[method] = { ...cell, on };
      return state();
    },
  };
}

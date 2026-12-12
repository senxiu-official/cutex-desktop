// Preload of the big alert window (main/ownerAlert.ts): only ack / reply / open of the alerts main
// shows, receiving that state, and its quick panel (where the window shows; the shown alert's level methods;
// 全部设置). Nothing of the main window's bridge is exposed here; main checks every request.
import { contextBridge, ipcRenderer } from "electron";
import { OWNER_ALERT_CHANNEL, OWNER_ALERT_STATE, type OwnerAlertBridge, type OwnerAlertRequest, type OwnerAlertState } from "../shared/ownerAlert";

const invoke = <T>(request: OwnerAlertRequest) => ipcRenderer.invoke(OWNER_ALERT_CHANNEL, request) as Promise<T>;

const bridge: OwnerAlertBridge = {
  state: () => invoke({ op: "state" }),
  onState(listener) {
    ipcRenderer.on(OWNER_ALERT_STATE, (_event, state: OwnerAlertState) => listener(state));
  },
  ack: (notificationId) => invoke({ op: "ack", notificationId }),
  reply: (notificationId, text) => invoke({ op: "reply", notificationId, text }),
  open: (notificationId) => invoke({ op: "open", notificationId }),
  quick: (notificationId) => invoke({ op: "quick", notificationId }),
  setDisplay: (display) => invoke({ op: "setDisplay", display }),
  setMethod: (notificationId, method, on) => invoke({ op: "setMethod", notificationId, method, on }),
  openSettings: (notificationId) => invoke({ op: "openSettings", ...(typeof notificationId === "string" ? { notificationId } : {}) }),
};

contextBridge.exposeInMainWorld("ownerAlert", bridge);

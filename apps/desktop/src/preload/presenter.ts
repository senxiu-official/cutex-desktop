// Preload of the 演讲者视图 presenter window (main/presenter/session.ts): the deck, the state and a fixed set of commands
// (page turns, timers, notes reload, reattach, audience display, full screen, end). No page script, no daemon, no tokens.
import { contextBridge, ipcRenderer } from "electron";
import { PRESENTER_CHANNEL, PRESENTER_DECK, PRESENTER_STATE, type PresenterBridge, type PresenterDeck, type PresenterRequest, type PresenterState } from "../shared/presenter";

const invoke = <T>(request: PresenterRequest | "locale") => ipcRenderer.invoke(PRESENTER_CHANNEL, request) as Promise<T>;

const bridge: PresenterBridge = {
  deck: () => invoke({ op: "deck" }),
  state: () => invoke({ op: "state" }),
  onDeck(listener) { ipcRenderer.on(PRESENTER_DECK, (_event, deck: PresenterDeck) => listener(deck)); },
  onState(listener) { ipcRenderer.on(PRESENTER_STATE, (_event, state: PresenterState) => listener(state)); },
  command: (request) => invoke(request),
  locale: () => invoke("locale"),
};

contextBridge.exposeInMainWorld("presenter", bridge);

// The timeline being drawn is a personal assistant's chat (lib/paChat, owner 2026-12-05): its agent text is a bubble and
// its work groups one faint line. components/Timeline provides it; Entry and WorkGroup read it.
import { createContext, useContext } from "react";

export const PaChatContext = createContext(false);

export const usePaChat = (): boolean => useContext(PaChatContext);

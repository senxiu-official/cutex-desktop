// The open message popouts (lib/messagePopout). Its own file so the mock desk bridge (dev/mockDesks) can see them
// without importing the bridge it is part of.
import { create } from "zustand";
import type { DeskHandle } from "./deskWindows";

/** The message a popout shows: a timeline entry of an agent's conversation, by its item id. */
export interface PopoutTarget {
  hostId: string;
  sessionId: string;
  itemId: string;
  /** The owner's message or the agent's reply (what the window's title says). */
  role: "user" | "agent";
}

export interface PopoutRecord {
  deskId: string;
  handle: DeskHandle;
  target: PopoutTarget;
  /** Increases when a reused popout gets another message (its content scrolls back to the top). */
  shown: number;
  stop(): void;
}

export const usePopouts = create<{ popouts: PopoutRecord[] }>(() => ({ popouts: [] }));

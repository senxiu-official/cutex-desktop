import { create } from "zustand";

// A sidebar refresh may already contain the new session while its start is still pending.
export const useFirstChatActive = create<{ host: string | null }>(() => ({ host: null }));

// A Revert page may be bound to a different agent than the current conversation. Only its own
// composer can submit a restored draft, with the usual mention, upload and delivery checks.
import { useLayoutEffect, useRef } from "react";
import { create } from "zustand";
import { composerDraftKey, composerDrafts, type ComposerDraft } from "./composerDrafts";

type Sender = { key: string; reason: string; send: () => void };
const senders = create<Sender[]>(() => []);

export function useRegisterRevertSender(host: string, session: string, draft: ComposerDraft, reason: string, send: () => void) {
  const key = composerDraftKey(host, session);
  const latest = useRef({ draft, send });
  useLayoutEffect(() => { latest.current = { draft, send }; });
  useLayoutEffect(() => {
    if (!draft.reverted) return;
    const sender: Sender = { key, reason, send() {
      if (reason || !senders.getState().includes(sender)) return;
      const shown = latest.current.draft;
      const current = composerDrafts.read(key);
      if (current.reverted && current.text === shown.text && current.images === shown.images && current.pickedSkills === shown.pickedSkills) {
        latest.current.send();
      }
    } };
    senders.setState(list => [...list, sender], true);
    return () => senders.setState(list => list.filter(item => item !== sender), true);
  }, [key, draft.reverted, reason]);
}

export function useRevertSender(host: string, session: string) {
  const key = composerDraftKey(host, session);
  return senders(list => list.find(sender => sender.key === key));
}

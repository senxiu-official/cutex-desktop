// The 「接下来」 row's text for a cutex system input in the interface language (lib/systemInputLine), with names from
// this host's sidebar and the chat's time labels.
import { useCallback } from "react";
import { useI18n } from "../i18n";
import { useApp } from "../store";
import { chatLabelAt, useChatTimeOptions } from "./chatTimes";
import { systemInputDetails, systemInputLine, type SystemInput, type SystemInputContext } from "./systemInputLine";
import { viewRow } from "./viewHost";

function useInputContext(hostId: string): () => SystemInputContext {
  const { t } = useI18n();
  const options = useChatTimeOptions();
  return useCallback(() => {
    const s = useApp.getState();
    return { t, nameOf: (id) => viewRow(s, hostId, id)?.displayName ?? id, labelAt: (at) => chatLabelAt(at, options), now: Date.now() };
  }, [t, options, hostId]);
}

/** Null when nothing is known about it (no fields and no trusted source) or the text is empty: shown as written. */
export function useSystemInputLine(hostId: string): (input: SystemInput) => string | null {
  const context = useInputContext(hostId);
  return useCallback((input) => {
    if (!input.notice && (!input.trust || !input.text)) return null;
    return systemInputLine(input, context());
  }, [context]);
}

/** The full-text view of a row it read (lib/systemInputLine systemInputDetails), or null. */
export function useSystemInputDetails(hostId: string): (input: SystemInput) => string | null {
  const context = useInputContext(hostId);
  return useCallback((input) => (input.text ? systemInputDetails(input, context()) : null), [context]);
}

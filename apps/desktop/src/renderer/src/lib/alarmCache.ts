import { create } from "zustand";
import type { AlarmView } from "../../../shared/alarms";

interface AlarmCacheEntry {
  alarms: AlarmView[];
  /** Last load error. The alarms module may keep displaying the previous list. */
  error: string | null;
  loaded: boolean;
}

/** The alarms module owns loading and invalidation. Queue rows only read its memory cache. */
export const useAlarmCache = create<{ byKey: Record<string, AlarmCacheEntry> }>(() => ({ byKey: {} }));

export const alarmCacheKey = (hostId: string, sessionId: string) => `${hostId}|${sessionId}`;

/** Proof of an ordinary self-set alarm, using the message id, not the creator's alarm name or text. */
export function useKnownSelfAlarm(hostId: string, sessionId: string | null | undefined, inputId: string): boolean {
  return useAlarmCache(({ byKey }) => {
    if (!sessionId) return false;
    const entry = byKey[alarmCacheKey(hostId, sessionId)];
    return !!entry?.loaded && entry.error === null && entry.alarms.some(alarm =>
      alarm.id === inputId && alarm.targetCutexSessionId === sessionId &&
      alarm.ownerKind === "agent" && alarm.ownerCutexSessionId === sessionId);
  });
}

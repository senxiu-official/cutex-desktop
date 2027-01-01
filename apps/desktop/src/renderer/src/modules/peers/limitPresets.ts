import { PEER_LIMITS, PEER_POLICY_DEFAULT, peerTellWakeOf } from "../../../../shared/peers";

export type PeerLimitsPair = { asksPerHour: number; tellWakesPerHour: number };
export const LIMIT_PRESETS = {
  default: { asksPerHour: PEER_POLICY_DEFAULT.inbound.asksPerHour, tellWakesPerHour: peerTellWakeOf(PEER_POLICY_DEFAULT).tellWakesPerHour },
  relaxed: { asksPerHour: 600, tellWakesPerHour: 600 },
  unlimited: { asksPerHour: PEER_LIMITS.asksPerHour[1], tellWakesPerHour: PEER_LIMITS.tellWakesPerHour[1] },
} as const;

export function limitPreset(messages: number, wakes: number, wake: boolean) {
  for (const key of ["default", "relaxed", "unlimited"] as const) {
    const preset = LIMIT_PRESETS[key];
    if (messages === preset.asksPerHour && (!wake || wakes === preset.tellWakesPerHour)) return key;
  }
  return "custom" as const;
}

export function customLimitsKey(hostId: string, peerId: string, wake: boolean): string {
  return "cutex.peerCustomLimits.v1:" + JSON.stringify([hostId, peerId, wake]);
}

/** A receiver can gain or lose wake support during a pairing. Discard both variants on removal. */
export function forgetCustomLimits(hostId: string, peerId: string): void {
  for (const wake of [false, true]) {
    try { localStorage.removeItem(customLimitsKey(hostId, peerId, wake)); }
    catch { /* Storage may be unavailable. The host has already removed the pairing. */ }
  }
}

/** Device-local recall only. Never apply a remembered value without choosing Custom. */
export function readCustomLimits(key: string): PeerLimitsPair | null {
  try {
    const { asksPerHour, tellWakesPerHour } = JSON.parse(localStorage.getItem(key) ?? "null") ?? {};
    const valid = (v: number, [min, max]: readonly [number, number]) => Number.isSafeInteger(v) && v >= min && v <= max;
    return valid(asksPerHour, PEER_LIMITS.asksPerHour) && valid(tellWakesPerHour, PEER_LIMITS.tellWakesPerHour)
      ? { asksPerHour, tellWakesPerHour } : null;
  } catch { return null; }
}

// 公网扫码配对 (cutex contract rev 9.4): what the switch status means for the UI. Pure; lib/relayPairing.ts reads it.
import type { RelayPairingStatusView } from "../../../shared/ipc";
import { withCode } from "./unknownCode";
import type { MessageKey } from "../i18n";

export type RelayPairingKind = "listening" | "off" | "notConfigured" | "failed";

export function relayPairingKind(status: RelayPairingStatusView): RelayPairingKind {
  if (!status.configured) return "notConfigured";
  if (!status.enabled) return "off";
  return status.listening ? "listening" : "failed";
}

const REASONS = ["not_started", "bind_unavailable", "invalid_tls_config", "listener_start_failed", "accept_failed", "state_unavailable"] as const;

/** Why an enabled entry does not listen, as a message key (an unknown reason: the generic text). */
export function relayPairingReasonKey(reason: string | null): MessageKey {
  return (REASONS as readonly string[]).includes(reason ?? "") ? (`users.relayPairing.reason.${reason}` as MessageKey) : "users.relayPairing.reason.other";
}

/** The reason in words; one without words of its own keeps its code: 「原因未知（code）」. */
export function relayPairingReasonWords(t: (key: MessageKey, vars?: Record<string, string | number>) => string, reason: string | null): string {
  const key = relayPairingReasonKey(reason);
  return key === "users.relayPairing.reason.other" && reason ? withCode(t, t(key), reason) : t(key);
}

/** 添加设备 says public pairing is off and offers the switch: a relay entry exists but takes no requests now. */
export function offerInAddDevice(status: RelayPairingStatusView | null): boolean {
  return !!status && status.configured && !status.listening;
}

/**
 * Whether a phone can apply over the relay now. The QR names the configured entry whatever the switch says
 * (contract 9.4); with the switch known, only a listening entry counts. Unknown (older cutex, not read yet):
 * what the invite said.
 */
export function relayRouteNow(inviteRelay: boolean, status: RelayPairingStatusView | null): boolean {
  return inviteRelay && (status ? status.listening : true);
}

/**
 * The relay's pairing entry as three separate facts (public-release defaults audit, 2026-12-21): configured on the
 * host, allowed (the 公网扫码配对 switch on), reachable now (listening). null = not known: the switch status is still
 * being read, or this connection may not read it. A host without the switch (before contract 9.4) had no switch: a
 * configured entry was always on, as the invite says.
 */
export interface RelayRouteFacts {
  configured: boolean;
  allowed: boolean | null;
  reachable: boolean | null;
}

export function relayRouteFacts(inviteRelay: boolean, status: RelayPairingStatusView | null, hasSwitch: boolean): RelayRouteFacts {
  if (!hasSwitch) return { configured: inviteRelay, allowed: inviteRelay, reachable: inviteRelay };
  if (!status) return { configured: inviteRelay, allowed: null, reachable: null };
  return { configured: status.configured, allowed: status.configured && status.enabled, reachable: status.configured && status.listening };
}

/**
 * What a live QR's route line says. relay: the phone can apply over the relay now; direct: over the addresses in the
 * QR (USB / USB+SSH, the local network, Tailscale when added); relayUnknown: only the relay entry, its state not known;
 * relayOff / relayDown: only the relay entry, switched off / on but not listening: no route works now; none: neither.
 * The QR's addresses are the host's choice (Tailscale ones only when the owner adds them): nothing is added here.
 */
export type InviteRoute = "relay" | "direct" | "relayUnknown" | "relayOff" | "relayDown" | "none";

export function inviteRoute(inviteRelay: boolean, directCount: number, facts: RelayRouteFacts): InviteRoute {
  if (inviteRelay && facts.reachable === true) return "relay";
  if (directCount > 0) return "direct";
  if (!inviteRelay) return "none";
  if (facts.reachable === null) return "relayUnknown";
  return facts.allowed === false ? "relayOff" : "relayDown";
}

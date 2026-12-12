// A delegation status in words (lib/delegations DelegationStatus): `delegation.status.<key>`, with the code of a value
// this app does not know on the line (owner 2026-12-06). Its own file: tests that mock lib/delegationsView keep it.
import type { MessageKey } from "../i18n";
import type { DelegationStatus } from "./delegations";
import { withCode } from "./unknownCode";

/** A status's words, with the code of a value this app does not know on the line (DelegationStatus.code). */
export function statusWords(t: (key: MessageKey, vars?: Record<string, string | number>) => string, status: DelegationStatus, name: string): string {
  const words = t(`delegation.status.${status.key}` as MessageKey, { name, n: status.n ?? "", host: status.host ?? "" });
  return status.code ? withCode(t, words, status.code) : words;
}

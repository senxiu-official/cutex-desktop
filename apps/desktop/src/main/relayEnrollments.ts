// 中继开通 in main (owner 2026-12-02, report af-6ee8e963): approving a phone's relay certificate and revoking one.
// Approve: main reads the host's pending list itself, shows the device, the 6-digit check code and both full
// fingerprints in a native dialog, then reads the list again and posts only when enrollmentId, csrSha256 and
// keySha256 are still exactly the ones shown (the renderer's values only pick the row). Revoke: a native confirm,
// then DELETE; a failure stays a failure. Certificates and CSRs never leave the host / cutex-client.
import { relayCheckCode, type CutexClient, type RelayEnrollment } from "@cutex-desktop/cutex-client";
import type { RelayApproveResult, RelayApproveTexts, RelayEnrollmentPick, RelayRevokeResult, RelayRevokeTexts } from "../shared/ipc";
import type { UsersResult } from "../shared/users";
import type { PairingConfirm, PairingConfirmOptions } from "./pairingInvites";

type Call = <T>(run: () => Promise<T>) => Promise<UsersResult<T>>;

const clip = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

/** A hash in groups of four (`ab12 cd34 …`), as the phone shows it. */
export function groupedHash(hex: string): string {
  return (hex.match(/.{1,4}/g) ?? []).join(" ");
}

/** `123456` → `123 456`. */
const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

const same = (a: RelayEnrollment, b: RelayEnrollmentPick) => a.enrollmentId === b.enrollmentId && a.csrSha256 === b.csrSha256 && a.keySha256 === b.keySha256;

export function relayApproveOptions(e: RelayEnrollment, host: string, texts: Partial<RelayApproveTexts> | null | undefined): PairingConfirmOptions {
  const device = e.deviceName || e.deviceLabel || e.deviceId;
  const code = spaced(relayCheckCode(e.csrSha256));
  const csr = groupedHash(e.csrSha256);
  const key = groupedHash(e.keySha256);
  const fill = (template: unknown, max: number) =>
    clip(template, max).replaceAll("{host}", host).replaceAll("{device}", device).replaceAll("{code}", code).replaceAll("{csr}", csr).replaceAll("{key}", key);
  const message = fill(texts?.message, 300) || `${device} → ${host}`;
  let detail = fill(texts?.detail, 1200);
  // The code and both fingerprints are the point of the dialog: never let a template drop them.
  for (const part of [code, csr, key]) if (!message.includes(part) && !detail.includes(part)) detail = `${detail}${detail ? "\n\n" : ""}${part}`;
  return { title: fill(texts?.title, 120) || host, message, detail, buttons: [clip(texts?.allow, 40) || "Approve", clip(texts?.cancel, 40) || "Cancel"] };
}

const pick = (raw: unknown): RelayEnrollmentPick | null => {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  return r && typeof r.enrollmentId === "string" && typeof r.csrSha256 === "string" && typeof r.keySha256 === "string" ? { enrollmentId: r.enrollmentId, csrSha256: r.csrSha256, keySha256: r.keySha256 } : null;
};

export async function approveRelayEnrollment(
  client: Pick<CutexClient, "relayEnrollments" | "approveRelayEnrollment">,
  call: Call,
  confirm: PairingConfirm | null,
  host: string,
  shown: unknown,
  texts: Partial<RelayApproveTexts> | null | undefined,
): Promise<RelayApproveResult> {
  const want = pick(shown);
  if (!want) throw new Error("bad relay enrollment");
  const first = await call(() => client.relayEnrollments());
  if (!first.ok) return first;
  const row = first.value.find((e) => same(e, want));
  if (!row || row.status !== "pending") return { ok: false, changed: true };
  if (!confirm) return { ok: false, canceled: true };
  if (!(await confirm(relayApproveOptions(row, host, texts)))) return { ok: false, canceled: true };
  // Read again: the row the owner just looked at must still be there, unchanged in all three values.
  const again = await call(() => client.relayEnrollments());
  if (!again.ok) return again;
  const still = again.value.find((e) => same(e, row));
  if (!still || still.status !== "pending") return { ok: false, changed: true };
  const done = await call(() => client.approveRelayEnrollment(row));
  return done.ok ? { ok: true } : done;
}

export async function revokeRelayCertificate(
  client: Pick<CutexClient, "relayCertificates" | "revokeRelayCertificate" | "clientTokens">,
  call: Call,
  confirm: PairingConfirm | null,
  host: string,
  certificateId: unknown,
  texts: Partial<RelayRevokeTexts> | null | undefined,
): Promise<RelayRevokeResult> {
  if (typeof certificateId !== "string") throw new Error("bad certificate id");
  const listed = await call(() => client.relayCertificates());
  if (!listed.ok) return listed;
  const cert = listed.value.find((c) => c.certificateId === certificateId);
  if (!cert || cert.revoked) return { ok: false, changed: true };
  const tokens = await client.clientTokens().catch(() => null);
  const token = tokens?.tokens?.find((t) => t.tokenId === cert.deviceId);
  const device = (token?.ownerName || token?.deviceName || token?.label || cert.deviceId).slice(0, 80);
  const id = groupedHash(cert.certificateId.slice(0, 16));
  const fill = (template: unknown, max: number) => clip(template, max).replaceAll("{host}", host).replaceAll("{device}", device).replaceAll("{id}", id);
  if (!confirm) return { ok: false, canceled: true };
  const yes = await confirm({ title: fill(texts?.title, 120) || host, message: fill(texts?.message, 300) || device, detail: fill(texts?.detail, 800), buttons: [clip(texts?.allow, 40) || "Revoke", clip(texts?.cancel, 40) || "Cancel"] });
  if (!yes) return { ok: false, canceled: true };
  const done = await call(async () => { await client.revokeRelayCertificate(certificateId); return null; });
  return done.ok ? { ok: true } : done;
}

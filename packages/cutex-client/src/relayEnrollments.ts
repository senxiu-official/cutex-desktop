// 中继开通 (cutex HOME-RELAY rev 8): a paired phone submits a CSR over a trusted transport; the owner approves the
// exact CSR on the host (owner-local) and the host issues the phone's relay client certificate. Pending enrollments
// last 10 minutes. These are the owner routes the desktop uses instead of the relay kit's `approve` in a terminal:
// the pending list, the approve call, the certificate list and revoke. Never pass a certificate or CSR PEM on — the
// readers here drop them, so only display fields leave this file.

/**
 * A cutex with the owner routes' rev8 contract (rows carry user / scope / requestedAt; the summary stream says
 * `cutex/summary/relayEnrollmentsChanged`). Older ones: the desktop probes the list and hides on refusal.
 * Listing and approving are owner-local full only; certificates follow the owner-device rules.
 */
export const RELAY_ENROLLMENT_ADMIN_FEATURE = "relay-enrollment-admin-v1";
/** Summary event (data `{changed:true}`, never identities or hashes): read the pending list again. */
export const RELAY_ENROLLMENTS_EVENT = "cutex/summary/relayEnrollmentsChanged";

const HEX64 = /^[0-9a-f]{64}$/;
const ENROLLMENT_ID = /^[A-Za-z0-9_-]{1,128}$/;

export const relayEnrollmentPaths = {
  enrollments: "/v2/relay/enrollments",
  certificates: "/v2/relay/certificates",
  certificate: (certificateId: string) => {
    if (!HEX64.test(certificateId)) throw new Error("bad certificate id");
    return `/v2/relay/certificates/${certificateId}`;
  },
};

/** One pending (or just issued) enrollment: what the owner checks against the phone. */
export interface RelayEnrollment {
  enrollmentId: string;
  /** The device token the phone enrolled with. */
  deviceId: string;
  /** Lower hex SHA-256 of the CSR DER / its public key (SPKI DER); the phone shows the same. */
  csrSha256: string;
  keySha256: string;
  expiresAt: string;
  status: "pending" | "issued";
  deviceLabel: string | null;
  deviceName: string | null;
  /** rev8: the user the device is bound to now (null: unassigned / older host). */
  userId: string | null;
  userName: string | null;
  /** rev8: the device's current scope (null: unbound / older host). */
  deviceScope: string | null;
  /** rev8: when the phone applied (RFC 3339; null on older hosts). */
  requestedAt: string | null;
}

/** One issued relay client certificate (never its PEM). */
export interface RelayCertificate {
  certificateId: string;
  deviceId: string;
  expiresAt: string;
  revoked: boolean;
  /** In the host's active set (unrevoked, unexpired, its device present). */
  active: boolean;
  keySha256: string | null;
  renewedFrom: string | null;
}

const text = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const hex = (v: unknown): string | null => (typeof v === "string" && HEX64.test(v.toLowerCase()) ? v.toLowerCase() : null);

export function readRelayEnrollment(raw: unknown): RelayEnrollment | null {
  const r = rec(raw);
  if (!r) return null;
  const enrollmentId = text(r.enrollmentId);
  const deviceId = text(r.deviceId);
  const csrSha256 = hex(r.csrSha256);
  const keySha256 = hex(r.keySha256);
  const expiresAt = text(r.expiresAt);
  if (!enrollmentId || !ENROLLMENT_ID.test(enrollmentId) || !deviceId || !csrSha256 || !keySha256 || !expiresAt) return null;
  return {
    enrollmentId, deviceId, csrSha256, keySha256, expiresAt,
    status: r.status === "issued" ? "issued" : "pending",
    deviceLabel: text(r.deviceLabel)?.slice(0, 120) ?? null,
    deviceName: text(r.deviceName)?.slice(0, 120) ?? null,
    userId: text(r.userId)?.slice(0, 128) ?? null,
    userName: text(r.userName)?.slice(0, 120) ?? null,
    deviceScope: text(r.deviceScope)?.slice(0, 40) ?? null,
    requestedAt: text(r.requestedAt),
  };
}

/** `GET /v2/relay/enrollments` → its rows (the issued reply with the certificate is dropped). */
export function readRelayEnrollments(raw: unknown): RelayEnrollment[] {
  const list = rec(raw)?.enrollments;
  if (!Array.isArray(list)) throw new Error("malformed relay enrollments");
  return list.map(readRelayEnrollment).filter((e): e is RelayEnrollment => e !== null);
}

/** `GET /v2/relay/certificates` → its rows without `certificatePem`. */
export function readRelayCertificates(raw: unknown): RelayCertificate[] {
  const list = rec(raw)?.certificates;
  if (!Array.isArray(list)) throw new Error("malformed relay certificates");
  const out: RelayCertificate[] = [];
  for (const item of list) {
    const r = rec(item);
    const certificateId = hex(r?.certificateId);
    const deviceId = text(r?.deviceId);
    const expiresAt = text(r?.expiresAt);
    if (!r || !certificateId || !deviceId || !expiresAt) continue;
    out.push({ certificateId, deviceId, expiresAt, revoked: r.revoked === true, active: r.active === true, keySha256: hex(r.keySha256), renewedFrom: hex(r.renewedFrom) });
  }
  return out;
}

/**
 * The 6-digit check code of a CSR (proposed Waveline contract point): the first 8 bytes of `csrSha256` as a
 * big-endian number, mod 10⁶, zero-padded. Display only; the host still checks the full hashes.
 */
export function relayCheckCode(csrSha256: string): string {
  if (!HEX64.test(csrSha256)) throw new Error("bad csr hash");
  return (BigInt(`0x${csrSha256.slice(0, 16)}`) % BigInt(1_000_000)).toString().padStart(6, "0");
}

/** The approve body: exactly the three values the owner looked at, and `confirm`. */
export function relayApproveBody(e: Pick<RelayEnrollment, "enrollmentId" | "csrSha256" | "keySha256">): { enrollmentId: string; csrSha256: string; keySha256: string; confirm: true } {
  if (!ENROLLMENT_ID.test(e.enrollmentId) || !HEX64.test(e.csrSha256) || !HEX64.test(e.keySha256)) throw new Error("bad enrollment");
  return { enrollmentId: e.enrollmentId, csrSha256: e.csrSha256, keySha256: e.keySha256, confirm: true };
}

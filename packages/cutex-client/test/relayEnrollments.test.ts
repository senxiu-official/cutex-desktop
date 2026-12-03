// 中继开通 owner routes (cutex HOME-RELAY rev 8): readers drop certificates / PEMs, the approve body is exactly the
// three values, the 6-digit check code, and existing-device invites (补开中继).
import { describe, expect, it } from "vitest";
import { CutexClient, pairingInviteBody, readRelayCertificates, readRelayEnrollments, relayApproveBody, relayCheckCode, RELAY_ENROLLMENT_ADMIN_FEATURE, RELAY_ENROLLMENTS_EVENT } from "../src/index";

type Call = { method: string; url: string; body: unknown };

function mockClient(reply: (call: Call) => [number, unknown]) {
  const calls: Call[] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const call: Call = { method: init?.method ?? "GET", url: String(input), body: init?.body === undefined ? null : JSON.parse(String(init.body)) };
    calls.push(call);
    const [status, body] = reply(call);
    return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof globalThis.fetch;
  return { client: new CutexClient({ baseUrl: "http://h:1", token: "tok" }, { fetch, clientId: "c" }), calls };
}

const CSR = "3f9a1c07b2d4e8f60a1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f50617";
const KEY = "c41e9b0a7d3f2e1c5b6a798877665544332211ffeeddccbbaa99887766554433";
const CERT_ID = "8e2d4c6b0a1f3e5d7c9b1a3f5e7d9c0b2a4f6e8d0c2b4a6f8e0d2c4b6a8f0e2d";
const ROW = { enrollmentId: "AbC_-12", deviceId: "mct-1a2b", csrSha256: CSR, keySha256: KEY, expiresAt: "2026-12-02T10:10:00Z", status: "pending", certificate: null };

describe("relay enrollment owner routes", () => {
  it("names the capability and the summary event", () => {
    expect(RELAY_ENROLLMENT_ADMIN_FEATURE).toBe("relay-enrollment-admin-v1");
    expect(RELAY_ENROLLMENTS_EVENT).toBe("cutex/summary/relayEnrollmentsChanged");
  });

  it("reads rows without the issued certificate, rev8 fields when present, and skips malformed rows", () => {
    const rows = readRelayEnrollments({ enrollments: [
      { ...ROW, status: "issued", certificate: { certificatePem: "-----BEGIN CERTIFICATE-----" }, deviceName: "Pixel 9", deviceLabel: "Pixel", userId: "owner", userName: "Sam", deviceScope: "full", requestedAt: "2026-12-02T10:00:00Z" },
      ROW,
      { ...ROW, csrSha256: "nothex" },
      { ...ROW, enrollmentId: "bad id/../" },
      null,
    ] });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({ enrollmentId: "AbC_-12", deviceId: "mct-1a2b", csrSha256: CSR, keySha256: KEY, expiresAt: ROW.expiresAt, status: "issued", deviceLabel: "Pixel", deviceName: "Pixel 9", userId: "owner", userName: "Sam", deviceScope: "full", requestedAt: "2026-12-02T10:00:00Z" });
    expect(JSON.stringify(rows)).not.toMatch(/CERTIFICATE|certificate"/);
    expect(rows[1]).toMatchObject({ status: "pending", deviceName: null, userId: null, requestedAt: null });
    expect(() => readRelayEnrollments({})).toThrow(/malformed/);
  });

  it("reads certificates without their PEM", () => {
    const certs = readRelayCertificates({ certificates: [
      { deviceId: "mct-1a2b", certificateId: CERT_ID, certificatePem: "-----BEGIN CERTIFICATE-----\nMII", expiresAt: "2027-03-01T00:00:00Z", revoked: false, keySha256: KEY, active: true },
      { deviceId: "mct-1a2b", certificateId: "short", expiresAt: "x", revoked: false, active: true },
    ] });
    expect(certs).toEqual([{ certificateId: CERT_ID, deviceId: "mct-1a2b", expiresAt: "2027-03-01T00:00:00Z", revoked: false, active: true, keySha256: KEY, renewedFrom: null }]);
    expect(JSON.stringify(certs)).not.toMatch(/BEGIN/);
  });

  it("derives the 6-digit check code from the first 8 bytes of the CSR hash (big-endian mod 10^6)", () => {
    expect(relayCheckCode(`${"0".repeat(10)}0f4240${"0".repeat(48)}`)).toBe("000000");
    expect(relayCheckCode(`${"0".repeat(15)}1${"a".repeat(48)}`)).toBe("000001");
    expect(relayCheckCode(`${"f".repeat(16)}${"0".repeat(48)}`)).toBe("551615");
    expect(relayCheckCode(CSR)).toBe((BigInt(`0x${CSR.slice(0, 16)}`) % 1_000_000n).toString().padStart(6, "0"));
    expect(() => relayCheckCode("abc")).toThrow();
  });

  it("approves with exactly the three values and confirm; revokes by a 64-hex id only", async () => {
    const { client, calls } = mockClient((call) => [call.method === "DELETE" ? 204 : 200, call.method === "GET" ? { enrollments: [ROW] } : { certificatePem: "secret" }]);
    expect(await client.relayEnrollments()).toHaveLength(1);
    expect(await client.approveRelayEnrollment({ enrollmentId: ROW.enrollmentId, csrSha256: CSR, keySha256: KEY })).toBeUndefined();
    await client.revokeRelayCertificate(CERT_ID);
    expect(calls.map((c) => [c.method, new URL(c.url).pathname, c.body])).toEqual([
      ["GET", "/v2/relay/enrollments", null],
      ["POST", "/v2/relay/certificates", { enrollmentId: ROW.enrollmentId, csrSha256: CSR, keySha256: KEY, confirm: true }],
      ["DELETE", `/v2/relay/certificates/${CERT_ID}`, null],
    ]);
    await expect(client.revokeRelayCertificate("../users")).rejects.toThrow(/bad certificate id/);
    expect(() => relayApproveBody({ enrollmentId: "x", csrSha256: "short", keySha256: KEY })).toThrow();
  });

  it("existing-device invites (补开中继) send deviceId", () => {
    expect(pairingInviteBody({ deviceId: "mct-1a2b3c4d5e6f7a8b" })).toEqual({ deviceId: "mct-1a2b3c4d5e6f7a8b" });
    expect(() => pairingInviteBody({ deviceId: "a b" })).toThrow(/bad device id/);
  });
});

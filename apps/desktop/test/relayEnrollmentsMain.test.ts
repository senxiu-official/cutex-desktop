// 中继开通 in main (owner 2026-12-02): approve asks in the native dialog (stubbed here) with the check code and both
// full fingerprints, reads the list again and posts only the exact row; revoke confirms and keeps a failure a failure.
import { describe, expect, it, vi } from "vitest";
import { relayCheckCode, type RelayCertificate, type RelayEnrollment } from "@cutex-desktop/cutex-client";
import { approveRelayEnrollment, groupedHash, relayApproveOptions, revokeRelayCertificate } from "../src/main/relayEnrollments";
import type { PairingConfirmOptions } from "../src/main/pairingInvites";
import type { UsersResult } from "../src/shared/users";

const CSR = "3f9a1c07b2d4e8f60a1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f50617";
const KEY = "c41e9b0a7d3f2e1c5b6a798877665544332211ffeeddccbbaa99887766554433";
const row = (over: Partial<RelayEnrollment> = {}): RelayEnrollment => ({
  enrollmentId: "enr-1", deviceId: "mct-1", csrSha256: CSR, keySha256: KEY, expiresAt: "2026-12-02T10:10:00Z", status: "pending",
  deviceLabel: "Pixel", deviceName: "Pixel 9", userId: "owner", userName: "Sam", deviceScope: "full", requestedAt: null, ...over,
});
const SHOWN = { enrollmentId: "enr-1", csrSha256: CSR, keySha256: KEY };
const TEXTS = { title: "Approve · {host}", message: "{device} → {host}", detail: "Code {code}\n{csr}\n{key}", allow: "Approve", cancel: "Cancel" };

async function call<T>(run: () => Promise<T>): Promise<UsersResult<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (e) {
    return { ok: false, error: { code: (e as { code?: string }).code ?? "x", message: String(e) } };
  }
}

function client(first: RelayEnrollment[], second: RelayEnrollment[] = first) {
  let reads = 0;
  return {
    relayEnrollments: vi.fn(async () => (reads++ === 0 ? first : second)),
    approveRelayEnrollment: vi.fn(async () => undefined),
  };
}

describe("approveRelayEnrollment", () => {
  it("shows code and full fingerprints, reads again, and posts the exact row", async () => {
    const c = client([row()]);
    const seen: PairingConfirmOptions[] = [];
    const confirm = vi.fn(async (o: PairingConfirmOptions) => (seen.push(o), true));
    expect(await approveRelayEnrollment(c, call, confirm, "WORKSTATION", SHOWN, TEXTS)).toEqual({ ok: true });
    expect(c.relayEnrollments).toHaveBeenCalledTimes(2);
    expect(c.approveRelayEnrollment).toHaveBeenCalledWith(row());
    const code = relayCheckCode(CSR);
    expect(seen[0]).toMatchObject({ title: "Approve · WORKSTATION", message: "Pixel 9 → WORKSTATION", buttons: ["Approve", "Cancel"] });
    expect(seen[0]!.detail).toContain(`${code.slice(0, 3)} ${code.slice(3)}`);
    expect(seen[0]!.detail).toContain(groupedHash(CSR));
    expect(seen[0]!.detail).toContain(groupedHash(KEY));
  });

  it("a template without the code or fingerprints still shows them", () => {
    const o = relayApproveOptions(row(), "WORKSTATION", { title: "t", message: "m", detail: "", allow: "a", cancel: "c" });
    expect(o.detail).toContain(groupedHash(CSR));
    expect(o.detail).toContain(groupedHash(KEY));
  });

  it("does nothing when the owner cancels or there is no dialog", async () => {
    const c = client([row()]);
    expect(await approveRelayEnrollment(c, call, vi.fn(async () => false), "h", SHOWN, TEXTS)).toEqual({ ok: false, canceled: true });
    expect(await approveRelayEnrollment(c, call, null, "h", SHOWN, TEXTS)).toEqual({ ok: false, canceled: true });
    expect(c.approveRelayEnrollment).not.toHaveBeenCalled();
  });

  it("refuses when the shown row is not listed with all three values", async () => {
    for (const shown of [{ ...SHOWN, csrSha256: KEY }, { ...SHOWN, keySha256: CSR }, { ...SHOWN, enrollmentId: "enr-2" }]) {
      const c = client([row()]);
      const confirm = vi.fn(async () => true);
      expect(await approveRelayEnrollment(c, call, confirm, "h", shown, TEXTS)).toEqual({ ok: false, changed: true });
      expect(confirm).not.toHaveBeenCalled();
      expect(c.approveRelayEnrollment).not.toHaveBeenCalled();
    }
  });

  it("refuses when the row changed or vanished while the dialog was open", async () => {
    for (const second of [[], [row({ keySha256: "0".repeat(64) })], [row({ status: "issued" })]]) {
      const c = client([row()], second);
      expect(await approveRelayEnrollment(c, call, vi.fn(async () => true), "h", SHOWN, TEXTS)).toEqual({ ok: false, changed: true });
      expect(c.approveRelayEnrollment).not.toHaveBeenCalled();
    }
  });

  it("a host refusal comes back as a value; a malformed pick throws", async () => {
    const c = { relayEnrollments: vi.fn(async () => { throw Object.assign(new Error("no"), { code: "owner_local_only" }); }), approveRelayEnrollment: vi.fn() };
    expect(await approveRelayEnrollment(c, call, vi.fn(), "h", SHOWN, TEXTS)).toMatchObject({ ok: false, error: { code: "owner_local_only" } });
    await expect(approveRelayEnrollment(c, call, vi.fn(), "h", { enrollmentId: 1 }, TEXTS)).rejects.toThrow();
  });
});

describe("revokeRelayCertificate", () => {
  const CERT: RelayCertificate = { certificateId: "8e2d".repeat(16), deviceId: "mct-1", expiresAt: "2027-01-01T00:00:00Z", revoked: false, active: true, keySha256: null, renewedFrom: null };
  const revokeClient = (fail = false) => ({
    relayCertificates: vi.fn(async () => [CERT]),
    clientTokens: vi.fn(async () => ({ tokens: [{ tokenId: "mct-1", label: "Pixel", kind: "device", ownerName: "Sam's Pixel", createdAt: "" }] })),
    revokeRelayCertificate: vi.fn(async () => { if (fail) throw Object.assign(new Error("busy"), { code: "relay_unavailable" }); }),
  });

  it("confirms with the device name, then deletes", async () => {
    const c = revokeClient();
    const confirm = vi.fn(async (_: PairingConfirmOptions) => true);
    expect(await revokeRelayCertificate(c as never, call, confirm, "WORKSTATION", CERT.certificateId, { ...TEXTS, message: "Revoke {device}?" })).toEqual({ ok: true });
    expect(confirm.mock.calls[0]![0].message).toBe("Revoke Sam's Pixel?");
    expect(c.revokeRelayCertificate).toHaveBeenCalledWith(CERT.certificateId);
  });

  it("cancel deletes nothing; a failure stays a failure", async () => {
    const c = revokeClient(true);
    expect(await revokeRelayCertificate(c as never, call, vi.fn(async () => false), "h", CERT.certificateId, TEXTS)).toEqual({ ok: false, canceled: true });
    expect(c.revokeRelayCertificate).not.toHaveBeenCalled();
    expect(await revokeRelayCertificate(c as never, call, vi.fn(async () => true), "h", CERT.certificateId, TEXTS)).toMatchObject({ ok: false, error: { code: "relay_unavailable" } });
    expect(await revokeRelayCertificate(c as never, call, vi.fn(async () => true), "h", "f".repeat(64), TEXTS)).toEqual({ ok: false, changed: true });
  });
});

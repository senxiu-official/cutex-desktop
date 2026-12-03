// 中继开通 store (renderer): an older host without the route hides the part, a refusal of this connection hides it,
// a new pending request is announced once and taken back when it is gone.
import { afterEach, describe, expect, it, vi } from "vitest";

const api = { relayEnrollments: vi.fn(), relayCertificates: vi.fn() };
const shell = { notify: vi.fn(async () => {}), retractAlerts: vi.fn(async () => {}) };
vi.mock("../src/renderer/src/bridge", () => ({ apiFor: () => api, bridge: { shell, on: () => () => {} } }));

const { hidesRelayEnroll, loadRelayEnrollments, resetRelayEnrollmentsForTests, setRelayEnrollNotifyingForTests } = await import("../src/renderer/src/modules/users/relayEnrollStore");
const { zhCN } = await import("../src/renderer/src/modules/users/i18n");
const { en } = await import("../src/renderer/src/modules/users/i18n.en");

const CSR = "3f9a1c07b2d4e8f60a1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f50617";
const row = (id: string) => ({ enrollmentId: id, deviceId: "mct-1", csrSha256: CSR, keySha256: CSR, expiresAt: "2099-01-01T00:00:00Z", status: "pending", deviceLabel: null, deviceName: "Pixel 9", userId: null, userName: null, deviceScope: null, requestedAt: null });

afterEach(() => {
  resetRelayEnrollmentsForTests();
  vi.clearAllMocks();
});

describe("relay enrollment store", () => {
  it("hides on no route and on this connection being refused", () => {
    expect(hidesRelayEnroll("http_404")).toBe(true);
    expect(hidesRelayEnroll("owner_local_only")).toBe(true);
    expect(hidesRelayEnroll("device_scope_denied")).toBe(true);
    expect(hidesRelayEnroll("relay_unavailable")).toBe(false);
    expect(hidesRelayEnroll("unreachable")).toBe(false);
  });

  it("announces a new request once and takes it back when it is gone", async () => {
    setRelayEnrollNotifyingForTests(true);
    api.relayEnrollments.mockResolvedValueOnce({ ok: true, value: [row("a")] });
    await loadRelayEnrollments("h", true);
    api.relayEnrollments.mockResolvedValueOnce({ ok: true, value: [row("a"), row("b")] });
    await loadRelayEnrollments("h", true);
    expect(shell.notify).toHaveBeenCalledTimes(2);
    expect(shell.notify.mock.calls.map((c) => (c as unknown as [{ key: string }])[0].key)).toEqual(["relay-enroll:h:a", "relay-enroll:h:b"]);
    api.relayEnrollments.mockResolvedValueOnce({ ok: true, value: [row("b")] });
    await loadRelayEnrollments("h", true);
    expect(shell.notify).toHaveBeenCalledTimes(2);
    expect(shell.retractAlerts).toHaveBeenCalledWith({ keys: ["relay-enroll:h:a"] });
  });

  it("an older host that rejects the route is not announced and not retried as an error", async () => {
    setRelayEnrollNotifyingForTests(true);
    api.relayEnrollments.mockRejectedValueOnce(Object.assign(new Error("404"), { code: "http_404" }));
    await loadRelayEnrollments("old", false);
    expect(shell.notify).not.toHaveBeenCalled();
  });

  it("has the owner-facing words in both languages", () => {
    expect(zhCN["users.relayEnroll.title"]).toBe("待批的中继开通");
    expect(zhCN["users.relayEnroll.add.open"]).toBe("补开中继");
    expect(en["users.relayEnroll.title"]).toBe("Relay access requests");
    expect(zhCN["users.relayEnroll.dialog.detail"]).toContain("{code}");
  });
});

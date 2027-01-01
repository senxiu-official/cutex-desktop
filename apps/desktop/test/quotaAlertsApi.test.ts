// 额度提醒发送方式, main side (main/quotaAlertsApi.ts): fixed routes and checked values only, parsed replies, the host's code kept.
import { describe, expect, it, vi } from "vitest";
import { CutexApiError } from "@cutex-desktop/cutex-client";
import { quotaAlertsApi } from "../src/main/quotaAlertsApi";

const state = { mode: "thisCycle", windows: [{ id: "claude-0", resetAt: 1_800_000_000, armed: true }] };

function client(reply: unknown | Error) {
  const request = vi.fn(async () => {
    if (reply instanceof Error) throw reply;
    return reply;
  });
  return { request, api: quotaAlertsApi({ request } as never) };
}

describe("quotaAlertsApi", () => {
  it("reads and writes the host-wide mode on its fixed route; a newer mode is kept as sent", async () => {
    const read = client({ mode: "off" });
    expect(await read.api.quotaAlertMode()).toEqual({ ok: true, value: "off" });
    expect(read.request).toHaveBeenCalledWith("GET", "/v2/profile-quota-alerts");
    const write = client({ mode: "always" });
    expect(await write.api.setQuotaAlertMode("always")).toEqual({ ok: true, value: "always" });
    expect(write.request).toHaveBeenCalledWith("PUT", "/v2/profile-quota-alerts", { body: { mode: "always" } });
    expect(await client({ mode: "digest" }).api.quotaAlertMode()).toEqual({ ok: true, value: "digest" });
  });

  it("a Profile's windows on its encoded path; the write sends windowId, resetAt and armed only", async () => {
    const { request, api } = client(state);
    expect(await api.profileQuotaAlerts("my profile/x")).toEqual({ ok: true, value: state });
    expect(request).toHaveBeenCalledWith("GET", "/v2/profiles/my%20profile%2Fx/quota-alerts");
    await api.setProfileQuotaAlert("claude", { windowId: "claude-0", resetAt: 1_800_000_000, armed: true, extra: 1 } as never);
    expect(request).toHaveBeenLastCalledWith("PUT", "/v2/profiles/claude/quota-alerts", { body: { windowId: "claude-0", resetAt: 1_800_000_000, armed: true } });
    await api.setProfileQuotaAlert("claude", { windowId: "claude-0", resetAt: 1_800_000_000, armed: false });
    expect(request).toHaveBeenLastCalledWith("PUT", "/v2/profiles/claude/quota-alerts", { body: { windowId: "claude-0", resetAt: 1_800_000_000, armed: false } });
  });

  it("refuses bad modes, Profiles and window writes without calling the host", async () => {
    const { request, api } = client(state);
    for (const r of [
      await api.setQuotaAlertMode("digest" as never),
      await api.profileQuotaAlerts(""),
      await api.profileQuotaAlerts("a\nb"),
      await api.profileQuotaAlerts("x".repeat(201)),
      await api.setProfileQuotaAlert("claude", { windowId: "", resetAt: 1, armed: true }),
      await api.setProfileQuotaAlert("claude", { windowId: "w", resetAt: 1.5, armed: true }),
      // No cycle: the host only takes an integer resetAt (it would answer 400).
      await api.setProfileQuotaAlert("claude", { windowId: "w", resetAt: null, armed: false } as never),
      await api.setProfileQuotaAlert("claude", { windowId: "w", resetAt: -1, armed: true }),
      await api.setProfileQuotaAlert("claude", { windowId: "w", resetAt: 1, armed: "yes" as never }),
    ]) expect(r).toMatchObject({ ok: false, code: "bad_request" });
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps the host's conflict codes; an unreadable reply is invalid_reply", async () => {
    for (const code of ["quota_alert_cycle_changed", "quota_alert_mode_changed"]) {
      const refused = new CutexApiError(409, code, "Read the quota alert state again.");
      expect(await client(refused).api.setProfileQuotaAlert("claude", { windowId: "w", resetAt: 1, armed: true })).toMatchObject({ ok: false, code, message: "Read the quota alert state again." });
    }
    expect(await client({ windows: [] }).api.profileQuotaAlerts("claude")).toMatchObject({ ok: false, code: "invalid_reply" });
    expect(await client({}).api.quotaAlertMode()).toMatchObject({ ok: false, code: "invalid_reply" });
  });
});

// 额度提醒发送方式 (cutex `profile-quota-alert-mode-v1`, owner 2026-12-15; @cutex-desktop/cutex-client/quotaAlerts). Every call
// runs here with the connection's credentials on the fixed /v2/profile-quota-alerts and /v2/profiles/{profile}/quota-alerts
// routes (owner Management rights on the host); the renderer passes a Profile id and checked values, never a path, and
// gets parsed records. A refusal keeps the host's code (quota_alert_cycle_changed, quota_alert_mode_changed, …); the
// renderer only calls a host that advertises the capability.
import { CORE_NAME } from "../shared/brand";
import { CutexApiError, CutexUnreachableError, type CutexClient } from "@cutex-desktop/cutex-client";
import { isQuotaAlertKnownMode, readProfileQuotaAlerts, readQuotaAlertMode, type ProfileQuotaAlerts, type QuotaAlertMode } from "@cutex-desktop/cutex-client/quotaAlerts";
import type { DaemonApi, JobResult } from "../shared/ipc";

const fail = <T>(code: string, message = code): JobResult<T> => ({ ok: false, code, message });

async function call<T>(run: () => Promise<unknown>, read: (v: unknown) => T | null): Promise<JobResult<T>> {
  try {
    const value = read(await run());
    return value === null ? fail("invalid_reply", `${CORE_NAME} returned a quota alert reply this version cannot read`) : { ok: true, value };
  } catch (error) {
    if (error instanceof CutexApiError) return fail(error.code, error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message);
    if (error instanceof CutexUnreachableError) return fail("unreachable", error.message);
    return fail("unreachable", String((error as Error)?.message ?? error));
  }
}

/** A Profile id as the host names them (one path segment once encoded; no control characters). */
// eslint-disable-next-line no-control-regex
const isProfileId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200 && !/[\u0000-\u001f\u007f]/.test(v);
const MODE = "/v2/profile-quota-alerts";
const profilePath = (profile: string) => `/v2/profiles/${encodeURIComponent(profile)}/quota-alerts`;

type Methods = "quotaAlertMode" | "setQuotaAlertMode" | "profileQuotaAlerts" | "setProfileQuotaAlert";

export function quotaAlertsApi(client: CutexClient): Pick<DaemonApi, Methods> {
  return {
    quotaAlertMode(): Promise<JobResult<QuotaAlertMode>> {
      return call(() => client.request("GET", MODE), readQuotaAlertMode);
    },
    setQuotaAlertMode(mode): Promise<JobResult<QuotaAlertMode>> {
      if (!isQuotaAlertKnownMode(mode)) return Promise.resolve(fail("bad_request"));
      return call(() => client.request("PUT", MODE, { body: { mode } }), readQuotaAlertMode);
    },
    profileQuotaAlerts(profile): Promise<JobResult<ProfileQuotaAlerts>> {
      if (!isProfileId(profile)) return Promise.resolve(fail("bad_request"));
      return call(() => client.request("GET", profilePath(profile)), readProfileQuotaAlerts);
    },
    setProfileQuotaAlert(profile, patch): Promise<JobResult<ProfileQuotaAlerts>> {
      // A write names its cycle: the host needs an integer resetAt (no reset time: nothing to arm or clear).
      const resetOk = Number.isSafeInteger(patch?.resetAt) && (patch.resetAt as number) > 0;
      if (!isProfileId(profile) || !patch || typeof patch.windowId !== "string" || !patch.windowId || patch.windowId.length > 200 || !resetOk || typeof patch.armed !== "boolean") {
        return Promise.resolve(fail("bad_request"));
      }
      return call(() => client.request("PUT", profilePath(profile), { body: { windowId: patch.windowId, resetAt: patch.resetAt, armed: patch.armed } }), readProfileQuotaAlerts);
    },
  };
}

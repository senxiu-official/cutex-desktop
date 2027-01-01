// 额度提醒发送方式 in the mock preview: the host has `profile-quota-alert-mode-v1`; its mode starts at 不发送 (the host's
// default) — `?quotaalerts=always|thisCycle|off|<other>` starts it elsewhere (an unknown code shows raw). A Profile's
// windows are its quota gauges (the same ids and reset times as the mock quota); `claude` and `claude-work` share one
// pool, so 本周期提醒 on one shows on the other. In thisCycle mode claude's 5-hour window starts on; claude's model
// window has no reset time in the host's reading (cannot be turned on). `?noquotaalerts`: an older host (nothing shows).
import { QUOTA_ALERT_CYCLE_CHANGED, QUOTA_ALERT_MODE_CHANGED, QUOTA_ALERT_MODE_FEATURE, isQuotaAlertKnownMode, type ProfileQuotaAlerts, type QuotaAlertMode } from "@cutex-desktop/cutex-client/quotaAlerts";
import type { DesktopApi, JobResult } from "../../../../shared/ipc";
import type { ModuleMock } from "../../dev/mockTypes";

const params = new URLSearchParams(typeof location === "undefined" ? "" : location.search);
/** Profiles that share one quota pool (one account); others are a pool of their own. */
const POOLS: Record<string, string> = { claude: "claude-account", "claude-work": "claude-account" };
const poolOf = (profile: string) => POOLS[profile] ?? profile;
/** Windows the host's cached reading has no reset time for. */
const NO_RESET = new Set(["claude\nclaude-2"]);

export const mock: ModuleMock = {
  features: { new: params.has("noquotaalerts") ? [] : [QUOTA_ALERT_MODE_FEATURE] },
  api() {
    let mode: QuotaAlertMode = params.get("quotaalerts") || "off";
    /** pool \n window → the cycle (resetAt) it is on for. */
    const arms = new Map<string, number>();
    let seeded = false;
    const ok = <T,>(value: T): JobResult<T> => ({ ok: true, value: structuredClone(value) });
    const refuse = (code: string, message: string): JobResult<never> => ({ ok: false, code, message });
    const windowsOf = async (profile: string) => {
      // The mock quota reading, read through the installed bridge (the same gauges the usage panel shows).
      const gauges = await window.cutex.api.profileQuota(profile).catch(() => []);
      return gauges.filter((g) => g.kind === "window").map((g) => ({ id: g.id, resetAt: NO_RESET.has(`${profile}\n${g.id}`) ? null : g.resetAt === null ? null : Math.floor(g.resetAt) }));
    };
    const state = async (profile: string): Promise<ProfileQuotaAlerts> => {
      const windows = await windowsOf(profile);
      if (!seeded && mode === "thisCycle" && profile === "claude") {
        seeded = true;
        const first = windows.find((w) => w.id === "claude-0");
        if (first?.resetAt) arms.set(`${poolOf(profile)}\nclaude-0`, first.resetAt);
      }
      const now = Date.now() / 1000;
      return { mode, windows: windows.map((w) => ({ ...w, armed: mode === "thisCycle" && w.resetAt !== null && w.resetAt > now && arms.get(`${poolOf(profile)}\n${w.id}`) === w.resetAt })) };
    };
    const api: Partial<DesktopApi> = {
      async quotaAlertMode() {
        return ok(mode);
      },
      async setQuotaAlertMode(next) {
        if (!isQuotaAlertKnownMode(next)) return refuse("invalid_request", "unknown quota alert mode");
        if (next !== mode) arms.clear();
        mode = next;
        return ok(mode);
      },
      async profileQuotaAlerts(profile) {
        return ok(await state(profile));
      },
      async setProfileQuotaAlert(profile, patch) {
        const windows = await windowsOf(profile);
        const w = windows.find((x) => x.id === patch.windowId);
        if (!w) return refuse("quota_alert_window_not_found", "this Profile has no such window");
        const key = `${poolOf(profile)}\n${w.id}`;
        if (patch.armed) {
          if (mode !== "thisCycle") return refuse(QUOTA_ALERT_MODE_CHANGED, "the host's quota alert mode is not thisCycle");
          if (w.resetAt === null || patch.resetAt !== w.resetAt || w.resetAt <= Date.now() / 1000) return refuse(QUOTA_ALERT_CYCLE_CHANGED, "the window's cycle changed");
          arms.set(key, w.resetAt);
        } else if (arms.get(key) === patch.resetAt) arms.delete(key);
        return ok(await state(profile));
      },
    };
    return api;
  },
};

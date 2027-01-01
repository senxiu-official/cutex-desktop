import { desktopEnv } from "./productEnv";
// Whether this run may alert the owner outside its own window: OS notifications, sounds, the 置顶提醒窗 and a taskbar
// flash (owner 2026-12-09: members' isolated QA runs posted 「demo-writer · 已完成本回合」 toasts and chimes to the owner's
// desktop). A side instance — its own CUTEX_DESKTOP_USER_DATA, or CUTEX_DESKTOP_MULTI_INSTANCE=1 next to the owner's app,
// as every agent test run is (AGENTS.md) — stays silent; the owner's app (installed or the Mac's dev build, both on the
// default user data) alerts. CUTEX_DESKTOP_ALLOW_OS_ALERTS=1 lets a side instance alert (a deliberate test with the
// owner), =0 silences any run. In-app marks are not alerts and always work. Pure.

export const ALLOW_OS_ALERTS_ENV = "CUTEX_DESKTOP_ALLOW_OS_ALERTS";

export function osAlertsAllowed(env: Readonly<Record<string, string | undefined>>): boolean {
  const opt = desktopEnv(env, "ALLOW_OS_ALERTS");
  if (opt === "1") return true;
  if (opt === "0") return false;
  return !desktopEnv(env, "USER_DATA") && desktopEnv(env, "MULTI_INSTANCE") !== "1";
}

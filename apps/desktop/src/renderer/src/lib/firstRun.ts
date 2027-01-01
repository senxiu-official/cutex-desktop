// What the empty main area shows on this machine (the 开始使用 card, modules/start): cutex not installed / not
// running (a colleague's first run: desktop and cutex are installed separately), connected with no
// agents yet, no host at all (macOS without a local cutex: add an SSH host), or nothing special (the
// usual 「从左侧选择」 hint). Pure; remote hosts keep the banner.
import { RELEASE_BLOB } from "../../../shared/project";
import type { DaemonState } from "../../../shared/ipc";

/** The install guide the first-run steps name (docs/install/AGENT-INSTALL.md), on the public repo's
 *  `release` branch, which colleagues' installs follow. Opened in the system browser. */
export const INSTALL_GUIDE_URL = `${RELEASE_BLOB}/docs/install/AGENT-INSTALL.md`;

export type FirstRunView = "notInstalled" | "notRunning" | "unauthorized" | "empty" | "noHost" | null;

/** cutex answered but refused this computer's access token (HTTP 401): installed and running, token missing or stale. */
export function tokenRefused(daemon: DaemonState): boolean {
  return daemon.kind === "error" && daemon.status === 401;
}

export function firstRunView(daemon: DaemonState, remote: boolean, agentCount: number | null, noHost = false): FirstRunView {
  if (noHost) return "noHost";
  if (remote) return null;
  if (daemon.kind === "unreachable" && daemon.setup) return daemon.setup;
  // Onboarding 2026-12-09: a new user saw only the raw `unauthorized` banner and the desktop; the card says what to do.
  if (tokenRefused(daemon)) return "unauthorized";
  if (daemon.kind === "connected" && agentCount === 0) return "empty";
  return null;
}

/** The top banner's line for the local host is left out while the main area's first-run card says the same
 *  (cutex not installed / not running, no conversation on screen: that card has the steps). */
export function firstRunCardShown(daemon: DaemonState, conversationShown: boolean): boolean {
  return ((daemon.kind === "unreachable" && !!daemon.setup) || tokenRefused(daemon)) && !conversationShown;
}

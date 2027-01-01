// A Windows toast for an urgent desktop notification (main/notifications.ts): `scenario="urgent"` (Windows 11 build
// 22546+) marks it as an important notification, which Windows shows during Do Not Disturb when the owner allows
// important notifications for the app (or lists it under priority notifications). Silent like every Cutex
// notification (sound is its own method). Pure; text is XML-escaped.

/** Windows 11 build that understands scenario="urgent" (older builds: a plain notification). */
export const URGENT_TOAST_BUILD = 22546;

const escapeXml = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);

/** The build number of a Windows version string ("10.0.26200" → 26200; anything else → 0). */
export function windowsBuild(version: string): number {
  const m = /^10\.0\.(\d+)/.exec(version.trim());
  return m ? Number(m[1]) : 0;
}

/** The toast XML, or null where a plain notification is right (not urgent, not Windows, or a build without the scenario). */
export function urgentToastXml(n: { title: string; body: string; urgent?: boolean }, platform: string, systemVersion: string): string | null {
  if (!n.urgent || platform !== "win32" || windowsBuild(systemVersion) < URGENT_TOAST_BUILD) return null;
  const body = n.body ? `<text>${escapeXml(n.body)}</text>` : "";
  return `<toast scenario="urgent"><visual><binding template="ToastGeneric"><text>${escapeXml(n.title)}</text>${body}</binding></visual><audio silent="true"/></toast>`;
}

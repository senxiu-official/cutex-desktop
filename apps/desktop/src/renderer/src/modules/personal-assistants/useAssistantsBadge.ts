// The 个人助理 nav entry's badge: requests waiting for the owner on any host, as last read. The badge is always mounted,
// so it also keeps the r296 change-event subscription (`usePaChangeEvents`) and reads each supported host whenever it
// comes online (first connection and every reconnection: events missed while away are covered by that read).
import { useEffect, useMemo, useRef } from "react";
import { requestGroup } from "../../lib/personalAssistants";
import { refreshHost, usePa } from "../../lib/personalAssistantStore";
import { usePaChangeEvents, usePaHosts } from "./paHooks";
import { useCreationsWaiting } from "./projectCreations";
import { setFolderSyncHosts } from "./folderSync";
import { PA_PROJECT_RULES_FEATURE, PA_PROJECT_SCOPE_FEATURE } from "./phase1Contract";
import { PA_OWNER_SETTINGS_FEATURE } from "../../../../shared/personalAssistantsPhase1";
import { SETTINGS_HOST } from "./ownerSettings";
import { deviceDefault, syncDefaultAssistant } from "./defaultAssistant";

const getDefaultAssistantDeviceHost = () => deviceDefault.read()?.hostId ?? null;

export function useAssistantsBadge(): { text?: string; attention?: boolean } | null {
  const hosts = usePaHosts();
  usePaChangeEvents();
  const key = hosts.filter((h) => h.supported && h.online).map((h) => h.hostId).join("\n");
  const online = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const now = new Set(key ? key.split("\n") : []);
    for (const hostId of now) if (!online.current.has(hostId)) void refreshHost(hostId);
    online.current = now;
  }, [key]);
  // 项目范围 / r306 project rules: folder rules stay live, the folder catalog follows the sidebar (./folderSync).
  const sync = JSON.stringify(hosts.map((h) => [h.hostId, h.online && !!(h.featureSet?.has(PA_PROJECT_SCOPE_FEATURE) || h.featureSet?.has(PA_PROJECT_RULES_FEATURE)), h.instanceId ?? null]));
  useEffect(() => {
    setFolderSyncHosts((JSON.parse(sync) as [string, boolean, string | null][]).map(([hostId, live, instanceId]) => ({ hostId, live, instanceId })));
  }, [sync]);
  // 默认助理 in cutex (./ownerSettings): read (and migrate the device value) whenever the settings host comes up with the
  // capability, and again when the device value's own host becomes known (its instance id pairs the migration).
  const settings = usePaHosts().find((h) => h.hostId === SETTINGS_HOST);
  const ready = !!settings?.online && !!settings.featureSet?.has(PA_OWNER_SETTINGS_FEATURE);
  const device = getDefaultAssistantDeviceHost();
  const deviceInstance = hosts.find((h) => h.hostId === device)?.instanceId ?? null;
  useEffect(() => {
    void syncDefaultAssistant();
  }, [ready, deviceInstance]);
  const n = useAssistantsWaiting();
  return n > 0 ? { text: String(n), attention: true } : null;
}

/** The requests waiting for the owner to decide, every host: the badge's number, read without the badge's refreshes
 *  (the window-bar icon moves its 十字星 while the count shows, ./AssistantNavIcon). */
export function useAssistantsWaiting(): number {
  const decide = usePa((s) => Object.values(s.byHost).reduce((sum, h) => sum + Object.values(h.requests).reduce((m, list) => m + list.filter((r) => requestGroup(r.state) === "decide").length, 0), 0));
  // r307: an assistant's new project waiting for the owner's approval counts too.
  const key = usePa((s) => JSON.stringify(Object.entries(s.byHost).map(([hostId, h]) => [hostId, h.assistants.map((a) => a.id)])));
  const pairs = useMemo(() => JSON.parse(key) as [string, string[]][], [key]);
  return decide + useCreationsWaiting(pairs);
}

// 默认助理 kept in cutex (r302 `personal-assistants-owner-settings-v1`, Alice v3 2026-11-28; backend not released). The
// record lives on the desktop's settings host (the local daemon) and names the assistant by cutex's stable instance id,
// never by this desktop's host id. While that host is offline or older, the default stays on this device
// (./defaultAssistant). Once the host has the record: one-time migration of the device value (uploaded only into an
// uninitialised record, at revision 0; a 409 reads again), the device value is dropped after a success or when the record
// is already initialised, and every change (this desktop, another one, the assistant's own tool) arrives as
// `cutex/personalAssistant/ownerSettingsChanged` and is read again. An explicit null is kept (the UI falls back to the
// first assistant for display only). Main bridge only: hostApi → preload → main → the fixed owner-settings route.
import { LOCAL_HOST_ID } from "../../../../shared/hosts";
import { PA_OWNER_SETTINGS_FEATURE, type PaAssistantRef, type PaOwnerSettings } from "../../../../shared/personalAssistantsPhase1";
import { hostApi, hostDataNow } from "../../lib/hostLists";
import { newActionId, paErrorCode } from "../../lib/personalAssistants";
import { usePa } from "../../lib/personalAssistantStore";

/** The host that keeps the owner's settings: this desktop's local daemon. */
export const SETTINGS_HOST = LOCAL_HOST_ID;

export interface DeviceDefault {
  hostId: string;
  assistantId: string;
}
/** The device value (./defaultAssistant's localStorage entry) as the migration sees it. */
export interface DeviceStore {
  read(): DeviceDefault | null;
  drop(): void;
}

let record: PaOwnerSettings | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };
function setRecord(next: PaOwnerSettings | null): void {
  record = next;
  emit();
}

/** cutex's record, or null while the settings host does not keep it (offline, older, not read yet). */
export function ownerSettings(): PaOwnerSettings | null {
  return record;
}
export function subscribeOwnerSettings(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The settings host is connected and announces the capability. */
export function ownerSettingsHostReady(): boolean {
  const d = hostDataNow(SETTINGS_HOST);
  return d?.daemon.kind === "connected" && d.features.has(PA_OWNER_SETTINGS_FEATURE);
}

/** A desktop host's cutex instance id (its assistant list's, else its connection's); null when not known yet. */
export function instanceOfHost(hostId: string): string | null {
  const own = usePa.getState().byHost[hostId]?.instanceId;
  if (own) return own;
  const d = hostDataNow(hostId);
  return d?.daemon.kind === "connected" ? (d.daemon.instanceId ?? null) : null;
}

/** The desktop host whose assistant list is cutex instance `instanceId` (null: not read here); assistants live only there. */
export function hostOfInstance(instanceId: string): string | null {
  for (const [hostId, h] of Object.entries(usePa.getState().byHost)) if (h.instanceId === instanceId) return hostId;
  return null;
}

/**
 * Reads the record (and migrates the device value into an uninitialised one). Without the capability or with the host
 * offline nothing is asked and the device value stays.
 */
export async function loadOwnerSettings(device: DeviceStore): Promise<PaOwnerSettings | null> {
  if (!ownerSettingsHostReady()) {
    setRecord(null);
    return null;
  }
  const api = hostApi(SETTINGS_HOST);
  let rec = await api.paOwnerSettings();
  const local = device.read();
  if (!rec.initialized && local) {
    const instanceId = instanceOfHost(local.hostId);
    // The device value's host is not connected yet: keep it, migrate when its instance is known.
    if (instanceId) {
      try {
        rec = await api.paOwnerSettingsSave({ actionId: newActionId("owner-settings"), expectedRevision: 0, defaultAssistant: { instanceId, assistantId: local.assistantId } });
      } catch (e) {
        if (paErrorCode(e) !== "revision_conflict") throw e;
        rec = await api.paOwnerSettings();
      }
    }
  }
  if (rec.initialized) device.drop();
  setRecord(rec);
  return rec;
}

/**
 * Saves the owner's choice into cutex (shown at once; a 409 reads the record again and applies the choice once more at
 * the new revision). False when cutex does not keep it here (the caller keeps it on this device).
 */
export async function saveOwnerDefault(ref: DeviceDefault | null, device: DeviceStore): Promise<boolean> {
  const cur = record;
  if (!cur || !ownerSettingsHostReady()) return false;
  let target: PaAssistantRef | null = null;
  if (ref) {
    const instanceId = instanceOfHost(ref.hostId);
    if (!instanceId) return false;
    target = { instanceId, assistantId: ref.assistantId };
  }
  const api = hostApi(SETTINGS_HOST);
  setRecord({ ...cur, initialized: true, defaultAssistant: target });
  try {
    try {
      setRecord(await api.paOwnerSettingsSave({ actionId: newActionId("owner-settings"), expectedRevision: cur.revision, defaultAssistant: target }));
    } catch (e) {
      if (paErrorCode(e) !== "revision_conflict") throw e;
      const fresh = await api.paOwnerSettings();
      setRecord(await api.paOwnerSettingsSave({ actionId: newActionId("owner-settings"), expectedRevision: fresh.revision, defaultAssistant: target }));
    }
    device.drop();
    return true;
  } catch (e) {
    // Show what cutex holds, not the guess.
    await api.paOwnerSettings().then(setRecord, () => setRecord(cur));
    throw e;
  }
}

/** `cutex/personalAssistant/ownerSettingsChanged` on the settings host: read the record again. */
export function onOwnerSettingsChanged(hostId: string, device: DeviceStore): void {
  if (hostId !== SETTINGS_HOST || !ownerSettingsHostReady()) return;
  void hostApi(SETTINGS_HOST).paOwnerSettings().then((rec) => { if (rec.initialized) device.drop(); setRecord(rec); }, () => {});
}

/** For tests. */
export function resetOwnerSettings(): void {
  record = null;
  listeners.clear();
}

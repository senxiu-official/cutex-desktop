// @vitest-environment jsdom
// 默认助理 kept in cutex (r302 `personal-assistants-owner-settings-v1`, Alice v3 2026-11-28): the one-time migration of
// the device value (uninitialised → upload at revision 0 and drop; already initialised → drop without upload; 409 → read
// again; settings host offline or older → nothing asked, the device value stays), the change event read again, the
// capability gate, an explicit null kept, and a stale save retried once at the fresh revision.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PaOwnerSettings, PaOwnerSettingsSaveInput } from "../src/shared/personalAssistantsPhase1";

const calls: { method: string; args: unknown[] }[] = [];
let server: PaOwnerSettings;
let hostState: { connected: boolean; features: string[] };
let conflictOnce = false;
vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/lib/hostLists", () => ({
  hostApi: () => ({
    paOwnerSettings: () => (calls.push({ method: "get", args: [] }), Promise.resolve(structuredClone(server))),
    paOwnerSettingsSave: (body: PaOwnerSettingsSaveInput) => {
      calls.push({ method: "patch", args: [body] });
      if (conflictOnce || body.expectedRevision !== server.revision) {
        conflictOnce = false;
        server = { ...server, revision: server.revision + 1, initialized: true };
        return Promise.reject(new Error("revision_conflict: stale revision"));
      }
      server = { revision: server.revision + 1, initialized: true, defaultAssistant: body.defaultAssistant, updatedAt: "2026-11-28T00:00:00Z" };
      return Promise.resolve(structuredClone(server));
    },
  }),
  // Only the settings host (the local daemon) is connected in these tests; other hosts pair through usePa's list.
  hostDataNow: (hostId: string) =>
    hostId !== "local"
      ? undefined
      : hostState.connected
      ? { daemon: { kind: "connected", instanceId: "inst-local" }, features: new Set(hostState.features) }
      : { daemon: { kind: "offline" }, features: new Set() },
}));

import { LOCAL_HOST_ID } from "../src/shared/hosts";
import { PA_OWNER_SETTINGS_FEATURE } from "../src/shared/personalAssistantsPhase1";
import { usePa } from "../src/renderer/src/lib/personalAssistantStore";
import { ownerSettings, resetOwnerSettings } from "../src/renderer/src/modules/personal-assistants/ownerSettings";
import {
  adoptFirstAssistant,
  defaultAssistantChanged,
  getDefaultAssistant,
  resetDefaultAssistantCache,
  setDefaultAssistant,
  syncDefaultAssistant,
} from "../src/renderer/src/modules/personal-assistants/defaultAssistant";

const KEY = "cutex-desktop.personal-assistants.default";
const uninit = (): PaOwnerSettings => ({ revision: 0, initialized: false, defaultAssistant: null, updatedAt: null });
const device = () => JSON.parse(localStorage.getItem(KEY) ?? "null") as unknown;
const patches = () => calls.filter((c) => c.method === "patch").map((c) => c.args[0] as PaOwnerSettingsSaveInput);
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  calls.length = 0;
  conflictOnce = false;
  server = uninit();
  hostState = { connected: true, features: [PA_OWNER_SETTINGS_FEATURE] };
  localStorage.clear();
  resetOwnerSettings();
  resetDefaultAssistantCache();
  usePa.setState({ byHost: { [LOCAL_HOST_ID]: { instanceId: "inst-local" }, remote: { instanceId: "inst-remote" } } } as never);
});
afterEach(() => {
  localStorage.clear();
});

describe("default assistant migration into cutex", () => {
  it("uploads the device value into an uninitialised record at revision 0, then drops it", async () => {
    localStorage.setItem(KEY, JSON.stringify({ hostId: "remote", assistantId: "pa-2" }));
    await syncDefaultAssistant();
    expect(patches()).toEqual([expect.objectContaining({ expectedRevision: 0, defaultAssistant: { instanceId: "inst-remote", assistantId: "pa-2" } })]);
    expect(device()).toBeNull();
    expect(ownerSettings()).toMatchObject({ revision: 1, initialized: true });
    expect(getDefaultAssistant()).toEqual({ hostId: "remote", assistantId: "pa-2" });
  });

  it("drops the device value without uploading when the record is already initialised", async () => {
    server = { revision: 4, initialized: true, defaultAssistant: { instanceId: "inst-local", assistantId: "pa-1" }, updatedAt: null };
    localStorage.setItem(KEY, JSON.stringify({ hostId: "remote", assistantId: "pa-2" }));
    await syncDefaultAssistant();
    expect(patches()).toEqual([]);
    expect(device()).toBeNull();
    expect(getDefaultAssistant()).toEqual({ hostId: LOCAL_HOST_ID, assistantId: "pa-1" });
  });

  it("reads again on a 409 and keeps cutex's value", async () => {
    conflictOnce = true;
    localStorage.setItem(KEY, JSON.stringify({ hostId: "remote", assistantId: "pa-2" }));
    await syncDefaultAssistant();
    expect(calls.map((c) => c.method)).toEqual(["get", "patch", "get"]);
    expect(device()).toBeNull();
    expect(ownerSettings()).toMatchObject({ revision: 1, initialized: true, defaultAssistant: null });
  });

  it("keeps the device value while the settings host is offline", async () => {
    hostState = { connected: false, features: [] };
    localStorage.setItem(KEY, JSON.stringify({ hostId: "remote", assistantId: "pa-2" }));
    await syncDefaultAssistant();
    expect(calls).toEqual([]);
    expect(device()).toEqual({ hostId: "remote", assistantId: "pa-2" });
    expect(getDefaultAssistant()).toEqual({ hostId: "remote", assistantId: "pa-2" });
  });

  it("keeps the device value on an older host (no capability) and writes there", async () => {
    hostState = { connected: true, features: [] };
    localStorage.setItem(KEY, JSON.stringify({ hostId: "remote", assistantId: "pa-2" }));
    await syncDefaultAssistant();
    expect(calls).toEqual([]);
    setDefaultAssistant({ hostId: LOCAL_HOST_ID, assistantId: "pa-1" });
    expect(calls).toEqual([]);
    expect(device()).toEqual({ hostId: LOCAL_HOST_ID, assistantId: "pa-1" });
  });

  it("waits while the device value's host is not known yet, and migrates later", async () => {
    localStorage.setItem(KEY, JSON.stringify({ hostId: "mac", assistantId: "pa-9" }));
    await syncDefaultAssistant();
    expect(patches()).toEqual([]);
    expect(device()).toEqual({ hostId: "mac", assistantId: "pa-9" });
    usePa.setState({ byHost: { ...usePa.getState().byHost, mac: { instanceId: "inst-mac" } } } as never);
    await syncDefaultAssistant();
    expect(patches()).toEqual([expect.objectContaining({ expectedRevision: 0, defaultAssistant: { instanceId: "inst-mac", assistantId: "pa-9" } })]);
    expect(device()).toBeNull();
  });
});

describe("default assistant in cutex after migration", () => {
  it("reads the record again on ownerSettingsChanged from the settings host only", async () => {
    await syncDefaultAssistant();
    expect(getDefaultAssistant()).toBeNull();
    server = { revision: 2, initialized: true, defaultAssistant: { instanceId: "inst-remote", assistantId: "pa-2" }, updatedAt: null };
    defaultAssistantChanged("remote");
    await flush();
    expect(getDefaultAssistant()).toBeNull();
    defaultAssistantChanged(LOCAL_HOST_ID);
    await flush();
    expect(getDefaultAssistant()).toEqual({ hostId: "remote", assistantId: "pa-2" });
  });

  it("keeps an explicit null: the first assistant created does not replace it", async () => {
    server = { revision: 3, initialized: true, defaultAssistant: null, updatedAt: null };
    await syncDefaultAssistant();
    adoptFirstAssistant({ hostId: LOCAL_HOST_ID, assistantId: "pa-1" });
    await flush();
    expect(patches()).toEqual([]);
    expect(getDefaultAssistant()).toBeNull();
  });

  it("the first assistant becomes the default in an uninitialised record", async () => {
    await syncDefaultAssistant();
    adoptFirstAssistant({ hostId: LOCAL_HOST_ID, assistantId: "pa-1" });
    await flush();
    expect(patches()).toEqual([expect.objectContaining({ expectedRevision: 0, defaultAssistant: { instanceId: "inst-local", assistantId: "pa-1" } })]);
    expect(device()).toBeNull();
  });

  it("a stale save reads again and applies the choice once more at the fresh revision", async () => {
    server = { revision: 1, initialized: true, defaultAssistant: null, updatedAt: null };
    await syncDefaultAssistant();
    server = { ...server, revision: 5 };
    setDefaultAssistant({ hostId: "remote", assistantId: "pa-2" });
    expect(getDefaultAssistant()).toEqual({ hostId: "remote", assistantId: "pa-2" });
    await flush();
    await flush();
    expect(patches().map((p) => p.expectedRevision)).toEqual([1, 6]);
    expect(ownerSettings()).toMatchObject({ revision: 7, defaultAssistant: { instanceId: "inst-remote", assistantId: "pa-2" } });
    expect(device()).toBeNull();
  });
});

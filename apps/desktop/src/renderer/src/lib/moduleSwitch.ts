// A module's on / off switch for core code that only follows it (e.g. 本周期提醒 beside a quota window follows module
// quota-alerts): the started module host's own state, re-read when its statuses change. Before the host starts — or
// where it is not started at all (a component rendered alone in a test, a desk window) — the module's default stands.
// Never throws and never starts the host; modules use modules/react useModuleEnabled.
import { useSyncExternalStore } from "react";
import * as app from "../modules/app";
import type { ModuleId } from "../modules/types";

type Host = NonNullable<ReturnType<typeof app.startedAppModules>>;

/** The started host, or null (also when modules/app is replaced by a test double without it). */
function startedHost(): Host | null {
  try {
    return typeof app.startedAppModules === "function" ? app.startedAppModules() : null;
  } catch {
    return null;
  }
}

const noSubscribe = () => () => {};

/** Whether module `id` is on: the host's switch when it has started, else `fallback` (the module's default). */
export function useModuleSwitch(id: ModuleId, fallback: boolean): boolean {
  const host = startedHost();
  const read = () => {
    try {
      return host ? host.isEnabled(id) : fallback;
    } catch {
      return fallback;
    }
  };
  return useSyncExternalStore(host ? host.subscribe : noSubscribe, read, read);
}

// Whether the Shelf instance a component renders in is on screen (owner 2026-12-06, 服务 performance): an instance kept
// mounted while hidden (后台页面保留, lib/keepAlivePolicy) reads false, so it can stop its clocks and timers. Outside a
// Shelf instance (a page in the main column, tests) it is true.
import { createContext, useContext } from "react";

export const InstanceShownContext = createContext(true);

export function useInstanceShown(): boolean {
  return useContext(InstanceShownContext);
}

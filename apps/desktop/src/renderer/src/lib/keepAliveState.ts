// 后台页面保留 now (lib/keepAlivePolicy): main's signals (this machine's memory, pressure with hysteresis, 离开;
// main/keepAliveSignals.ts) and the policy the owner's setting resolves to. Read by the browser view cache and the Shelf
// instance layer; both re-plan when it changes. Started on first use; without a bridge (the preview) memory is unknown
// (自动 = 标准), no pressure, never away. Non-component file.
import { create } from "zustand";
import { bridge } from "../bridge";
import type { KeepAliveSignals } from "../../../shared/keepAlive";
import { resolveKeepPolicy, type KeepPolicy, type KeepTier } from "./keepAlivePolicy";
import { getUiPrefs, subscribeUiPrefs } from "./prefs";

export interface KeepAliveNow {
  signals: KeepAliveSignals | null;
  tier: KeepTier;
  policy: KeepPolicy;
}

function resolve(signals: KeepAliveSignals | null): KeepAliveNow {
  const prefs = getUiPrefs();
  return { signals, ...resolveKeepPolicy(prefs.keepAliveTier, signals?.totalMB, prefs.keepAliveCustom) };
}

// The tier's defaults until first use reads the setting (importing this file reads no preference).
export const useKeepAlive = create<KeepAliveNow>(() => ({ signals: null, ...resolveKeepPolicy("auto", undefined, {}) }));

let started = false;
function start(): void {
  if (started) return;
  started = true;
  useKeepAlive.setState(resolve(useKeepAlive.getState().signals));
  subscribeUiPrefs(() => {
    const next = resolve(useKeepAlive.getState().signals);
    const was = useKeepAlive.getState();
    if (next.tier !== was.tier || JSON.stringify(next.policy) !== JSON.stringify(was.policy)) useKeepAlive.setState(next);
  });
  const adopt = (signals: KeepAliveSignals) => useKeepAlive.setState(resolve(signals));
  bridge?.on?.("keepAliveSignals", adopt);
  void bridge?.shell?.keepAliveSignals?.().then((s) => { if (s && !useKeepAlive.getState().signals) adopt(s); }).catch(() => {});
}

/** The policy in force (starts listening on first use). */
export function keepAliveNow(): KeepAliveNow {
  start();
  return useKeepAlive.getState();
}

/** Called after the policy or the signals change; returns the unsubscribe. */
export function onKeepAliveChange(listener: () => void): () => void {
  start();
  return useKeepAlive.subscribe(listener);
}

/** Tests only. */
export const keepAliveTesting = {
  set(signals: KeepAliveSignals | null): void { useKeepAlive.setState(resolve(signals)); },
  refresh(): void { useKeepAlive.setState(resolve(useKeepAlive.getState().signals)); },
};

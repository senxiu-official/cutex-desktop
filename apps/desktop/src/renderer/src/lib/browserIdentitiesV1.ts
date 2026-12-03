// r308 (contract §B5): whether this desktop and a host speak `browser-identities-v1` (main's `settings().identitiesV1`).
// When they do, agents open tabs in identities they may use directly, so the claim card, the 自开页面审批 setting and
// a personal assistant's BrowserClaim rule are hidden; an older host keeps them. Read once per host and epoch, cached;
// a main or host without the field reads false (today's UI). Core lib: the approvals, browser and personal-assistants
// modules all ask it.
import { useEffect } from "react";
import { create } from "zustand";
import { bridge } from "../bridge";
import { hostEpoch } from "../../../shared/hosts";
import { useApp } from "../store";

const useV1 = create<{ byHost: Record<string, { epoch: string; v1: boolean }> }>(() => ({ byHost: {} }));
const reading = new Set<string>();

/** The dev preview (no browser bridge) can show the r308 look with `?browserIdentitiesV1`. */
const previewV1 = (): boolean => import.meta.env.DEV && !bridge.browser && typeof location !== "undefined" && new URLSearchParams(location.search).has("browserIdentitiesV1");

/** Feeds the cache from a `settings()` read already made elsewhere (Settings → 浏览器). */
export function noteBrowserIdentitiesV1(hostId: string, epoch: string, v1: boolean): void {
  useV1.setState((s) => ({ byHost: { ...s.byHost, [hostId]: { epoch, v1 } } }));
}

export function useBrowserIdentitiesV1(hostId: string | null | undefined): boolean {
  const epoch = useApp((s) => (hostId && s.hosts ? hostEpoch(s.hosts, hostId) : null));
  const known = useV1((s) => (hostId ? s.byHost[hostId] : undefined));
  const fresh = !!known && known.epoch === epoch;
  useEffect(() => {
    const browser = bridge.browser;
    if (!hostId || !epoch || fresh || typeof browser?.forHost !== "function") return;
    const key = `${hostId}\0${epoch}`;
    if (reading.has(key)) return;
    reading.add(key);
    void Promise.resolve().then(() => browser.forHost(hostId).settings())
      .then((s) => noteBrowserIdentitiesV1(hostId, epoch, s.identitiesV1 === true), () => {})
      .finally(() => reading.delete(key));
  }, [hostId, epoch, fresh]);
  return previewV1() || (fresh && known!.v1);
}

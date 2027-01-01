import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { STORAGE_CATEGORIES_FEATURE, STORAGE_CLEANUP_FEATURE } from "../../../../shared/storageCleanup";
import { apiFor, bridge } from "../../bridge";
import { hostAccessNow, useHostAccess } from "../../lib/hostAccess";
import { hostData } from "../../lib/hostScope";
import { captureHostAction, onHostReset } from "../../lib/hostSwitch";
import { useTargetFeatures, useTargetHostId } from "../../lib/targetHost";
import { useHostData } from "../../lib/useHostScope";
import { useApp } from "../../store";
import { CleanupController } from "./cleanupController";
import { cleanupPending } from "./cleanupPending";
import { canCleanup } from "./cleanupAccess";
/**
 * One controller a host (长列表 batch 1): the card and its sub-pages (the candidates to tick, the records) read the same
 * preview and records; it starts with the first of them on screen and stops with the last. A host reset drops it, and
 * one made for a connection that has since been replaced (while no view was open to hear the reset) is not used again:
 * its reads and writes are fenced to the old connection (review 4157ce3b3 P2-2).
 */
const shared = new Map<string, { controller: CleanupController; users: number; live(): boolean }>();
export function useCleanup() {
  const hostId = useTargetHostId(); const features = useTargetFeatures(); const access = useHostAccess(hostId);
  const supported = features.has(STORAGE_CLEANUP_FEATURE);
  const categories = features.has(STORAGE_CATEGORIES_FEATURE);
  const connected = useHostData(hostId)?.daemon.kind === "connected";
  const allowed = canCleanup(access, features, !!connected);
  const [connectionEpoch, reset] = useState(0);
  const entry = useMemo(() => {
    const known = shared.get(hostId);
    if (known?.live()) return known;
    if (known) { known.controller.stop(); shared.delete(hostId); }
    const live = captureHostAction(hostId);
    const made = { users: 0, live, controller: new CleanupController(apiFor(hostId), () => {
      const data = hostData(useApp.getState(), hostId); const current = hostAccessNow(hostId);
      return live() && !!data && canCleanup(current, data.features, data.daemon.kind === "connected");
    }, cleanupPending(hostId)) };
    shared.set(hostId, made);
    return made;
  }, [hostId, connectionEpoch]); // eslint-disable-line react-hooks/exhaustive-deps -- connectionEpoch: a new one after a reset
  const controller = entry.controller;
  const data = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => onHostReset((id) => { if (id === hostId) { controller.stop(); if (shared.get(hostId) === entry) shared.delete(hostId); reset((n) => n + 1); } }), [hostId, controller, entry]);
  useEffect(() => { if (!supported || !connected) return; if (entry.users++ === 0) controller.start(); void controller.loadHistory(); return () => { if (--entry.users === 0) controller.stop(); }; }, [controller, entry, connected, supported]);
  const unavailable = !categories && (data.preview?.action === "native-cache" || data.preview?.action === "history-reverts");
  useEffect(() => {
    if (!allowed || unavailable || (!categories && data.measuring)) controller.clearPreview();
  }, [allowed, controller, unavailable, categories, data.measuring]);
  useEffect(() => {
    if (!supported || !connected) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = bridge.on("hostEvent", ({ hostId: from, envelope }) => {
      if (from !== hostId || envelope.cutex?.method !== "cutex/storage/cleanupChanged" || timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        void controller.loadHistory();
        const run = controller.getSnapshot().run;
        if (run) void controller.loadRun(run.runId);
      }, 150);
    });
    return () => { off(); clearTimeout(timer); };
  }, [controller, hostId, supported, connected]);
  const running = data.run?.state === "running" || data.history.some((run) => run.state === "running");
  useEffect(() => { if (!running || !connected || !supported) return; const timer = window.setInterval(() => { const run = controller.getSnapshot().run; if (run?.state === "running") void controller.loadRun(run.runId); else void controller.loadHistory(); }, 2000); return () => window.clearInterval(timer); }, [running, connected, supported, controller]);
  return { ...data, preview: unavailable ? null : data.preview, controller, allowed, supported, connected, hostId, categories };
}

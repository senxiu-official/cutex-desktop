// The app's freeze evidence (lib/freezeReport): records go to errors.jsonl through the shell bridge, with what was on
// screen (the main view, the conversations shown, whether the window was coming back: lib/resumeGate). Its own file:
// lib/freezeReport stays free of the bridge and the store (tests drive it with stand-ins).
import { bridge } from "../bridge";
import { useApp } from "../store";
import { installFreezeReport } from "./freezeReport";
import { resuming } from "./resumeGate";
import { workLedger } from "./workLedger";
import { commitsIn } from "./commitCounter";

export function startFreezeReport(): () => void {
  // Store publishes, counted (audit FR-01: publishes and React commits per freeze window; no state is read).
  const offPublish = useApp.subscribe(() => workLedger.count("publish", performance.now()));
  // The page clock to epoch ms: the preload's event timing keeps epoch buckets (shared/eventTiming).
  const epoch = (t: number) => Date.now() - (performance.now() - t);
  const stop = installFreezeReport({
    write: (record) => {
      void Promise.resolve(bridge.shell?.logError({ kind: "reported", message: JSON.stringify(record) })).catch(() => {});
    },
    screen: () => {
      const s = useApp.getState();
      const view = s.view as { kind: string; page?: string };
      const shown = Object.values(s.views ?? {}).filter((v) => v.visible);
      return {
        view: view.kind === "page" && view.page ? `page:${view.page}` : view.kind,
        conversations: shown.length,
        resuming: resuming(),
      };
    },
    work: (start, end) => workLedger.between(start, end),
    events: (start, end) => bridge.eventTiming?.summary(epoch(start), epoch(end)) ?? null,
    counts: (start, end) => ({ publish: workLedger.countsBetween(start, end).publish ?? 0, commit: commitsIn(start, end) }),
    onWindowState: (listener) => bridge?.on?.("windowState", listener),
    onPower: (listener) => bridge?.on?.("powerState", listener),
  });
  return () => {
    offPublish();
    stop();
  };
}

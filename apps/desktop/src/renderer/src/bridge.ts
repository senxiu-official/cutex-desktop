import { readAgentDiagnostic } from "../../shared/agentDiagnostics";
import { captureDebugError, useDebug } from "./lib/debugState";
import type { DaemonApi, PreloadBridge } from "../../shared/ipc";
import { installMockBridge } from "./dev/mockBridge";

declare global {
  interface Window {
    cutex: PreloadBridge;
    __cutexDebugFlush?: () => Promise<void>;
    /** Set when the canned-data preview runs (modules/notifications/methods: it never alerts the OS). */
    __cutexMockBridge?: true;
  }
}

// Inside Electron the preload provides window.cutex. In a plain browser (vite dev server preview)
// fall back to canned data so the UI can be developed and screenshotted without a daemon.
if (!window.cutex && import.meta.env.DEV) {
  // The canned-data preview (also when a QA harness loads it in a bare Electron window): it never alerts the OS.
  window.__cutexMockBridge = true;
  installMockBridge();
}

export const bridge = window.cutex;
/** Electron wraps errors thrown in main as "Error invoking remote method '…': Error: <message>";
 *  keep only <message> (main has already logged the full error, see main/errorLog.ts). */
export function cleanIpcMessage(message: string): string {
  return message.replace(/^Error invoking remote method '[^']+': (?:[A-Za-z]*Error: )?/, "");
}

// The proxy target is an empty object, not the bridge's api: contextBridge exposes read-only,
// non-configurable properties, and a Proxy must return those unchanged (the wrapper would throw).
function cleaned<T extends object>(source: () => T): T {
  return new Proxy({} as T, {
    get(_target, key) {
      const target = source();
      const value = Reflect.get(target, key) as unknown;
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        const result = Promise.resolve((value as (...a: unknown[]) => unknown).apply(target, args));
        const observed = useDebug.getState().state.enabled ? result.then(value => {
          const refusal = value && typeof value === "object" ? (value as { error?: unknown }).error : null;
          if (refusal) captureDebugError(refusal, `api.${String(key)}`);
          return value;
        }) : result;
        return observed.catch((error: unknown) => {
          captureDebugError(error, `api.${String(key)}`);
          if (error instanceof Error) {
            const diagnostic = readAgentDiagnostic(cleanIpcMessage(error.message));
            if (diagnostic) throw Object.assign(new Error(diagnostic.code + ": " + (diagnostic.stage ?? diagnostic.step ?? "")), { diagnostic });
          }
          if (!useDebug.getState().state.enabled && error instanceof Error && error.message.startsWith("Error invoking remote method")) error.message = cleanIpcMessage(error.message);
          throw error;
        });
      };
    },
  });
}

/** Calls to the focus host (the host the app shows; multi-host RFC §6.2). */
export const api: typeof bridge.api = cleaned(() => bridge.api);

const hostApis = new Map<string, DaemonApi>();
/**
 * Daemon calls bound to one host's current connection (background work of a connected host outside
 * the scope: counts, notifications). Without a per-host bridge (older preload): the focus host's api.
 */
export function apiFor(hostId: string): DaemonApi {
  let hostApi = hostApis.get(hostId);
  if (!hostApi) {
    hostApi = cleaned<DaemonApi>(() => bridge.apiFor?.(hostId) ?? bridge.api);
    hostApis.set(hostId, hostApi);
  }
  return hostApi;
}

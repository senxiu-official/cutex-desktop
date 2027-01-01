// Crash resilience (owner 2026-12-12: a heavy service page took the whole desktop down several times, leaving no trace).
// All tabs and the app window share one GPU process; Chromium ends the whole app on its 6th crash ("GPU process isn't
// usable. Goodbye.", no log, no crash report). Main turns that limit off, keeps Chromium's per-domain 3D API blocking
// (a page that resets the GPU loses WebGL; never app.disableDomainBlockingFor3DAPIs), writes every process loss and
// hang to errors.jsonl, and reloads the app window after a renderer crash, at most twice a minute, then shows a small
// recovery page with a 重新载入 button.
import { isTraditionalLocale } from "../shared/locales";

export const GPU_CRASH_LIMIT_SWITCH = "disable-gpu-process-crash-limit";

/** Before app ready: a crashing GPU process restarts as often as it has to instead of ending the app. */
export function applyCrashSwitches(commandLine: { appendSwitch(name: string, value?: string): void }): void {
  commandLine.appendSwitch(GPU_CRASH_LIMIT_SWITCH);
}

export type CrashSourceKind = "app-window" | "app-page" | "service" | "web" | "local" | "other";
export interface CrashSource { kind: CrashSourceKind; type?: string; slug?: string; host?: string }

/** Where a renderer was: the app window, a service (by slug), a web page (by host), never the path or query. */
export function crashSource(input: { url: string; type?: string; appWindow?: boolean; appUrl?: (url: string) => boolean }): CrashSource {
  const type = input.type || undefined;
  if (input.appWindow) return { kind: "app-window", type };
  if (input.appUrl?.(input.url)) return { kind: "app-page", type };
  let url: URL;
  try { url = new URL(input.url); } catch { return { kind: "other", type }; }
  if (url.hostname.endsWith(".svc.localhost")) return { kind: "service", type, slug: url.hostname.slice(0, -".svc.localhost".length) };
  if (url.protocol === "http:" || url.protocol === "https:") {
    return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname) || url.hostname.endsWith(".localhost")
      ? { kind: "local", type, host: url.hostname } : { kind: "web", type, host: url.hostname };
  }
  return { kind: "other", type, ...(url.protocol ? { host: url.protocol.replace(/:$/, "") } : {}) };
}

export interface GoneDetails { type?: string; reason: string; exitCode: number; serviceName?: string; name?: string }
type LogRecord = { source: string; method?: string; message: string; [key: string]: unknown };

const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 12;

/**
 * One errors.jsonl line per process loss / hang, each numbered (errorLog skips identical lines within a minute), at most
 * 12 a minute per kind; the next line written says how many were dropped.
 */
export class CrashLog {
  private readonly counts = new Map<string, number>();
  private readonly windows = new Map<string, { start: number; written: number; dropped: number }>();
  constructor(private readonly log: (record: LogRecord) => void, private readonly now: () => number = Date.now) {}

  /** app `child-process-gone`: GPU, utility, network service, … processes. */
  childGone(details: GoneDetails): void {
    const type = details.type || "unknown";
    this.write(`child-${type}`, "child-process-gone", `${type} process gone: ${details.reason} (exit ${details.exitCode})`, {
      processType: type, reason: details.reason, exitCode: details.exitCode,
      ...(details.serviceName ? { serviceName: details.serviceName } : {}), ...(details.name ? { name: details.name } : {}),
    });
  }

  /** app `render-process-gone`: the app window, a desk, a browser tab… */
  rendererGone(source: CrashSource, details: GoneDetails): void {
    this.write(`renderer-${source.kind}`, "render-process-gone", `${source.kind} renderer gone: ${details.reason} (exit ${details.exitCode})`, {
      ...sourceFields(source), reason: details.reason, exitCode: details.exitCode,
    });
  }

  hang(source: CrashSource, state: "unresponsive" | "responsive"): void {
    this.write(`${state}-${source.kind}`, state, `${source.kind} ${state}`, sourceFields(source));
  }

  /** The app window's recovery after a crash: reloaded, or held on the recovery page. */
  recovery(action: RecoveryAction, reason: string): void {
    this.write("recovery", "app-window-recovery", action === "reload" ? `app window reloaded after ${reason}` : `app window held on the recovery page after ${reason}`, { action, reason });
  }

  private write(kind: string, method: string, message: string, fields: Record<string, unknown>): void {
    const now = this.now();
    let window = this.windows.get(kind);
    if (!window || now - window.start >= RATE_WINDOW_MS) {
      const dropped = window?.dropped ?? 0;
      window = { start: now, written: 0, dropped };
      this.windows.set(kind, window);
    }
    const seq = (this.counts.get(kind) ?? 0) + 1;
    this.counts.set(kind, seq);
    if (window.written >= RATE_MAX) { window.dropped++; return; }
    window.written++;
    const dropped = window.dropped;
    window.dropped = 0;
    this.log({ source: "crash", method, message: `#${seq} ${message}`, seq, ...fields, ...(dropped ? { dropped } : {}) });
  }
}

function sourceFields(source: CrashSource): Record<string, unknown> {
  return { origin: source.kind, ...(source.type ? { contentsType: source.type } : {}), ...(source.slug ? { slug: source.slug } : {}), ...(source.host ? { host: source.host } : {}) };
}

export type RecoveryAction = "reload" | "hold";

/** The app window's crash reloads: at most `max` in `windowMs`; past that the recovery page holds until the owner reloads. */
export class RendererRecovery {
  private times: number[] = [];
  constructor(private readonly now: () => number = Date.now, private readonly max = 2, private readonly windowMs = 60_000) {}
  next(): RecoveryAction {
    const now = this.now();
    this.times = this.times.filter((time) => now - time < this.windowMs);
    if (this.times.length >= this.max) return "hold";
    this.times.push(now);
    return "reload";
  }
  /** The owner's 重新载入 on the recovery page: a fresh start. */
  reset(): void { this.times = []; }
}

/** The recovery page's button navigates here; main cancels that navigation and reloads the app (nothing is fetched). */
export const RECOVERY_RELOAD_URL = "https://reload.cutex-desktop.invalid/";

const REASON_WORDS: Record<string, { zh: string; tw: string; en: string }> = {
  crashed: { zh: "界面进程崩溃了", tw: "介面程序當機了", en: "the interface process crashed" },
  oom: { zh: "界面进程内存不足", tw: "介面程序記憶體不足", en: "the interface process ran out of memory" },
  killed: { zh: "界面进程被结束了", tw: "介面程序被結束了", en: "the interface process was ended" },
  "abnormal-exit": { zh: "界面进程异常退出", tw: "介面程序異常結束", en: "the interface process exited abnormally" },
  "launch-failed": { zh: "界面进程无法启动", tw: "介面程序無法啟動", en: "the interface process could not start" },
};

/** The recovery page (a data: URL: no script, no network) in the owner's language. */
export function recoveryPageUrl(locale: string | undefined, reason: string, count: number): string {
  const lang = isTraditionalLocale(locale) || locale === "zh-Hant-CN" ? "tw" : locale?.startsWith("zh") ? "zh" : "en";
  const words = REASON_WORDS[reason];
  const why = words ? words[lang] : lang === "en" ? `the interface process stopped (${reason})` : lang === "tw" ? `介面程序停止了（${reason}）` : `界面进程停止了（${reason}）`;
  const text = lang === "en"
    ? { title: "The window stopped", body: `${capitalize(why)} ${count} times within a minute, so it was not reloaded automatically again. Agents and the backend keep running. Details are in the error log (Settings → Updates & diagnostics → Error log).`, button: "Reload" }
    : lang === "tw"
      ? { title: "視窗已停止", body: `一分鐘內${why} ${count} 次，因此不再自動重新載入。後端仍在運作。詳細資訊記在錯誤記錄（設定 → 更新與診斷 → 錯誤記錄）。`, button: "重新載入" }
      : { title: "窗口已停止", body: `一分钟内${why} ${count} 次，因此不再自动重新载入。智能体和后端仍在运行。详细信息记在错误日志（设置 → 更新与诊断 → 错误日志）。`, button: "重新载入" };
  const html = `<!doctype html><html lang="${lang === "en" ? "en" : lang === "tw" ? "zh-Hant" : "zh-CN"}"><head><meta charset="utf-8">`
    + `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${escape(text.title)}</title>`
    + `<style>html,body{height:100%;margin:0}body{display:flex;align-items:center;justify-content:center;font:14px/1.6 system-ui,sans-serif;background:#f6f6f7;color:#222}`
    + `@media (prefers-color-scheme:dark){body{background:#1c1c1f;color:#e6e6e6}}main{max-width:440px;padding:24px}h1{font-size:18px;margin:0 0 8px}`
    + `a{display:inline-block;margin-top:16px;padding:6px 16px;border-radius:6px;background:#3b6fd8;color:#fff;text-decoration:none}</style></head>`
    + `<body><main><h1>${escape(text.title)}</h1><p>${escape(text.body)}</p><a href="${RECOVERY_RELOAD_URL}">${escape(text.button)}</a></main></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function capitalize(text: string): string { return text.charAt(0).toUpperCase() + text.slice(1); }
function escape(text: string): string { return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!); }

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { app, crashReporter } from "electron";
import { appendErrorSync } from "./errorLog";

// Error messages can contain page content, URL credentials or request data.
function stackFrames(error: Error): string | undefined {
  return error.stack?.split("\n")
    .slice(1)
    .filter(line => /^\s+at /.test(line))
    .slice(0, 12)
    .map(line => line.replace(/https?:\/\/[^\s)]+/gi, "<redacted URL>").slice(0, 512))
    .join("\n") || undefined;
}

export function installMainExitDiagnostics(): void {
  function record(kind: string, message: string, error: unknown, fields: Record<string, unknown> = {}) {
    let stack: string | undefined;
    try {
      stack = error instanceof Error ? stackFrames(error) : undefined;
    } catch {
      // A thrown Error may have a custom stack getter.
    }
    appendErrorSync({ source: "main-exit", kind, message, pid: process.pid, stack, ...fields });
  }

  app.on("window-all-closed", () => record("window-all-closed", "All desktop windows closed", new Error()));
  app.on("before-quit", () => record("before-quit", "Desktop quit requested", new Error()));
  app.on("will-quit", () => record("will-quit", "Desktop quit in progress", new Error()));
  app.on("quit", (_event, exitCode) => record("quit", "Electron is quitting", new Error(), { exitCode }));
  process.on("exit", exitCode => record("exit", "Node process is exiting", new Error(), { exitCode }));
  process.on("uncaughtExceptionMonitor", (error, origin) => {
    record("uncaught-exception", "Uncaught exception in desktop main", error, {
      origin,
      errorType: error instanceof TypeError ? "TypeError" : error instanceof RangeError ? "RangeError"
        : error instanceof Error ? "Error" : typeof error,
    });
  });

  try {
    const dumps = join(app.getPath("userData"), "Crashpad");
    mkdirSync(dumps, { recursive: true, mode: 0o700 });
    app.setPath("crashDumps", dumps);
    crashReporter.start({ uploadToServer: false });
  } catch (error) {
    record("crash-reporter-start-failed", "Could not initialize local crash reporting", error);
  }
}

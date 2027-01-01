import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";

const electron = vi.hoisted(() => ({
  app: { on: vi.fn(), getPath: vi.fn(), setPath: vi.fn(), getVersion: () => "fixture-version" },
  crashReporter: { start: vi.fn() },
}));
vi.mock("electron", () => electron);

import { installMainExitDiagnostics } from "../src/main/mainExitDiagnostics";

it("writes exit steps synchronously and observes exceptions without handling them", () => {
  const dir = mkdtempSync(join(tmpdir(), "cutex-exit-test-"));
  const events = new EventEmitter();
  electron.app.on.mockImplementation(events.on.bind(events));
  electron.app.getPath.mockReturnValue(dir);
  const previousMonitors = process.listeners("uncaughtExceptionMonitor");
  const previousExits = process.listeners("exit");
  const exceptionHandlers = process.listeners("uncaughtException");
  try {
    installMainExitDiagnostics();
    expect(electron.app.setPath).toHaveBeenCalledWith("crashDumps", join(dir, "Crashpad"));
    expect(electron.crashReporter.start).toHaveBeenCalledWith({ uploadToServer: false });
    expect(process.listeners("uncaughtException")).toEqual(exceptionHandlers);
    const monitor = process.listeners("uncaughtExceptionMonitor").find(fn => !previousMonitors.includes(fn))!;
    const exit = process.listeners("exit").find(fn => !previousExits.includes(fn))!;
    const error = new TypeError("sensitive exception message");
    error.stack += "\n    at https://user:password@example.test/?token=private";
    monitor(error, "unhandledRejection");
    events.emit("window-all-closed");
    events.emit("before-quit");
    events.emit("will-quit");
    events.emit("will-quit"); // A deferred quit can enter this phase again.
    events.emit("quit", {}, 7);
    exit(7);
    const log = readFileSync(join(dir, "logs", "errors.jsonl"), "utf8");
    const rows = log.trim().split("\n").map(line => JSON.parse(line));
    expect(rows.map(row => row.kind)).toEqual([
      "uncaught-exception", "window-all-closed", "before-quit", "will-quit", "will-quit", "quit", "exit",
    ]);
    expect(rows.every(row => row.pid === process.pid && row.version === "fixture-version")).toBe(true);
    expect(rows[0]).toMatchObject({ errorType: "TypeError", origin: "unhandledRejection" });
    expect(rows[0].stack).toContain("    at ");
    expect(rows.at(-2)).toMatchObject({ exitCode: 7 });
    expect(rows.at(-1)).toMatchObject({ exitCode: 7 });
    expect(log).not.toMatch(/sensitive exception message|user:password|token=private/);
  } finally {
    for (const fn of process.listeners("uncaughtExceptionMonitor")) {
      if (!previousMonitors.includes(fn)) process.off("uncaughtExceptionMonitor", fn);
    }
    for (const fn of process.listeners("exit")) {
      if (!previousExits.includes(fn)) process.off("exit", fn);
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";

it.runIf(process.platform === "linux")("launches the predecessor when the target exits before Electron startup", async () => {
  const root = mkdtempSync(join(tmpdir(), "update-launch-"));
  try {
    const journal = join(root, "pending.json");
    const target = join(root, "new executable");
    const previous = join(root, "old executable");
    const trace = join(root, "boot");
    const id = "operation-id";
    writeFileSync(journal, JSON.stringify({ phase: "launching", id }));
    writeFileSync(target, "#!/bin/sh\nprintf 'target\n' >> \"$1\"\nexit 73\n", { mode: 0o700 });
    writeFileSync(previous, "#!/bin/sh\nif [ \"$ELECTRON_RUN_AS_NODE\" = 1 ]; then exec \"$UPDATE_TEST_NODE\" \"$@\"; fi\nprintf 'previous\n' >> \"$1\"\n", { mode: 0o700 });
    const module = new URL("../src/main/updateLaunchGuard.ts", import.meta.url).href;
    const launch = { journal, target, previous, id, args: [trace] };
    execFileSync(process.execPath, ["--input-type=module", "-e", `
      const { startUpdateLaunchGuard } = await import(${JSON.stringify(module)});
      await startUpdateLaunchGuard(${JSON.stringify(launch)});
      process.exit(0);
    `], { env: { ...process.env, UPDATE_TEST_NODE: process.execPath }, timeout: 8000 });
    await vi.waitFor(() => expect(existsSync(trace) && readFileSync(trace, "utf8")).toBe("target\nprevious\n"), { timeout: 3000 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

import { spawn } from "node:child_process";

/** Run the old executable in Node mode so a new binary that exits before Electron is ready can be recovered. */
const guardSource = String.raw`
const { spawn } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { journal, id, target, previous, args } = JSON.parse(process.argv[1]);
delete process.env.ELECTRON_RUN_AS_NODE;
const options = { detached: true, stdio: "ignore", windowsHide: true };
function phase() {
  try {
    const update = JSON.parse(readFileSync(journal, "utf8"));
    return update.id === id ? update.phase : null;
  } catch {
    return null;
  }
}
process.once("disconnect", () => {
  if (phase() !== "launching") return;
  let recovering = false;
  function recover() {
    if (recovering || !["launching", "starting", "rollback"].includes(phase())) return;
    recovering = true;
    const child = spawn(previous, args, options);
    child.once("error", () => { process.exitCode = 1; });
    child.unref();
  }
  const child = spawn(target, args, options);
  child.once("error", recover);
  child.once("exit", recover);
  // Stop monitoring once this update is confirmed or its own rollback has taken over.
  const timer = setInterval(() => {
    if (["launching", "starting", "rollback"].includes(phase())) return;
    child.unref();
    clearInterval(timer);
  }, 500);
  timer.unref();
});
process.send("ready");
`;

export interface GuardedLaunch {
  journal: string;
  id: string;
  target: string;
  previous: string;
  args: string[];
}

/** The helper waits for the old process and its single-instance lock to go away before spawning. */
export async function startUpdateLaunchGuard(launch: GuardedLaunch): Promise<void> {
  const child = spawn(launch.previous, ["-e", guardSource, JSON.stringify(launch)], {
    detached: true,
    stdio: ["ignore", "ignore", "ignore", "ipc"],
    windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("the update launch monitor did not start"));
    }, 5000);
    const fail = (error: Error) => {
      clearTimeout(timer);
      reject(error);
    };
    child.once("error", fail);
    child.once("exit", () => fail(new Error("the update launch monitor exited before it was ready")));
    child.once("message", (message) => {
      if (message !== "ready") return;
      clearTimeout(timer);
      child.unref();
      child.channel?.unref();
      resolve();
    });
  });
}

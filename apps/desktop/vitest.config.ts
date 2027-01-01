// The desktop test run. Three groups, one after the other:
// - "unit": everything else, in parallel (one worker per core);
// - "processes": the few files that start many real processes (git, pwsh, node builds). On Windows, starting a
//   process under the full parallel run took 1–3 s instead of ~20 ms (updaterChannel starts ~230 git processes),
//   so these crossed even their own 30–60 s budgets and left children holding their temp folders. They run after
//   the parallel group, a few at a time, where they take about as long as alone.
import { configDefaults, defineConfig } from "vitest/config";

// - "file-io": real archive extraction, loopback requests, and multi-MiB copies with
//   integrity checks can exhaust 5 s when the unit workers compete for disk and CPU.
//   Keep real filesystem and retry coverage, including longer per-test budgets.
const FILE_IO = [
  "test/portraitCollections.test.ts",
  "test/remoteCopies.test.ts",
  "test/remoteCopyTransport.test.ts",
  "test/remoteCopyBinary.test.ts",
  "test/remoteCopyRaw.test.ts",
];

const PROCESSES = [
  "test/updaterChannel.test.ts",
  "test/ownerProvenance.test.ts",
  "test/moduleAuthorEndToEnd.test.ts",
  "test/migrateStatusPrefs.test.ts",
];

export default defineConfig({
  test: {
    setupFiles: ["./test/setup.ts"],
    projects: [
      { extends: true, test: { name: "unit", exclude: [...configDefaults.exclude, ...PROCESSES, ...FILE_IO] } },
      { extends: true, test: { name: "processes", include: PROCESSES, sequence: { groupOrder: 1 }, maxWorkers: 4 } },
      { extends: true, test: { name: "file-io", include: FILE_IO, sequence: { groupOrder: 2 }, maxWorkers: 3, testTimeout: 10_000 } },
    ],
  },
});

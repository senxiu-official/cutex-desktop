// The 构筑 write guard catches the ways around it found in review 3d28c779c (P2-4): each change below is made to a copy
// of the module's code (the real files are not touched) and must be reported by the check named with it.
import { describe, expect, it } from "vitest";
import { fenceGuard, readModule, type GuardProblems } from "./workModesFenceGuard";

type Mutate = (s: Record<string, string>) => void;
const replace = (file: string, from: string, to: string): Mutate => (s) => {
  if (!s[file]!.includes(from)) throw new Error(`mutation does not apply: ${from}`);
  s[file] = s[file]!.replace(from, to);
};
const append = (file: string, code: string): Mutate => (s) => { s[file] += `\n${code}`; };

const MUTATIONS: [string, keyof GuardProblems, Mutate][] = [
  ["another bridge call in store.ts", "bridge", append("store.ts", "export function addRoute(hostId: string, projectId: string, c: Command) { return hostApi(hostId).workModesChange(projectId, c); }")],
  ["send overrides the command with the latest head", "bridge", replace("store.ts", "workModesChange(projectId, command)", "workModesChange(projectId, { ...command, ...fenceOf(headOf(hostId, projectId)!) })")],
  ["the latest head through a helper", "send", (s) => { replace("store.ts", "...opts.fence, actionId:", "...opts.fence, ...current(hostId, projectId), actionId:")(s); append("store.ts", "function current(h: string, p: string) { return fenceOf(headOf(h, p)!); }")(s); }],
  ["撤销 takes the roster after capture", "fields", replace("switching.ts", "const now = headOf(hostId, projectId);", "const now = headOf(hostId, projectId); if (now) left.expectedRoster = now.roster;")],
  ["a null Director term becomes 0", "fields", replace("fence.ts", "expectedDirectorEpoch: head.directorEpoch", "expectedDirectorEpoch: head.directorEpoch ?? 0")],
  ["a replay with a new action id", "send", replace("store.ts", "u.command, u.intent", "{ ...u.command, actionId: newActionId() }, u.intent")],
  ["change through an alias", "writes", append("store.ts", "const sendDraft = change; export function extraSave(h: string, p: string) { return sendDraft(h, p, \"disable\", { fence: fenceOf(headOf(h, p)!) }); }")],
  ["(control) 撤销 fenced with the latest head", "writes", replace("switching.ts", "undo, { fence: left }", "undo, { fence: fenceOf(headOf(hostId, projectId)!) }")],
  ["(control) an extra write", "writes", append("switching.ts", "export function other(h: string, p: string) { return change(h, p, \"disable\", { fence: fenceOf(headOf(h, p)!) }); }")],
  ["a namespace import of the store", "writes", append("Head.tsx", "import * as s from \"./store\"; export const x = () => s.change(\"h\", \"p\", \"disable\", { fence: s.fenceOf(s.headOf(\"h\", \"p\")!) });")],
  ["a write exported under another name", "writes", append("store.ts", "export { change as write };")],
  ["Object.assign onto a captured fence", "fields", replace("switching.ts", "const now = headOf(hostId, projectId);", "const now = headOf(hostId, projectId); Object.assign(left, now ? fenceOf(now) : {});")],
];

describe("the 构筑 write guard catches ways around it", () => {
  it("the module as it is passes", async () => {
    const p = await fenceGuard(readModule());
    expect(Object.values(p).flat()).toEqual([]);
  });
  it.each(MUTATIONS)("%s → %s", async (_, check, mutate) => {
    const s = readModule();
    mutate(s);
    const p = await fenceGuard(s);
    expect(p[check].length).toBeGreaterThan(0);
  });
});

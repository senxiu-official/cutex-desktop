// 构筑 write guard (reviews 8dfcf4e2b, 3d28c779c): every write carries the whole precondition it captured
// (modules/work-modes/fence.ts) and none takes the latest head when it is sent. The checks read the module as a syntax
// tree (test/workModesFenceGuard.ts says what each one holds); test/workModesFenceMutations.test.ts shows they catch
// known ways around them, and test/workModesFenceSent.test.ts checks what a bridge double actually receives.
import { beforeAll, describe, expect, it } from "vitest";
import { fenceGuard, readModule, type GuardProblems } from "./workModesFenceGuard";

const sources = readModule();

/** Each write call: listed in test/workModesFenceGuard.ts (WRITES), with the function it is in and the fence it passes. */
describe("构筑 writes carry the precondition they captured", () => {
  let problems: GuardProblems;
  beforeAll(async () => { problems = await fenceGuard(sources); });

  it("one bridge write in the module: store.send passes its command argument unchanged", () => expect(problems.bridge).toEqual([]));
  it("send is called only by change (the captured fence, a new action id) and by replayChange (the stored command)", () => expect(problems.send).toEqual([]));
  it("every write is a direct call listed with the function it is in and the fence it passes; no alias or re-export", () => expect(problems.writes).toEqual([]));
  it("nothing assigns, deletes or builds a fence field except fence.ts's fenceOf and afterOwnWrite, whose bodies are fixed", () => expect(problems.fields).toEqual([]));
  it("a fence is captured where the list says, and kept as captured", () => expect(problems.capture).toEqual([]));
});

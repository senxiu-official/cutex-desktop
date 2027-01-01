import { expect, it, vi } from "vitest";
import { basicsKey, historyKey, runOnce } from "../src/renderer/src/lib/actionProgress";
import { codeAndMessage, errorDetail } from "../src/renderer/src/lib/codeAndMessage";

it("keeps the claim across phases without blocking a different project, host or operation", async () => {
  const key = basicsKey("a", "b");
  let finish!: () => void;
  const save = runOnce(key, "info.saving", async advance => {
    advance("projects.refreshingBasics");
    await new Promise<void>(resolve => { finish = resolve; });
  });
  const action = vi.fn(async () => {});
  try {
    await runOnce(key, "info.saving", action);
    expect(action).not.toHaveBeenCalled();
    await runOnce(basicsKey("other", "b"), "info.saving", action);
    await runOnce(basicsKey("a", "other"), "info.saving", action);
    await runOnce(historyKey("a", "b"), "reply.reverting", action);
    expect(action).toHaveBeenCalledTimes(3);
  } finally { finish(); await save; }
  await runOnce(key, "info.saving", action);
  expect(action).toHaveBeenCalledTimes(4);
});

it("collapses only repeated leading codes and preserves unknown codes and distinct details", () => {
  expect(errorDetail(Error("conflict: conflict: unknown_reason"))).toBe("conflict: unknown_reason");
  expect(codeAndMessage({ code: "new_code", message: "new_code: new_code: text: text: ok" })).toBe("new_code: text: text: ok");
  expect(errorDetail("one: two: two: x")).toBe("one: two: two: x");
});

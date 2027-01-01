// UI audit P1-12: 本机提醒's test buttons say why they cannot run (ReasonButton) — permission first, then support,
// then the owner's own switch; null when the test can run.
import { expect, it } from "vitest";
import { deviceTestReason } from "../src/renderer/src/modules/notifications/testReason";
import { readFileSync } from "node:fs";

const t = (key: string) => key;
it("names the first thing in the way", () => {
  expect(deviceTestReason(t, "needsPermission", true)).toBe("notifications.device.testReason.permission");
  expect(deviceTestReason(t, "unsupported", false)).toBe("notifications.device.testReason.unsupported");
  expect(deviceTestReason(t, "ok", true)).toBe("notifications.device.testReason.off");
  expect(deviceTestReason(t, "ok", false)).toBeNull();
});
it("the page's test buttons are ReasonButtons fed by it (no plain disabled)", () => {
  const src = readFileSync(new URL("../src/renderer/src/modules/notifications/NotificationsPage.tsx", import.meta.url), "utf8");
  expect(src).toMatch(/<ReasonButton key=\{item\.id\}[^>]*reason=\{reason\}/);
  expect(src).not.toMatch(/<Button key=\{item\.id\} disabled=/);
});

// cutex delete-keeps-recovery-copy (audit 2B): the agent delete confirmations mention the recovery copy only when the
// host has the flag and every agent being deleted is a Claude agent (lib/deleteRecoveryCopy).
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => ({}) }, featuresOf: () => new Set<string>() }));
const { keepsRecoveryCopy, DELETE_KEEPS_RECOVERY_COPY_FEATURE } = await import("../src/renderer/src/lib/deleteRecoveryCopy");

const claude = { native: { schema: { protocol: "claude-app-server-subset" } } };
const codex = { native: { schema: { protocol: "codex-app-server" } } };
const kimi = { native: { schema: { protocol: "kimi-acp-subset" } }, runtime: { backend: "kimi" }, launchBinding: { runtime: "kimi" } };
const withFlag = new Set(["session-delete", DELETE_KEEPS_RECOVERY_COPY_FEATURE]);
const without = new Set(["session-delete"]);

describe("keepsRecoveryCopy", () => {
  it("needs the host flag", () => {
    expect(keepsRecoveryCopy("h", [claude], without)).toBe(false);
    expect(keepsRecoveryCopy("h", [claude], withFlag)).toBe(true);
    // Read from the store when no features are passed (the mock host has none).
    expect(keepsRecoveryCopy("h", [claude])).toBe(false);
  });
  it("covers Claude agents only; other runtimes and unknown agents stay neutral", () => {
    expect(keepsRecoveryCopy("h", [codex], withFlag)).toBe(false);
    expect(keepsRecoveryCopy("h", [kimi], withFlag)).toBe(false);
    expect(keepsRecoveryCopy("h", [null], withFlag)).toBe(false);
    expect(keepsRecoveryCopy("h", [], withFlag)).toBe(false);
  });
  it("a bulk delete mentions it only when every agent is a Claude agent", () => {
    expect(keepsRecoveryCopy("h", [claude, claude], withFlag)).toBe(true);
    expect(keepsRecoveryCopy("h", [claude, codex], withFlag)).toBe(false);
    expect(keepsRecoveryCopy("h", [claude, null], withFlag)).toBe(false);
  });
});

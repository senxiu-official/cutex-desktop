import { describe, expect, it } from "vitest";
import { DEFAULT_WAKE_CHAIN_LIMIT, readWakeChainLimit, wakeChainLimitDefault } from "../src/renderer/src/lib/wakeChainLimit";

describe("agentBus.wakeChainLimit", () => {
  it("reads a number, null (不限) or unknown", () => {
    expect(readWakeChainLimit({ agentBus: { wakeBusyWaitSecs: 120, wakeChainLimit: 7 } })).toBe(7);
    expect(readWakeChainLimit({ agentBus: { wakeChainLimit: null } })).toBeNull();
    expect(readWakeChainLimit({ agentBus: { wakeBusyWaitSecs: 120 } })).toBeUndefined();
    expect(readWakeChainLimit({})).toBeUndefined();
    expect(readWakeChainLimit({ agentBus: { wakeChainLimit: 2.5 } })).toBeUndefined();
  });
  it("default: cutex's, else 5", () => {
    expect(wakeChainLimitDefault({ agentBusDefault: { wakeChainLimit: 8 } })).toBe(8);
    expect(wakeChainLimitDefault({ agentBusDefault: { wakeBusyWaitSecs: 120 } })).toBe(DEFAULT_WAKE_CHAIN_LIMIT);
    expect(wakeChainLimitDefault(null)).toBe(5);
  });
});

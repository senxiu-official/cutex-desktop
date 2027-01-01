// Modules start once the focus host's capabilities are known, when the focus host is unreachable,
// or after CAPABILITIES_WAIT_MS — never without them and again with them (browser device registered twice).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
const backing = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => backing.get(k) ?? null,
  setItem: (k: string, v: string) => void backing.set(k, v),
  removeItem: (k: string) => void backing.delete(k),
});

const { useApp } = await import("../src/renderer/src/store");
const { capabilitiesGate, focusSettled, CAPABILITIES_WAIT_MS } = await import("../src/renderer/src/modules/app");

const initial = useApp.getState();
let released: ReturnType<typeof vi.fn<() => void>>;
function watch(gate: Promise<void>) { released = vi.fn<() => void>(); void gate.then(() => released()); }
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

beforeEach(() => {
  vi.useFakeTimers();
  useApp.setState({ featuresKnown: false, daemon: { kind: "connecting", baseUrl: "" } });
});
afterEach(() => {
  vi.useRealTimers();
  useApp.setState({ featuresKnown: initial.featuresKnown, daemon: initial.daemon });
});

describe("module start waits for the focus host's capabilities", () => {
  it("waits 3 s by default", () => { expect(CAPABILITIES_WAIT_MS).toBe(3000); });

  it("releases when capabilities become known", async () => {
    watch(capabilitiesGate());
    await flush();
    expect(released).not.toHaveBeenCalled();
    useApp.setState({ features: new Set(["browser"]), featuresKnown: true });
    await flush();
    expect(released).toHaveBeenCalledOnce();
  });

  it("releases when the focus host is unreachable or errored (offline host)", async () => {
    for (const kind of ["unreachable", "error"] as const) {
      useApp.setState({ featuresKnown: false, daemon: { kind: "connecting", baseUrl: "" } });
      watch(capabilitiesGate());
      await flush();
      expect(released).not.toHaveBeenCalled();
      useApp.setState({ daemon: { kind, baseUrl: "", ...(kind === "error" ? { message: "x" } : {}) } as never });
      await flush();
      expect(released).toHaveBeenCalledOnce();
    }
  });

  it("falls back to starting as before when capabilities do not arrive in time", async () => {
    watch(capabilitiesGate());
    await vi.advanceTimersByTimeAsync(CAPABILITIES_WAIT_MS - 1);
    expect(released).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(released).toHaveBeenCalledOnce();
  });

  it("does not wait when the host is already settled", async () => {
    useApp.setState({ featuresKnown: true });
    watch(capabilitiesGate());
    await flush();
    expect(released).toHaveBeenCalledOnce();
    expect(focusSettled({ featuresKnown: false, daemon: { kind: "connected", baseUrl: "" } as never })).toBe(false);
  });
});

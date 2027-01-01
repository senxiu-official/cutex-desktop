import { describe, expect, it } from "vitest";
import { adaptRuntimes, selectedRuntime } from "../src/shared/runtimes";

describe("adaptRuntimes (GET /v2/runtimes, assumed shape)", () => {
  it("normalises entries, keeps cutex's version order and sorts agents by name", () => {
    const view = adaptRuntimes({
      hostId: "h",
      native: [
        { release: "r48", version: "0.160.0-r48", agents: [{ cutexSessionId: "cutex.b", name: "Zed" }, { cutexSessionId: "cutex.a", name: "Amy" }] },
        { release: "r50", version: "0.160.0-r50", selected: true, agentCount: 5, agents: [{ cutexSessionId: "cutex.c" }] },
        { release: "r9" },
      ],
      claude: [{ release: "claude-r4" }, { release: "claude-r5", selected: true }],
    })!;
    expect(view.native.map((r) => r.release)).toEqual(["r48", "r50", "r9"]);
    expect(view.native[1]).toMatchObject({ selected: true, agentCount: 5, agents: [{ id: "cutex.c", name: "cutex.c" }] });
    expect(view.native[0]!.agents.map((a) => a.name)).toEqual(["Amy", "Zed"]);
    expect(view.native[0]!.agentCount).toBe(2);
    expect(view.claude.map((r) => r.release)).toEqual(["claude-r4", "claude-r5"]);
    expect(view.native[2]).toMatchObject({ version: null, sha256Prefix: null, path: null, selected: false, missing: false, agentCount: 0, agents: [] });
    expect(selectedRuntime(view.claude)?.release).toBe("claude-r5");
    expect(view.claude.map((r) => r.release)).toEqual(["claude-r4", "claude-r5"]);
  });

  it("keeps only host-reported managed telemetry codes, never infers from a version", () => {
    const native = [{ release: "r86", version: "0.177.3-r86", selected: true }];
    expect(adaptRuntimes({ native })?.managedTelemetry).toBeUndefined();
    expect(adaptRuntimes({ native, managedTelemetry: {
      native: "off", claude: "unknown", antigravity: "unknown", kimi: "unknown", dsh: "unknown",
    } })?.managedTelemetry).toEqual({
      native: "off", claude: "unknown", antigravity: "unknown", kimi: "unknown", dsh: "unknown",
    });
    expect(adaptRuntimes({ managedTelemetry: { native: true, claude: "anonymous", other: "off" } })?.managedTelemetry).toEqual({});
  });

  it("passes verificationPending only when cutex sends it as true", () => {
    const view = adaptRuntimes({ native: [{ release: "a", verificationPending: true }, { release: "b", verificationPending: false }, { release: "c", verificationPending: "yes" } as never, { release: "d" }] })!;
    expect(view.native.map((r) => r.verificationPending)).toEqual([true, undefined, undefined, undefined]);
    expect("verificationPending" in view.native[3]!).toBe(false);
  });
  it("drops malformed entries / agents and tolerates missing lists", () => {
    const view = adaptRuntimes({ native: [null, { version: "x" }, { release: "r50", agents: [null, { name: "no id" }], agentCount: -1 }] })!;
    expect(view.native).toEqual([{ release: "r50", version: null, sha256Prefix: null, path: null, selected: false, missing: false, agentCount: 0, agents: [] }]);
    expect(view.claude).toEqual([]);
    expect(adaptRuntimes(null)).toBeNull();
    expect(adaptRuntimes("nope")).toBeNull();
    expect(selectedRuntime([])).toBeNull();
  });
});

it("preserves SHA-only native entries without registry version metadata", () => {
  const view = adaptRuntimes({native: [
    {release: "sha256-abc123def456", sha256Prefix: "abc123def456", selected: true},
    {release: "r52", version: "0.160.0-r52.4", sha256Prefix: "def456abc123"},
    {release: "malformed-sha", sha256Prefix: 123},
  ]})!;
  expect(selectedRuntime(view.native)).toMatchObject({version: null, sha256Prefix: "abc123def456"});
  expect(view.native.find(r => r.release === "r52")).toMatchObject({version: "0.160.0-r52.4", sha256Prefix: "def456abc123"});
  expect(view.native.find(r => r.release === "malformed-sha")?.sha256Prefix).toBeNull();
  expect(adaptRuntimes({})).toEqual({native: [], claude: []});
});

// cutex r309 `claude-runtime-display-version`: a Claude entry's display version is the version it shows; CLI / SDK kept.
describe("Claude display versions", () => {
  it("adapt into version (+ cli / sdk); an older host keeps the release only", () => {
    const view = adaptRuntimes({ claude: [
      { release: "claude-r64", displayVersion: "2.1.331-r64", cliVersion: "2.1.331", sdkVersion: "0.2.188", selected: true },
      { release: "claude-r63", displayVersion: "2.1.330-r63" },
      { release: "claude-r40" },
      { release: "claude-r39", displayVersion: "  " },
    ] })!;
    expect(view.claude.map((r) => [r.release, r.version, r.cliVersion, r.sdkVersion])).toEqual([
      ["claude-r64", "2.1.331-r64", "2.1.331", "0.2.188"],
      ["claude-r63", "2.1.330-r63", undefined, undefined],
      ["claude-r40", null, undefined, undefined],
      ["claude-r39", null, undefined, undefined],
    ]);
  });
});

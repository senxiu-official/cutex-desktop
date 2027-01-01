import { describe, expect, it } from "vitest";
import { parseDelegationHeader } from "../src/renderer/src/lib/delegationHeaders";

describe("delegation system lines on bus messages", () => {
  it("reads a revision through the timeline's parser, without its header or footer", () => {
    const text = "[delegation delegation-98bbd6 · revision v2] from agent chief-open-exilium-2\n只改图例。\n(This revises the delegation you are handling.)";
    expect(parseDelegationHeader(text)).toEqual({ kind: "revision", askRef: "delegation-98bbd6", revision: "v2", supersedes: null, text: "只改图例。" });
    expect(parseDelegationHeader("[delegation d · revision v3 (supersedes v2)] from agent a\nx")).toMatchObject({ revision: "v3", supersedes: "v2" });
    // The current ending (asks/revisions.rs footer, handlers with ack).
    expect(parseDelegationHeader("[delegation delegation-98bbd6 · revision v2] from agent lead\nOnly the legend.\n(Confirm you applied it: delegation_progress(delegation=\"delegation-98bbd6\", ack=\"v2\", text=\"…\").)")).toMatchObject({ kind: "revision", text: "Only the legend." });
  });

  it("reads attempts and their continuations", () => {
    expect(parseDelegationHeader("[delegation delegation-1a2b · attempt 3] from agent lead\nDo it")).toEqual({ kind: "attempt", askRef: "delegation-1a2b", attempt: 3, text: "Do it" });
    expect(parseDelegationHeader("[delegation delegation-1a2b · attempt 2 · continue] from agent lead\nGo on")).toEqual({ kind: "continue", askRef: "delegation-1a2b", attempt: 2, text: "Go on" });
  });

  it("reads reminders and results batches", () => {
    expect(parseDelegationHeader("[delegation reminder] You are handling delegation-1a2b.")).toEqual({ kind: "reminder", askRef: null, text: "You are handling delegation-1a2b." });
    expect(parseDelegationHeader("[delegation results]\n- one")).toEqual({ kind: "results", askRef: null, text: "- one" });
  });

  it("keeps an unknown line as a short visible code, never the raw line or its sender", () => {
    expect(parseDelegationHeader("[delegation delegation-1a2b · handoff-check] from agent lead\nPush first.")).toEqual({ kind: "unknown", askRef: "delegation-1a2b", code: "handoff-check", text: "Push first." });
    expect(parseDelegationHeader("[delegation]")).toMatchObject({ kind: "unknown", askRef: null, code: "delegation", text: "" });
    const long = parseDelegationHeader(`[delegation ${"x".repeat(80)}]`);
    expect(long).toMatchObject({ kind: "unknown", askRef: null });
    expect(long!.kind === "unknown" && long!.code.length).toBe(40);
  });

  it("leaves other messages alone", () => {
    for (const text of ["hello", "see [delegation x · revision v2] from a", "[delegations] x"]) {
      const parsed = parseDelegationHeader(text);
      expect(parsed === null || parsed.kind === "unknown").toBe(true);
    }
    expect(parseDelegationHeader("hello")).toBeNull();
    expect(parseDelegationHeader("see [delegation x · revision v2] from a")).toBeNull();
  });
});

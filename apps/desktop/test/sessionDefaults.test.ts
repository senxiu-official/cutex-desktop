import { describe, expect, it } from "vitest";
import { checkDefaultsPatch } from "../src/shared/sessionDefaults";

describe("checkDefaultsPatch", () => {
  it("accepts only the Claude tool switches and memoryInjection", () => {
    expect(() => checkDefaultsPatch({ patch: { claudeAllowWrite: true } })).not.toThrow();
    expect(() => checkDefaultsPatch({ patch: { claudeAllowExec: false }, expectedRevision: 3 })).not.toThrow();
  });
  it("accepts a Kimi / DSH sandbox / approval pair from the composer's permission menu (known values only)", () => {
    expect(() => checkDefaultsPatch({ patch: { sandboxMode: "danger-full-access", approvalPolicy: "never" }, expectedRevision: 4 })).not.toThrow();
    expect(() => checkDefaultsPatch({ patch: { sandboxMode: "read-only" } })).not.toThrow();
    for (const patch of [
      { sandboxMode: "everything" },
      { sandboxMode: null },
      { approvalPolicy: "untrusted" },
      { approvalPolicy: true },
      { sandboxMode: "workspace-write", permissions: "full-access" },
    ]) expect(() => checkDefaultsPatch({ patch })).toThrow();
  });
  it("refuses other defaults, non-booleans and empty patches", () => {
    for (const params of [
      { patch: { sandbox: "danger-full-access" } },
      { patch: { claudeAllowWrite: true, permissions: "full-access" } },
      { patch: { claudeAllowWrite: "yes" } },
      { patch: {} },
      { patch: [] },
      {},
      { patch: { claudeAllowWrite: true }, other: 1 },
    ]) expect(() => checkDefaultsPatch(params as Record<string, unknown>)).toThrow();
  });
});

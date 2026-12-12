// The folder a session works in (owner 2026-12-06: blue-archive-local moved to D:, the desktop kept showing the C:
// registration path). cutex: managedCwd (trimmed, non-empty) else cwd. lib/sessionCwd, lib/workspace, lib/convHeader.
import { describe, expect, it } from "vitest";
import type { SessionResource } from "@cutex-desktop/protocol";
import type { SidebarSnapshot } from "../src/shared/ipc";
import { sessionCwd } from "../src/renderer/src/lib/sessionCwd";
import { rootFor, scopeFor } from "../src/renderer/src/lib/workspace";
import { convHeaderInfo } from "../src/renderer/src/lib/convHeader";

const RAW = "C:\\Users\\sam\\.cutex\\project-workspaces\\blue-archive-local";
const MOVED = "D:\\Projects\\blue-archive-local";

const session = (over: Partial<SessionResource> & { managedCwd?: unknown } = {}) =>
  ({ cutexSessionId: "s1", displayName: "S1", threadName: null, cwd: RAW, runtimeDefaults: null, lifecycle: "active", ...over }) as unknown as SessionResource;
const sidebar = (s: SessionResource, retired = false) => ({
  active: retired ? [] : [s], retired: retired ? [s] : [], hostRows: { s1: { id: "s1", name: "S1", kind: "agent", hostId: "h", profile: null, cwd: null, state: "", generation: 1, nativeId: null } },
  projects: { projects: [] },
}) as unknown as SidebarSnapshot;

describe("sessionCwd", () => {
  it("prefers the managed folder of an active view", () => {
    expect(sessionCwd(session({ runtimeDefaults: { managedCwd: MOVED } }))).toBe(MOVED);
    expect(sessionCwd(session({ runtimeDefaults: { managedCwd: `  ${MOVED} ` } }))).toBe(MOVED);
  });
  it("reads an archived view's top-level managedCwd", () => {
    expect(sessionCwd(session({ managedCwd: MOVED }))).toBe(MOVED);
  });
  it("falls back to the registration cwd: older hosts, null, empty or blank", () => {
    expect(sessionCwd(session())).toBe(RAW);
    expect(sessionCwd(session({ runtimeDefaults: { serviceTier: "fast" } }))).toBe(RAW);
    expect(sessionCwd(session({ runtimeDefaults: { managedCwd: null } }))).toBe(RAW);
    expect(sessionCwd(session({ runtimeDefaults: { managedCwd: "   " } }))).toBe(RAW);
    expect(sessionCwd(session({ runtimeDefaults: { managedCwd: 3 } }))).toBe(RAW);
    expect(sessionCwd(session({ cwd: null }))).toBeNull();
    expect(sessionCwd(session({ cwd: "" }))).toBeNull();
    expect(sessionCwd(null)).toBeNull();
  });
});

describe("the places that show or contain by it", () => {
  const moved = session({ runtimeDefaults: { managedCwd: MOVED } });
  it("workspace root (Explorer, file-link containment)", () => {
    expect(scopeFor(sidebar(moved), "s1")).toEqual({ kind: "session", id: "s1" });
    expect(rootFor(sidebar(moved), { kind: "session", id: "s1" })).toBe(MOVED);
    expect(rootFor(sidebar(session({ managedCwd: MOVED }), true), { kind: "session", id: "s1" })).toBe(MOVED);
    expect(rootFor(sidebar(session()), { kind: "session", id: "s1" })).toBe(RAW);
  });
  it("only managed folder (no registration cwd) still gives a session scope", () => {
    expect(scopeFor(sidebar(session({ cwd: null, runtimeDefaults: { managedCwd: MOVED } })), "s1")).toEqual({ kind: "session", id: "s1" });
  });
  it("conversation header location line", () => {
    expect(convHeaderInfo(sidebar(moved), "s1")?.cwd).toBe(MOVED);
    expect(convHeaderInfo(sidebar(session()), "s1")?.cwd).toBe(RAW);
  });
});

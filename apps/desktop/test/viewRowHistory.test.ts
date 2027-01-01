import { describe, expect, it, vi } from "vitest";
import { viewRow } from "../src/renderer/src/lib/viewHost";

vi.mock("../src/renderer/src/store", async () => import("../src/renderer/src/store/selectors"));
vi.mock("../src/renderer/src/lib/conversationScope", () => ({}));

describe("history row subscriptions", () => {
  it("shares the published active and retired arrays across repeated lookups", () => {
    let reads = 0;
    const rows = (prefix: string) => Array.from({ length: 80 }, (_, i) => ({
      get cutexSessionId() { reads++; return prefix + i; },
    }));
    const sidebar = { active: rows("a"), retired: rows("r") };
    const lookup = (id: string) => viewRow({ sidebar, byHost: {} } as never, "local", id);
    expect(lookup("r79")).toBe(sidebar.retired[79]);
    const first = reads;
    for (let i = 0; i < 300; i++) {
      expect(lookup("a79")).toBe(sidebar.active[79]);
      expect(lookup("missing")).toBeUndefined();
    }
    expect(reads).toBe(first);
    sidebar.retired = rows("replacement");
    expect(lookup("r79")).toBeUndefined();
    expect(lookup("replacement79")).toBe(sidebar.retired[79]);
  });

  it("keeps the first match, host before focus and active before retired", () => {
    const row = (cutexSessionId = "s") => ({ cutexSessionId });
    const sidebar = { active: [row(), row("fallback")], retired: [] };
    const remote = { active: [row(), row()], retired: [row(), row()] };
    const lookup = (id: string) => viewRow({ sidebar, byHost: { remote: { sidebar: remote } } } as never, "remote", id);
    expect(lookup("s")).toBe(remote.active[0]);
    remote.active = [];
    expect(lookup("s")).toBe(remote.retired[0]);
    expect(lookup("fallback")).toBe(sidebar.active[1]);
    expect(viewRow({ sidebar: null, byHost: {} } as never, "missing", "s")).toBeUndefined();
  });
});

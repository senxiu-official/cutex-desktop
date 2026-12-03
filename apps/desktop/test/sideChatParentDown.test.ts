// @vitest-environment jsdom
// The 「先唤起」 hint on 侧边对话 actions: only a parent known to be down (owner 2026-12-02).
import { describe, expect, it } from "vitest";
import { parentDown } from "../src/renderer/src/modules/side-chat/hooks";

const row = (status: string) => ({ runtime: { status } }) as unknown as Parameters<typeof parentDown>[0];
describe("parentDown", () => {
  it("busy (online) and starting are not offline; a row missing for a moment is unknown, not offline", () => {
    expect(parentDown(row("online"))).toBe(false);
    expect(parentDown(row("starting"))).toBe(false);
    expect(parentDown(undefined)).toBe(false);
  });
  it("offline and error are", () => {
    expect(parentDown(row("offline"))).toBe(true);
    expect(parentDown(row("error"))).toBe(true);
  });
});

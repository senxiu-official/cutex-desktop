// main/sharedReads: identical startup reads share one request; writes, events and reconnects drop them.
import { describe, expect, it, vi } from "vitest";
import { SharedReads, eventChangesSharedReads } from "../src/main/sharedReads";

describe("shared reads (desktop load study 2026-12-09)", () => {
  it("shares an in-flight read and a settled one inside the window", async () => {
    let now = 0;
    const reads = new SharedReads(1500, () => now);
    const read = vi.fn(async () => ({ n: read.mock.calls.length }));
    const [a, b] = await Promise.all([reads.get("settings", read), reads.get("settings", read)]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    now = 1499;
    await reads.get("settings", read);
    expect(read).toHaveBeenCalledTimes(1);
    now = 1500;
    expect(await reads.get("settings", read)).toEqual({ n: 2 });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("keys apart", async () => {
    const reads = new SharedReads();
    const read = vi.fn(async () => 1);
    await reads.get("approvals:pending", read);
    await reads.get("approvals:all", read);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("never shares a failure", async () => {
    const reads = new SharedReads();
    const read = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce("ok");
    await expect(reads.get("users", read)).rejects.toThrow("down");
    await expect(reads.get("users", read)).resolves.toBe("ok");
  });

  it("clear drops settled and in-flight reads; a read from before it is not kept", async () => {
    const reads = new SharedReads();
    let release!: (v: string) => void;
    const slow = vi.fn(() => new Promise<string>((r) => (release = r)));
    const first = reads.get("settings", slow);
    reads.clear();
    const fresh = vi.fn(async () => "after");
    expect(await reads.get("settings", fresh)).toBe("after");
    release("before");
    expect(await first).toBe("before");
    // The read from before the clear did not replace the fresh one.
    expect(await reads.get("settings", fresh)).toBe("after");
    expect(fresh).toHaveBeenCalledTimes(1);
  });

  it("a write through the connection's fetch clears them; reads do not", async () => {
    const reads = new SharedReads();
    const base = vi.fn(async () => new Response("{}"));
    const fetch = reads.clearingFetch(base as never);
    const read = vi.fn(async () => 1);
    await reads.get("settings", read);
    await fetch("http://h/v2/settings");
    await fetch("http://h/v2/settings", { method: "GET" });
    await reads.get("settings", read);
    expect(read).toHaveBeenCalledTimes(1);
    await fetch("http://h/v2/settings", { method: "PATCH", body: "{}" });
    await reads.get("settings", read);
    expect(read).toHaveBeenCalledTimes(2);
    expect(base).toHaveBeenCalledTimes(3);
  });

  it("this device's relay registration and presence do not clear them", async () => {
    const reads = new SharedReads();
    const fetch = reads.clearingFetch((async () => new Response("{}")) as never);
    const read = vi.fn(async () => 1);
    await reads.get("settings", read);
    await fetch("http://h/v2/browser/devices/register", { method: "POST", body: "{}" });
    await fetch(new Request("http://h/v2/clients/presence", { method: "POST", body: "{}" }));
    await reads.get("settings", read);
    expect(read).toHaveBeenCalledTimes(1);
    await fetch("http://h/v2/browser/devices/register/extra", { method: "POST", body: "{}" });
    await reads.get("settings", read);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("cutex host events clear them; agents' own traffic and session status do not", () => {
    expect(eventChangesSharedReads({ cutex: { method: "cutex/settings/changed" } })).toBe(true);
    expect(eventChangesSharedReads({ cutex: { method: "cutex/approvals/changed" } })).toBe(true);
    expect(eventChangesSharedReads({ cutex: { method: "cutex/session/backgroundWork/changed" } })).toBe(false);
    expect(eventChangesSharedReads({ cutex: null })).toBe(false);
    expect(eventChangesSharedReads({})).toBe(false);
  });
});

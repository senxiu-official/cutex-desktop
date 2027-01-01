// @vitest-environment jsdom
import { afterAll, expect, it, vi } from "vitest";
import "./rv183PeerStale.test";

const states: string[] = [];
const write = console.log.bind(console);
const log = vi.spyOn(console, "log").mockImplementation((message, ...extra) => {
  write(message, ...extra);
  if (typeof message === "string" && message.startsWith("RV183\n")) states.push(...message.trim().split("\n").slice(1));
});
afterAll(() => log.mockRestore());

it("keeps valid peer appearance through two heartbeats after its own directory reads", () => {
  expect(states).toEqual([
    "1 open (fetched 01:01:00, lastSeen 01:00:00): face=true cachedWarn=false fetchedOk=true",
    "2 ~1s later: peers/changed(state) + list reload: face=true cachedWarn=false fetchedOk=true",
    "3 owner presses reload (fetched 01:02:00): face=true cachedWarn=false fetchedOk=true",
    "4 ~1s later again: face=true cachedWarn=false fetchedOk=true",
  ]);
});

// delegation 727c85 (owner 2026-12-10): the band under the history reserved on re-open (lib/belowRoom), and the @ list's
// agents from the focus host's peer directory (lib/peerMentions).
import { beforeEach, describe, expect, it } from "vitest";
import { belowBandOf, MAX_ROOM_SHARE, openingRoom, rememberBelowBand, resetBelowBands } from "../src/renderer/src/lib/belowRoom";
import { isPeerMention, peerMentionCandidates, type PeerDirectory } from "../src/renderer/src/lib/peerMentions";
import { agentMentionInsert } from "@cutex-desktop/cutex-client/mentions";

describe("belowRoom", () => {
  beforeEach(() => resetBelowBands());

  it("opens with the difference when the band is shorter than it was left", () => {
    expect(openingRoom(335, 267, 557)).toBe(68);
    // 「接下来」 + a dock card left: 432 px; re-opened with neither yet.
    expect(openingRoom(432, 267, 513)).toBe(165);
  });

  it("no room when nothing is known, the band is not shorter, or only by a fraction of a pixel", () => {
    expect(openingRoom(null, 100, 600)).toBe(0);
    expect(openingRoom(200, 200, 600)).toBe(0);
    expect(openingRoom(200, 260, 600)).toBe(0);
    expect(openingRoom(200.4, 200, 600)).toBe(0);
  });

  it("never more than its share of the viewport", () => {
    expect(openingRoom(900, 100, 400)).toBe(Math.floor(400 * MAX_ROOM_SHARE));
  });

  it("remembers per conversation, rounded, ignoring bad values", () => {
    rememberBelowBand("h\na", 291.6);
    rememberBelowBand("h\nb", -5);
    rememberBelowBand("h\nc", Number.NaN);
    expect(belowBandOf("h\na")).toBe(292);
    expect(belowBandOf("h\nb")).toBeNull();
    expect(belowBandOf("h\nc")).toBeNull();
  });
});

const griffin = { cutexSessionId: "cutex.ag-griffin", name: "Griffin", short: "gr", status: "idle", runtime: "claude" };
const dirs: PeerDirectory[] = [
  { peerId: "inst-eva", label: "HOST-A", connectedHere: false, agents: [griffin, { cutexSessionId: "cutex.ag-archive", name: "Archive", short: "ar", status: "offline", runtime: "codex" }] },
  { peerId: "inst-sgp", label: "SGP", connectedHere: true, agents: [{ cutexSessionId: "cutex.ag-sgp", name: "Griffin", short: "g2", status: "idle", runtime: "codex" }] },
];

describe("peerMentionCandidates", () => {
  it("offers an agent of a host this desktop is not connected to, labelled with that host", () => {
    const [c, ...rest] = peerMentionCandidates(dirs, "grif");
    expect(rest).toEqual([]);
    expect(c).toMatchObject({ id: "cutex.ag-griffin", name: "Griffin", label: "Griffin@HOST-A", hostLabel: "HOST-A", presence: "online", sameProject: false });
    expect(isPeerMention(c!)).toBe(true);
    // Inserted as a link to that host (a reference: the conversation's host is another one).
    expect(agentMentionInsert(c!, "remote")).toBe("[@Griffin@HOST-A](cutex:agent/cutex.ag-griffin@HOST-A)");
  });

  it("skips connected instances and keeps separate candidates with the same session id", () => {
    const first = `ci-${"a".repeat(32)}`, second = `ci-${"b".repeat(32)}`;
    const [a, b] = peerMentionCandidates([
      { peerId: first, label: "East", connectedHere: false, agents: [griffin] },
      { peerId: second, label: "West", connectedHere: false, agents: [griffin] }, ...dirs.slice(1),
    ], "grif");
    expect([a?.hostInstanceId, b?.hostInstanceId]).toEqual([first, second]);
    expect(agentMentionInsert(a!, "local")).toBe(`[@Griffin@East](cutex:agent/cutex.ag-griffin@East/${first})`);
    expect(peerMentionCandidates(dirs, "").map(c => c.id)).toEqual(["cutex.ag-archive", "cutex.ag-griffin"]);
  });

  it("an offline agent says so; an unknown status is unknown", () => {
    expect(peerMentionCandidates(dirs, "archive")[0]?.presence).toBe("offline");
    const odd: PeerDirectory[] = [{ peerId: "p", label: "X", connectedHere: false, agents: [{ cutexSessionId: "cutex.ag-x", name: null, short: "xx", status: "starting", runtime: "codex" }] }];
    expect(peerMentionCandidates(odd, "xx")[0]).toMatchObject({ name: "xx", presence: "unknown" });
  });

  it("drops malformed ids", () => {
    const bad: PeerDirectory[] = [{ peerId: "p", label: "X", connectedHere: false, agents: [{ cutexSessionId: "a b", name: "Bad", short: "b", status: "idle", runtime: "codex" }] }];
    expect(peerMentionCandidates(bad, "bad")).toEqual([]);
  });
});

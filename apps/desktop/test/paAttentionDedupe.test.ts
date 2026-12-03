// 个人助理 requests in 需要你 counted once (owner 2026-11-29, cutex r305 personalAssistantsAttentionV1): a host that files
// them as 需要你 items of the assistant's agent shows one card per assistant (opening its 请求 tab), not the agent row
// plus the desktop's own card; the tray 通知中心, the status-row bell and the Shelf 需要你 all count `items`, so they agree.
// Older hosts (no feature) keep the agent items plus the store's cards.
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));

const { withAssistantAttention, assistantNeedItems, withAssistantNeeds, PA_REQUEST_NEED } = await import("../src/renderer/src/lib/assistantNeeds");
const { needItems } = await import("../src/renderer/src/lib/needItems");
const { hostKey } = await import("../src/renderer/src/lib/hostKeys");
const { readAttentionSnapshot } = await import("../src/shared/attention");
const { PA_ATTENTION_FEATURE } = await import("../src/shared/personalAssistants");

const HOST = "local";
const PA = "pa-life";
const SESSION = "kai";
const key = (n: number) => n.toString(16).padStart(64, "0");
const need = (kind: string, id: string, n: number, extra: Record<string, unknown> = {}) => ({ kind, id, title: "", at: `2026-11-29T0${n}:00:00Z`, itemKey: key(n), ...extra });
const paNeed = (id: string, n: number) => need(PA_REQUEST_NEED, id, n, { assistantId: PA });

const row = (id: string) => ({ id, key: hostKey(HOST, id), hostId: HOST, name: id, session: { cutexSessionId: id, runtime: { status: "online" } } });
const byHost = (requests: string[]) => ({
  [HOST]: {
    instanceId: "i", loadedAt: 1, loading: false, error: null, views: {}, moreRequests: {}, ticks: {}, sendsTemplates: false,
    assistants: [{ id: PA, sessionId: SESSION, config: { name: "生活助理" } }],
    requests: { [PA]: requests.map((id) => ({ id, state: "awaitingOwner" })) },
  },
}) as never;
const stateWith = (needs: ReturnType<typeof need>[]) => ({
  instanceId: "i", personKey: "owner", needsYouCount: needs.length ? 1 : 0,
  agents: new Map([[SESSION, { agentId: SESSION, unreadTurns: 0, latest: null, running: null, lastTurnStartedAt: null, needs }]]),
}) as never;

/** The list the view builds: the agents' items (host state when given) with the assistants' requests. */
function list(o: { capable: boolean; state: unknown; requests: string[]; localNeed?: unknown }) {
  const rows = [row(SESSION)];
  const signals = new Map([[hostKey(HOST, SESSION), "needsYou" as const]]);
  const needs = new Map(o.localNeed ? [[hostKey(HOST, SESSION), o.localNeed as never]] : []);
  const stateOf = () => o.state as never;
  const agentItems = needItems({ rows: rows as never, signals, needs, markOf: () => undefined, focus: HOST, dismissals: {}, stateOf });
  return withAssistantAttention({ agentItems, byHost: byHost(o.requests), hosts: [HOST], dismissals: {}, capable: () => o.capable, stateOf });
}

describe("cutex r305 host (personalAssistantsAttentionV1)", () => {
  it("names the feature and keeps the request's assistant from the attention snapshot", () => {
    expect(PA_ATTENTION_FEATURE).toBe("personal-assistants-attention-v1");
    const snap = readAttentionSnapshot({ instanceId: "i", personKey: "p", cursor: { streamId: "s", after: "1" }, agents: [{ agentId: SESSION, needs: [paNeed("req-1", 1)] }], unlistedNeeds: [], needsYouCount: 1 });
    expect(snap!.agents[0]!.needs[0]).toMatchObject({ kind: PA_REQUEST_NEED, id: "req-1", assistantId: PA });
  });

  it("two waiting requests are one card that opens the assistant, not the agent row as well", () => {
    const items = list({ capable: true, state: stateWith([paNeed("req-1", 1), paNeed("req-2", 2)]), requests: ["req-1", "req-2"] });
    expect(items).toHaveLength(1);
    const [card] = items;
    expect(card!.chip.id).toBe(`pa:${PA}`);
    expect(card!.chip.name).toBe("生活助理");
    expect(card!.chip.count).toBe(2);
    expect(card!.assistant).toEqual({ assistantId: PA, sessionId: SESSION });
    // × dismisses exactly the host's items of those requests (on every device).
    expect(card!.itemKeys).toEqual([key(1), key(2)]);
  });

  it("the agent keeps its own other needs; the requests stay on the card", () => {
    const items = list({ capable: true, state: stateWith([need("ownerApproval", "ap-1", 1), paNeed("req-1", 2)]), requests: ["req-1"] });
    expect(items.map((i) => i.chip.id)).toEqual([SESSION, `pa:${PA}`]);
    expect(items[0]!.need).toMatchObject({ count: 1, reasons: ["approval"] });
    expect(items[0]!.itemKeys).toEqual([key(1)]);
    expect(items[1]!.chip.count).toBe(1);
  });

  it("requests the person dismissed on another device show nowhere, whatever the 个人助理 store still lists", () => {
    expect(list({ capable: true, state: stateWith([]), requests: ["req-1"] })).toEqual([]);
  });

  it("without read state (device not bound yet): the store's card, and the agent only for something else of its own", () => {
    expect(list({ capable: true, state: null, requests: ["req-1"] }).map((i) => i.chip.id)).toEqual([`pa:${PA}`]);
    const own = { count: 1, reasons: ["approval"], askIds: [] };
    expect(list({ capable: true, state: null, requests: ["req-1"], localNeed: own }).map((i) => i.chip.id)).toEqual([SESSION, `pa:${PA}`]);
  });
});

describe("older host (no personalAssistantsAttentionV1)", () => {
  it("is unchanged: the agent items plus the store's card per assistant", () => {
    const state = stateWith([need("ownerApproval", "ap-1", 1)]);
    const items = list({ capable: false, state, requests: ["req-1", "req-2"] });
    const agentItems = needItems({ rows: [row(SESSION)] as never, signals: new Map([[hostKey(HOST, SESSION), "needsYou" as const]]), needs: new Map(), markOf: () => undefined, focus: HOST, dismissals: {}, stateOf: () => state });
    expect(items).toEqual(withAssistantNeeds(agentItems, assistantNeedItems(byHost(["req-1", "req-2"]), [HOST], {})));
    expect(items.map((i) => i.chip.id)).toEqual([SESSION, `pa:${PA}`]);
    expect(items[1]!.chip.count).toBe(2);
    expect(items[1]!.itemKeys).toBeUndefined();
  });
});

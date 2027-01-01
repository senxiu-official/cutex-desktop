import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PA_OWNER_VIEWS_FEATURE, PA_PARITY_DEFAULTS, type PaAssistant, type PaView } from "../src/shared/personalAssistants";
import { refreshAssistant, refreshHost, resetPaStore, updateAssistant, usePa } from "../src/renderer/src/lib/personalAssistantStore";

const api = vi.hoisted(() => ({ paList: vi.fn(), paGet: vi.fn(), paRequests: vi.fn(), paUpdate: vi.fn() }));
vi.mock("../src/renderer/src/lib/hostLists", () => ({
  hostApi: () => api,
  hostDataNow: () => ({ features: new Set([PA_OWNER_VIEWS_FEATURE]) }),
}));
vi.mock("../src/renderer/src/lib/paNames", () => ({ forgetPaAgents: () => {}, setPaAgents: () => {} }));

const host = "home";
const priorAssistant: PaAssistant = {
  id: "pa-1", revision: 1, enabled: true, sessionId: "pa-session", coordinationProjectId: "pa-home",
  config: { name: "Kai", profile: "claude", homeInstanceId: "inst-home", projectIds: [] },
  grants: { tier: "coordinator", operations: [], fullOwner: false },
  parity: { ...PA_PARITY_DEFAULTS, memoWrite: true },
};
const newerAssistant: PaAssistant = { ...priorAssistant, revision: 2, parity: { ...PA_PARITY_DEFAULTS } };
const view = (assistant: PaAssistant): PaView => ({
  assistant, availability: "ready", activeProfile: "claude", capabilities: {}, overlaps: [], moreOverlaps: false,
});
const requests = { items: [], nextCursor: null };

beforeEach(() => {
  api.paList.mockResolvedValue({
    homeInstanceId: priorAssistant.config.homeInstanceId, items: [priorAssistant],
    status: { [priorAssistant.id]: { availability: "ready", activeProfile: "claude" } }, nextCursor: null,
  });
  api.paGet.mockResolvedValue(view(priorAssistant));
  api.paUpdate.mockResolvedValue(view(newerAssistant));
});
afterEach(() => { resetPaStore(); vi.resetAllMocks(); });

it.each([
  ["list", () => refreshHost(host)],
  ["detail", () => refreshAssistant(host, priorAssistant.id)],
] as const)("preserves a saved revocation when an older %s read finishes later", async (_, read) => {
  let requestsStarted!: () => void;
  const readingRequests = new Promise<void>((resolve) => { requestsStarted = resolve; });
  let releaseRequests!: () => void;
  const waiting = new Promise<void>((resolve) => { releaseRequests = resolve; });
  api.paRequests.mockImplementation(async () => {
    requestsStarted();
    await waiting;
    return requests;
  });
  const pending = read();
  await readingRequests;
  await updateAssistant(host, priorAssistant, { kind: "parity", parity: { ...PA_PARITY_DEFAULTS } }, "revoke-memo");
  releaseRequests();
  await pending;

  const cached = usePa.getState().byHost[host];
  expect(cached?.assistants).toEqual([newerAssistant]);
  expect(cached?.views[priorAssistant.id]?.assistant).toEqual(newerAssistant);
});

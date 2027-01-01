// @vitest-environment jsdom
// Beyond one message's grant (owner 2026-12-15): the @ menu's 长期允许 entry (项目页 › 协作 › 可见的外部智能体) is
// offered only for an agent on the recipient's host outside the recipient's project; 改权限 in 共享的访问 opens the
// recipient's conversation with the agent mentioned again and its menu requested; outside the device scope, nothing.
import { beforeEach, describe, expect, it, vi } from "vitest";

const openAgentInScope = vi.fn();
const insertComposerDraft = vi.fn();
const addChip = vi.fn();
vi.mock("../src/renderer/src/lib/scopedAgentOpen", () => ({ openAgentInScope }));
vi.mock("../src/renderer/src/lib/composerDrafts", () => ({ insertComposerDraft }));
vi.mock("../src/renderer/src/lib/mentionGrantStore", () => ({ addChip }));
vi.mock("../src/renderer/src/lib/settingsShelf", async (importOriginal) => ({ ...(await importOriginal<object>()), closeSettingsShelf: () => {} }));
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => ({}) }));

const { longTermTarget, changeGrantInConversation } = await import("../src/renderer/src/lib/mentionGrantLongTerm");
const { useGrantMenu } = await import("../src/renderer/src/lib/mentionGrantMenu");
const { draftKeyOf, grantResourceKey } = await import("@cutex-desktop/cutex-client/mentions");

const sidebar = {
  hostRows: { "cutex.ag-alice": { projectId: "p-e" }, "cutex.ag-dev": { projectId: "p-e" }, "cutex.ag-dclean": { projectId: "p-d" }, "cutex.ag-solo": {} },
  projects: { projects: [{ project_id: "p-e", presentation: { display_name: "cutex-E" } }] },
};
const state = sidebar as never;
const at = (sessionId: string, hostId = "local") => ({ hostId, sessionId });
const agent = (sessionId: string, hostId = "local") => ({ kind: "agent" as const, agent: at(sessionId, hostId) });

beforeEach(() => { openAgentInScope.mockReset(); insertComposerDraft.mockReset(); addChip.mockReset(); useGrantMenu.setState({ open: null, pending: null }); });

describe("长期允许", () => {
  it("is offered for an agent of another project on the same host, named by the recipient's project", () => {
    expect(longTermTarget(state, at("cutex.ag-alice"), agent("cutex.ag-dclean"))).toEqual({ hostId: "local", projectId: "p-e", projectName: "cutex-E", agentId: "cutex.ag-dclean" });
    // An agent in no project counts as outside.
    expect(longTermTarget(state, at("cutex.ag-alice"), agent("cutex.ag-solo"))?.agentId).toBe("cutex.ag-solo");
  });
  it("is not offered for the same project, another host, a recipient in no project, or an artifact", () => {
    expect(longTermTarget(state, at("cutex.ag-alice"), agent("cutex.ag-dev"))).toBeNull();
    expect(longTermTarget(state, at("cutex.ag-alice"), agent("cutex.ag-dclean", "remote"))).toBeNull();
    expect(longTermTarget(state, at("cutex.ag-solo"), agent("cutex.ag-dclean"))).toBeNull();
    expect(longTermTarget(state, at("cutex.ag-alice"), { kind: "artifact", hostId: "local", artifactId: "af-1", version: 1 })).toBeNull();
  });
});

describe("改权限", () => {
  it("opens the recipient's conversation, mentions the agent again, adds its chip and requests its menu", () => {
    openAgentInScope.mockReturnValue(true);
    const resource = agent("cutex.ag-dclean");
    expect(changeGrantInConversation(at("cutex.ag-alice"), resource, "D-cleaner")).toBe(true);
    expect(openAgentInScope).toHaveBeenCalledWith("cutex.ag-alice", "local");
    expect(insertComposerDraft).toHaveBeenCalledWith("local", "cutex.ag-alice", expect.stringContaining("D-cleaner"), "append");
    const draft = draftKeyOf("local", "cutex.ag-alice");
    expect(addChip).toHaveBeenCalledWith(draft, at("cutex.ag-alice"), resource, "D-cleaner");
    expect(useGrantMenu.getState().pending).toEqual({ draft, key: grantResourceKey(resource) });
  });
  it("outside the device scope does nothing", () => {
    openAgentInScope.mockReturnValue(false);
    expect(changeGrantInConversation(at("cutex.ag-alice"), agent("cutex.ag-dclean"), "D-cleaner")).toBe(false);
    expect(insertComposerDraft).not.toHaveBeenCalled();
    expect(addChip).not.toHaveBeenCalled();
    expect(useGrantMenu.getState().pending).toBeNull();
  });
});

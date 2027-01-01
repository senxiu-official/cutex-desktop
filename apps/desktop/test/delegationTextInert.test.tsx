// @vitest-environment jsdom
// The rest of a delegation's text another agent wrote (Director 12-21, after the review of 5a0d1d51c, item 1): the
// brief in the handler's bubble and cutex's opened results message render like the 结果 — its images, file links and
// `cutex:` references never reach a host (nothing through hostApi, no local image), external links stay links.
import { act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const read = vi.fn(() => new Promise(() => {}));
  return {
    read,
    hostApi: vi.fn(() => ({ fsFile: read, hostFile: read, browseDirs: read })),
    state: { sidebar: null, byHost: {}, hosts: null, selectedId: "local\u0000helper", features: new Set(["fs-file-read"]) } as Record<string, unknown>,
    record: undefined as unknown,
  };
});
vi.mock("../src/renderer/src/store", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return { ...real, hostApi: mocks.hostApi, useApp: Object.assign((select: (s: unknown) => unknown) => select(mocks.state), { getState: () => mocks.state, subscribe: () => () => {}, setState: () => {} }) };
});
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "en" }), translate: (key: string) => key }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ contextMenu: () => () => {}, openMenuFrom: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ api: { openExternal: vi.fn() }, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (value: string) => value }));
vi.mock("../src/renderer/src/components/CutexLink", () => ({
  CutexLink: ({ children }: { children: ReactNode }) => h("span", { "data-cutex-link": "" }, children),
  CutexImage: () => h("span", { "data-cutex-image": "" }),
}));
// The rows' own parts (names, tags, folds, revisions) are not what is tested here.
vi.mock("../src/renderer/src/lib/delegationsView", () => ({ useAgentNames: () => (id: string) => id, useAgentHost: () => "local", useDelegationContext: () => () => ({}), useOwnerSteered: () => false }));
vi.mock("../src/renderer/src/lib/delegationStore", async (orig) => ({ ...((await orig()) as object), useDelegation: (_host: string, askId: string) => (askId ? mocks.record : undefined) }));
vi.mock("../src/renderer/src/components/DelegationComposer", () => ({ OwnerSteeredBadge: () => null }));
vi.mock("../src/renderer/src/components/DelegationParts", () => ({ DelegationStatusMark: () => null, DelegationTag: () => null }));
vi.mock("../src/renderer/src/components/Parties", () => ({ Who: () => null }));
vi.mock("../src/renderer/src/components/PeerParty", () => ({ PeerParty: () => null }));
vi.mock("../src/renderer/src/components/DelegationEnding", () => ({ EndingBy: () => null }));
vi.mock("../src/renderer/src/components/BubbleHead", () => ({ BubbleHead: () => null }));
vi.mock("../src/renderer/src/components/Foldable", () => ({ Foldable: ({ children }: { children: ReactNode }) => h("div", null, children) }));
vi.mock("../src/renderer/src/lib/foldView", () => ({ useMessageFold: () => ({}) }));
vi.mock("../src/renderer/src/lib/askRevisionsView", () => ({ useAskRevisions: () => [] }));
vi.mock("../src/renderer/src/lib/userLayoutToggle", () => ({ useUserLayoutToggle: () => (fn: () => void) => fn() }));
vi.mock("../src/renderer/src/lib/focusRequest", () => ({ focusDelegation: vi.fn() }));
vi.mock("../src/renderer/src/lib/delegationOpen", () => ({ openDelegationDetail: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { DelegationAskRow, DelegationResultsRow } = await import("../src/renderer/src/components/DelegationRows");

const REMOTE = [
  "Done. See ![shot](shots/progress.png) and [the log](logs/run.txt) and [home](/home/remote/a.txt).",
  "",
  "![chart](cutex:artifact/chart-1) and [notes](cutex:artifact/notes-1).",
  "",
  "Docs: [site](https://docs.example.invalid/a__b).",
].join("\n");

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  mocks.hostApi.mockClear();
  mocks.read.mockClear();
  mocks.record = undefined;
  mocks.state.sidebar = null;
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
async function render(node: ReactNode) {
  await act(async () => root.render(node));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
}
function expectInert() {
  expect(mocks.hostApi).not.toHaveBeenCalled();
  expect(mocks.read).not.toHaveBeenCalled();
  expect(host.querySelector("img")).toBeNull();
  expect(host.querySelector("[data-cutex-image], [data-cutex-link]")).toBeNull();
  expect(host.textContent).toContain("the log");
  expect([...host.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["https://docs.example.invalid/a__b"]);
}

describe("a delegation's other text reaches no host", () => {
  it("the brief in the handler's bubble", async () => {
    const row = { askId: "ask-1", attempt: 1, requesterId: "lead", requesterName: "Lead", owner: false, title: "Look", followUpOf: null, gated: false };
    await render(h(DelegationAskRow, { row, body: `[delegation ask-1] from Lead\nBrief:\n${REMOTE}`, sessionId: "helper" }));
    expect(host.querySelector("[data-ask-bubble]")!.textContent).toContain("Done.");
    expectInert();
  });

  it("cutex's results message, opened", async () => {
    const item = { kind: "answer", askId: "ask-1", title: "Look", targetId: "helper", targetName: "Helper", preview: "Done." } as never;
    await render(h(DelegationResultsRow, { items: [item], message: { text: REMOTE } as never, sessionId: "lead" }));
    await act(async () => host.querySelector("button")!.click());
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(host.textContent).toContain("Done.");
    expectInert();
  });

  // Owner 2026-12-21 (review of f79a51f3c P3-1): a record of this host's two agents binds the text to its author
  // (test/delegationTextLinks.test.tsx); one from a paired host stays inert whatever is selected.
  const ROW = { askId: "ask-1", attempt: 1, requesterId: "lead", requesterName: "Lead", owner: false, title: "Look", followUpOf: null, gated: false };
  const local = { askId: "ask-1", requester: { kind: "agent", cutexSessionId: "lead" }, target: "helper", revision: 0 };
  const agents = () => { mocks.state.sidebar = { hostRows: {}, projects: null, active: [{ cutexSessionId: "lead", cwd: "/lead", displayName: "Lead" }, { cutexSessionId: "helper", cwd: "/helper", displayName: "Helper" }], retired: [] }; };
  it("a remote delegation's brief and results stay inert even when both names are this host's agents", async () => {
    agents();
    mocks.record = { ...local, remote: { label: "Remote" } };
    await render(h(DelegationAskRow, { row: ROW, body: `[delegation ask-1] from Lead
Brief:
${REMOTE}`, sessionId: "helper" }));
    expectInert();
    const item = { kind: "answer", askId: "ask-1", title: "Look", targetId: "helper", targetName: "Helper", preview: "Done." } as never;
    await render(h(DelegationResultsRow, { items: [item], message: { text: REMOTE } as never, sessionId: "lead" }));
    await act(async () => host.querySelector("button")!.click());
    expectInert();
  });
  it("a delegation between this host's agents: its brief's file link opens on click, nothing is read before", async () => {
    agents();
    mocks.record = local;
    await render(h(DelegationAskRow, { row: ROW, body: `[delegation ask-1] from Lead
Brief:
${REMOTE}`, sessionId: "helper" }));
    expect([...host.querySelectorAll('a[role="link"]')].map((a) => a.textContent)).toContain("the log");
    expect(mocks.hostApi).not.toHaveBeenCalled();
    expect(mocks.read).not.toHaveBeenCalled();
    expect(host.querySelector("img")).toBeNull();
  });

  it("every delegation view renders agent text through DelegationMarkdown only (the card's 委托内容 too)", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    for (const file of ["DelegationCard", "DelegationRows", "DelegationPeer"]) {
      const source = readFileSync(join(__dirname, `../src/renderer/src/components/${file}.tsx`), "utf8");
      expect(source, file).not.toMatch(/<Markdown\b/);
      expect(source, file).not.toMatch(/from "\.\/Markdown"/);
    }
  });
});
